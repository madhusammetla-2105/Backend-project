'use strict';
const assert = require('node:assert/strict');

module.exports = async function importAndAuditTests(ctx) {
  const { test, expectStatus, request, users, batches, runId, dateAt, monthYear, fixture, list, preview, confirm, auditRows, auditSummary } = ctx;
  const { clerk, pharmacist, admin, otherPharmacist, otherAdmin } = users;
  const future = new Date(Date.now() + 180 * 86400000);
  const expiry = monthYear(future);
  const cols = ['Product','Batch','Expiry (MM/YY)','Quantity'];
  let validRows;
  await test('Excel preview distinguishes valid, negative, fractional, malformed and missing values', async () => {
    const result = expectStatus(await preview(clerk, [
      cols, ['QA imported medicine',`${runId}-valid-row`,expiry,7],
      ['QA negative',`${runId}-negative`,expiry,-3],
      ['QA fractional',`${runId}-fraction`,expiry,1.5],
      ['QA invalid expiry',`${runId}-invalid-date`,'13/40',4],
      ['',`${runId}-missing`,expiry,4],
    ]), 200);
    assert.equal(result.valid, 1);
    assert.equal(result.invalid, 4);
    validRows = result.validRows;
    assert.equal((await list(clerk, `?search=${encodeURIComponent(`${runId}-valid-row`)}`)).total, 0, 'preview must not persist stock');
  });
  await test('Excel confirmation imports only reviewed rows into shared inventory, MM/YY means end of month', async () => {
    assert.ok(validRows?.length, 'missing valid preview fixture');
    const result = expectStatus(await confirm(clerk, validRows), 201);
    assert.equal(result.imported, 1);
    const view = await list(pharmacist, `?search=${encodeURIComponent(`${runId}-valid-row`)}`);
    assert.equal(view.total, 1);
    assert.equal(view.items[0].quantity, 7);
    const expectedDate = new Date(Date.UTC(future.getUTCFullYear(), future.getUTCMonth() + 1, 0));
    assert.equal(new Date(view.items[0].expiryDate).toISOString().slice(0,10), expectedDate.toISOString().slice(0,10));
    assert.equal((await list(otherPharmacist, `?search=${encodeURIComponent(`${runId}-valid-row`)}`)).total, 0);
  });
  await test('legacy .xls workbook previews a real spreadsheet', async () => {
    const result = expectStatus(await preview(clerk, [cols, ['QA Excel legacy',`${runId}-xls`,expiry,2]], 'sample.xls', 'biff8'), 200);
    assert.equal(result.valid, 1);
    assert.equal(result.invalid, 0);
  });
  await test('Excel preview rejects fake file, wrong extension, empty sheet and missing headers', async () => {
    expectStatus(await preview(clerk, Buffer.from('fake spreadsheet'), 'fake.xlsx'), 400);
    expectStatus(await preview(clerk, [cols, ['QA','bad',expiry,1]], 'sheet.exe'), 400);
    expectStatus(await preview(clerk, []), 400);
    expectStatus(await preview(clerk, [['Wrong', 'Header'], ['Value','Value']]), 400);
    expectStatus(await request('POST', '/import/preview', clerk.token, new FormData()), 400);
  });
  await test('unvalidated Excel confirmation cannot partially write valid plus negative row', async () => {
    const good = fixture('import-atomic-good');
    const bad = fixture('import-atomic-bad', {quantity: -7});
    expectStatus(await confirm(clerk, [good,bad]), 400);
    assert.equal((await list(clerk, `?search=${encodeURIComponent(good.batchNumber)}`)).total, 0);
    assert.equal((await list(clerk, `?search=${encodeURIComponent(bad.batchNumber)}`)).total, 0);
  });
  await test('duplicate Excel batch confirmation cannot partially import', async () => {
    const good = fixture('import-duplicate-good');
    const duplicate = fixture('import-duplicate-bad', {batchNumber: batches.shared.batchNumber});
    expectStatus(await confirm(clerk, [good,duplicate]), 409);
    assert.equal((await list(clerk, `?search=${encodeURIComponent(good.batchNumber)}`)).total, 0);
  });
  await test('duplicate rows in same spreadsheet cannot create duplicate stock', async () => {
    const rows = [fixture('import-duplicate-same'), fixture('import-duplicate-same-2',{batchNumber: `${runId}-import-duplicate-same`.toUpperCase()})];
    expectStatus(await confirm(clerk, rows), 400, 409);
    assert.equal((await list(clerk, `?search=${encodeURIComponent(rows[0].batchNumber)}`)).total, 0);
  });
  await test('Excel confirmation rejects no rows, malformed row and missing authorization', async () => {
    expectStatus(await confirm(clerk, []), 400);
    expectStatus(await confirm(clerk, [null]), 400);
    expectStatus(await request('POST','/import/confirm',null,{ rows:[fixture('anon')] }), 401);
  });
  await test('Excel imported ownership cannot be forged', async () => {
    const row = fixture('import-spoof', {pharmacyId: otherAdmin.user.pharmacyId, addedBy: otherAdmin.user.id});
    const response = await confirm(clerk, [row]);
    assert.ok([201,400,403].includes(response.status));
    assert.equal((await list(otherAdmin, `?search=${encodeURIComponent(row.batchNumber)}`)).total, 0);
    if (response.status === 201) {
      const own = await list(clerk, `?search=${encodeURIComponent(row.batchNumber)}`);
      assert.equal(own.total, 1);
      const added = own.items[0].addedBy;
      assert.equal(String(added?._id || added?.id || added), String(clerk.user.id));
    }
  });
  await test('audit summary is shared between pharmacist and admin; clerk blocked', async () => {
    const pharmacistView = await auditSummary(pharmacist);
    const adminView = await auditSummary(admin);
    assert.deepEqual(adminView, pharmacistView);
    assert.ok(adminView.totalEvents >= 10);
    for (const action of ['QUARANTINE_BATCH','RETURN_INITIATED','BLOCKED_EXPIRED','BLOCKED_CRITICAL','BLOCKED_FEFO']) {
      assert.ok(adminView.counts[action] >= 1, `missing audit action ${action}`);
    }
    expectStatus(await request('GET','/batches/audit/summary',clerk.token),403);
    expectStatus(await request('GET','/batches/audit/export',clerk.token),403);
  });
  await test('gzip audit archive is valid NDJSON containing traceable same-tenant activity only', async () => {
    const events = await auditRows(admin);
    assert.ok(events.length >= 10);
    const hasAction = action => events.some(e => e.action === action);
    for(const action of ['RECEIVE_BATCH','DISPENSE_BATCH','RETURN_INITIATED','IMPORT_BATCH','DELETE_BATCH']) assert.ok(hasAction(action), `missing ${action}`);
    assert.ok(events.every(e => String(e.pharmacyId) === String(admin.user.pharmacyId)));
    const actors = new Set(events.map(e => String(e.actor?._id || e.actor?.id || e.actor)));
    assert.ok(actors.has(String(clerk.user.id))); assert.ok(actors.has(String(pharmacist.user.id)));
    assert.ok(events.every(e => Number.isFinite(new Date(e.timestamp || e.createdAt).getTime())), 'invalid audit timestamps');
  });
  await test('other pharmacy audit remains isolated, even for same batch number', async () => {
    const events = await auditRows(otherAdmin);
    assert.ok(events.length >= 1);
    assert.ok(events.every(e => String(e.pharmacyId) === String(otherAdmin.user.pharmacyId)));
    assert.ok(!events.some(e => e.action === 'BLOCKED_CRITICAL' || e.action === 'QUARANTINE_BATCH'));
    const summary = await auditSummary(otherPharmacist);
    assert.equal(summary.totalEvents, events.length);
    assert.ok(summary.totalEvents < (await auditSummary(admin)).totalEvents);
  });
  await test('untrusted web origin does not receive permissive credentialed CORS headers', async () => {
    const result = await request('GET','/batches',clerk.token,undefined, {Origin:'https://qa-untrusted.example.test'});
    const origin = result.headers.get('access-control-allow-origin');
    assert.ok(origin === null || origin === '', `unexpected CORS origin header: ${origin}`);
    assert.ok([200,403].includes(result.status));
  });
};
