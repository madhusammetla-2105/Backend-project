/* Browser regression; invoked by backend/tests/regression.cjs only with isolated loopback HTTP. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { gunzipSync } = require('node:zlib');

module.exports = async function browserTests(ctx) {
  const { base, test, users, password, email, runId, dateAt, monthYear, request, expectStatus, list, requestJoin, approve, findTeamUser, workbook } = ctx;
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base),'Refusing non-local browser testing');
  let playwright;
  try { playwright = require(process.env.QA_PLAYWRIGHT_MODULE || 'playwright'); }
  catch { throw new Error('Browser tests require Playwright (set QA_PLAYWRIGHT_MODULE to its installed module path)'); }
  let launchOptions = { headless: true };
  if (process.env.QA_CHROMIUM_PACKAGE) {
    const packaged = (await import(pathToFileURL(path.resolve(process.env.QA_CHROMIUM_PACKAGE)).href)).default;
    launchOptions = { ...launchOptions, executablePath: await packaged.executablePath(), args: packaged.args };
  } else if (process.env.QA_CHROMIUM_PATH) launchOptions = { ...launchOptions, executablePath: process.env.QA_CHROMIUM_PATH };
  const browser = await playwright.chromium.launch(launchOptions);
  const browserErrors = [];
  const newPage = async () => {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 1000 } });
    const p = await context.newPage();
    p.setDefaultTimeout(10000);
    p.on('pageerror', e => browserErrors.push(e.message));
    p.on('dialog', dialog => dialog.accept());
    return p;
  };
  const apiWait = (p, method, route) => p.waitForResponse(r => r.url().endsWith(`/api${route}`) && r.request().method() === method);
  const login = async (p, address) => {
    await p.goto(`${base}/login`);
    await p.getByLabel(/^Email$/i).fill(address);
    await p.getByLabel(/^Password$/i).fill(password);
    await p.getByRole('button', { name: 'Sign in', exact: true }).click();
    await p.waitForURL('**/dashboard');
    await p.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  };
  const browserClerkEmail = email('browser-clerk');
  const browserRejectedEmail = email('browser-rejected-admin');
  let sharedPharmacyId, clerkRequested = false, clerkApproved = false, admin, clerk, pharmacist, outsider;
  const registerInBrowser = async (p, {address, role, name, pharmacyId, pharmacyName}) => {
    await p.goto(`${base}/register`);
    await p.getByLabel(/^Full name$/i).fill(name);
    await p.getByLabel(/^Email$/i).fill(address);
    await p.getByLabel(/^Password$/i).fill(password);
    await p.getByLabel(/^Role$/i).selectOption(role);
    if (pharmacyName) {
      await p.getByRole('radio', {name:/create a new pharmacy/i}).check();
      await p.getByLabel(/^Pharmacy name$/i).fill(pharmacyName);
    } else {
      await p.getByRole('radio', {name:/join an existing pharmacy/i}).check();
      await p.getByLabel(/^Pharmacy ID$/i).fill(pharmacyId);
    }
    const [response] = await Promise.all([
      apiWait(p,'POST','/auth/register'),
      p.getByRole('button',{name:/create account/i}).click(),
    ]);
    return response;
  };
  const batchCode = `${runId}-browser-batch`;
  const importCode = `${runId}-browser-import`;
  try {
    await test('browser: unauthenticated private route redirects to login', async () => {
      admin = await newPage();
      await admin.goto(`${base}/dashboard`);
      await admin.waitForURL('**/login');
      await admin.getByRole('heading', { name: /sign in/i }).waitFor();
    });
    await test('browser: admin login renders dashboard and pharmacy', async () => {
      await login(admin, users.admin.user.email);
      await admin.getByText(users.admin.user.pharmacyName, {exact:true}).first().waitFor();
      assert.equal(await admin.evaluate(() => localStorage.getItem('token')), null, 'legacy persistent token detected');
    });
    await test('browser: direct Admin registration creates an independent pharmacy', async () => {
      const newAdmin = await newPage();
      const pharmacyName = 'QA Browser Pharmacy ' + runId;
      const address = email('browser-new-admin');
      const response = await registerInBrowser(newAdmin, {address, role:'admin', name:'QA New Admin', pharmacyName});
      assert.equal(response.status(),201);
      const payload = await response.json();
      assert.equal(payload.user.role,'admin');
      assert.equal(payload.user.pharmacyName,pharmacyName);
      assert.notEqual(payload.user.pharmacyId,users.admin.user.pharmacyId);
      assert.ok(payload.token, 'new pharmacy Admin should be signed in');
      await newAdmin.waitForURL('**/dashboard');
      await newAdmin.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
      await newAdmin.goto(`${base}/team`);
      await newAdmin.getByLabel(/^Pharmacy ID$/i).waitFor();
      assert.equal(await newAdmin.getByLabel(/^Pharmacy ID$/i).inputValue(),String(payload.user.pharmacyId));
      await newAdmin.context().close();
    });
    await test('browser: admin team shares the exact pharmacy ID', async () => {
      await admin.goto(`${base}/team`);
      await admin.getByRole('heading', { name: /pharmacy team/i }).waitFor();
      sharedPharmacyId = await admin.getByLabel(/^Pharmacy ID$/i).inputValue();
      assert.equal(sharedPharmacyId,String(users.admin.user.pharmacyId),'incorrect shareable ID');
      await admin.getByRole('heading',{name:/pending membership requests/i}).waitFor();
    });
    sharedPharmacyId ||= String(users.admin.user.pharmacyId);
    await test('browser: clerk directly registers with role and joins pending approval', async () => {
      clerk = await newPage();
      const response = await registerInBrowser(clerk, {
        address:browserClerkEmail, role:'clerk', name:'QA Browser Clerk', pharmacyId:sharedPharmacyId
      });
      assert.equal(response.status(),202);
      const payload = await response.json();
      assert.equal(payload.pending,true);
      assert.equal(payload.token,undefined,'pending account got a token');
      clerkRequested = true;
      await clerk.getByRole('heading',{name:/request submitted/i}).waitFor();
      assert.equal(await clerk.evaluate(()=>sessionStorage.getItem('batchtracker.session')),null);
    });
    // Keep downstream IO tests independently useful if registration UI failed.
    if (!clerkRequested) {
      let existing;
      try { existing = await findTeamUser(users.admin,browserClerkEmail); } catch {}
      if (!existing) await requestJoin(browserClerkEmail,users.admin,'clerk');
      clerkRequested = true;
    }
    await test('browser: a pending staff account cannot sign in or view inventory', async () => {
      clerk ||= await newPage();
      await clerk.goto(`${base}/login`);
      await clerk.getByLabel(/^Email$/i).fill(browserClerkEmail);
      await clerk.getByLabel(/^Password$/i).fill(password);
      const [response] = await Promise.all([apiWait(clerk,'POST','/auth/login'),clerk.getByRole('button',{name:/sign in/i,exact:true}).click()]);
      assert.equal(response.status(),403);
      await clerk.getByRole('alert').filter({hasText:/approval/i}).waitFor();
      assert.equal(await clerk.evaluate(()=>sessionStorage.getItem('batchtracker.session')),null);
      await clerk.goto(`${base}/dashboard`);
      await clerk.waitForURL('**/login');
    });
    await test('browser: admin approves the pending clerk request', async () => {
      await admin.goto(`${base}/team`);
      const row = admin.getByRole('row').filter({has:admin.getByRole('cell',{name:browserClerkEmail,exact:true})});
      await row.getByRole('button',{name:/^approve$/i}).waitFor();
      const member = await findTeamUser(users.admin,browserClerkEmail);
      assert.equal(member.status,'pending');
      assert.equal(member.role,'clerk');
      const [response] = await Promise.all([apiWait(admin,'POST',`/users/${member.id}/approve`),row.getByRole('button',{name:/^approve$/i}).click()]);
      assert.equal(response.status(),200);
      clerkApproved = true;
      await row.getByRole('button',{name:/^edit$/i}).waitFor();
      assert.equal((await findTeamUser(users.admin,browserClerkEmail)).status,'active');
    });
    if(!clerkApproved && (await findTeamUser(users.admin,browserClerkEmail)).status === 'pending') await approve(users.admin,browserClerkEmail);
    await test('browser: approved clerk can sign in', async () => {
      await login(clerk,browserClerkEmail);
    });
    await test('browser: requesting Admin role for an existing pharmacy requires approval and can be rejected', async () => {
      const rejected = await newPage();
      const response = await registerInBrowser(rejected,{
        address:browserRejectedEmail, role:'admin', name:'QA Requested Admin', pharmacyId:sharedPharmacyId,
      });
      assert.equal(response.status(),202);
      const payload = await response.json();
      assert.equal(payload.pending,true);
      assert.ok(!payload.token);
      await rejected.getByRole('heading',{name:/request submitted/i}).waitFor();
      const member = await findTeamUser(users.admin,browserRejectedEmail);
      assert.equal(member.role,'admin');
      assert.equal(member.status,'pending');
      await admin.goto(`${base}/team`);
      const row = admin.getByRole('row').filter({has:admin.getByRole('cell',{name:browserRejectedEmail,exact:true})});
      await row.getByRole('button',{name:/^reject$/i}).waitFor();
      const [rejectedResponse] = await Promise.all([apiWait(admin,'POST',`/users/${member.id}/reject`),row.getByRole('button',{name:/^reject$/i}).click()]);
      assert.equal(rejectedResponse.status(),200);
      await row.waitFor({state:'detached'});
      await rejected.goto(`${base}/login`);
      await rejected.getByLabel(/^Email$/i).fill(browserRejectedEmail);
      await rejected.getByLabel(/^Password$/i).fill(password);
      const [loginResponse] = await Promise.all([apiWait(rejected,'POST','/auth/login'),rejected.getByRole('button',{name:'Sign in',exact:true}).click()]);
      assert.equal(loginResponse.status(),401);
      assert.equal(await rejected.evaluate(()=>sessionStorage.getItem('batchtracker.session')),null);
      await rejected.context().close();
    });
    await test('browser: clerk receives inventory and can find it in dashboard search', async () => {
      await clerk.goto(`${base}/import`);
      await clerk.getByLabel(/^Item name$/i).fill('QA Browser Item');
      await clerk.getByLabel(/^Batch number$/i).fill(batchCode);
      await clerk.getByLabel(/^Category$/i).selectOption('medicine');
      await clerk.getByLabel(/^Supplier$/i).fill('QA supplier');
      await clerk.getByLabel(/^Shelf location$/i).fill('QA shelf');
      await clerk.getByLabel(/^Quantity$/i).fill('9');
      await clerk.getByLabel(/^Expiry date$/i).fill(dateAt(130));
      const [res] = await Promise.all([apiWait(clerk,'POST','/batches'), clerk.getByRole('button',{name:/^Receive Batch$/i}).click()]);
      assert.equal(res.status(),201);
      await clerk.goto(`${base}/dashboard`);
      await clerk.getByPlaceholder(/Paracetamol/i).fill(batchCode);
      await clerk.getByRole('button',{name:/apply/i}).click();
      await clerk.getByRole('cell',{name:batchCode,exact:true}).waitFor();
      assert.ok((await list(users.pharmacist,`?search=${batchCode}`)).items.some(x=>x.batchNumber===batchCode));
    });
    await test('browser: Excel upload previews invalid rows and confirms valid row', async () => {
      await clerk.goto(`${base}/import`);
      const exp = monthYear(new Date(Date.now()+180*86400000));
      const excel = workbook([['Product','Batch','Expiry','Quantity'],['QA Browser Import',importCode,exp,5],['QA bad quantity',`${runId}-browser-bad`,exp,-4]]);
      const [preview] = await Promise.all([apiWait(clerk,'POST','/import/preview'),clerk.locator('input[type=file]').setInputFiles({name:'qa-browser.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:excel})]);
      assert.equal(preview.status(),200);
      const p = await preview.json(); assert.equal(p.valid,1); assert.equal(p.invalid,1);
      const [imported] = await Promise.all([apiWait(clerk,'POST','/import/confirm'),clerk.getByRole('button',{name:/confirm import \(1\)/i}).click()]);
      assert.equal(imported.status(),201); assert.equal((await imported.json()).imported,1);
      await clerk.goto(`${base}/dashboard`);
      await clerk.getByPlaceholder(/Paracetamol/i).fill(importCode);
      await clerk.getByRole('button',{name:/apply/i}).click();
      await clerk.getByRole('cell',{name:importCode,exact:true}).waitFor();
    });
    await test('browser: clerk cannot navigate to pharmacist/admin screens', async () => {
      for (const route of ['/dispense','/audit','/team']) {
        await clerk.goto(`${base}${route}`);
        await clerk.waitForURL('**/dashboard');
      }
    });
    await test('browser: pharmacist sees newly received clerk stock and dispenses it', async () => {
      pharmacist = await newPage();
      await login(pharmacist,users.pharmacist.user.email);
      await pharmacist.goto(`${base}/dispense`);
      await pharmacist.getByRole('cell',{name:batchCode,exact:true}).waitFor();
      await pharmacist.getByLabel(/^Batch number$/i).fill(batchCode);
      await pharmacist.getByLabel(/^Quantity$/i).fill('3');
      const [response] = await Promise.all([pharmacist.waitForResponse(r=>r.request().method()==='PUT' && /\/api\/batches\/[^/]+\/dispense$/.test(r.url())),pharmacist.getByRole('button',{name:/confirm dispense/i}).click()]);
      assert.equal(response.status(),200);
      assert.equal((await response.json()).batch.quantity,6);
      assert.equal((await list(users.clerk,`?search=${batchCode}`)).items[0].quantity,6);
    });
    await test('browser: pharmacist quarantines a lot and returns another', async () => {
      await pharmacist.goto(`${base}/dispense`);
      const batchRow = pharmacist.getByRole('row').filter({has:pharmacist.getByRole('cell',{name:batchCode,exact:true})});
      await batchRow.waitFor();
      const [held] = await Promise.all([pharmacist.waitForResponse(r=>r.request().method()==='PUT' && /\/api\/batches\/[^/]+\/quarantine$/.test(r.url())),batchRow.getByRole('button',{name:/^quarantine$/i}).click()]);
      assert.equal(held.status(),200);
      const importRow = pharmacist.getByRole('row').filter({has:pharmacist.getByRole('cell',{name:importCode,exact:true})});
      await importRow.waitFor();
      const [returned] = await Promise.all([pharmacist.waitForResponse(r=>r.request().method()==='PUT' && /\/api\/batches\/[^/]+\/return$/.test(r.url())),importRow.getByRole('button',{name:/^return$/i}).click()]);
      assert.equal(returned.status(),200);
      assert.equal((await list(users.clerk,`?search=${batchCode}`)).items[0].status,'quarantined');
      assert.equal((await list(users.clerk,`?search=${importCode}`)).items[0].status,'returned_to_distributor');
    });
    await test('browser: pharmacist audit page loads and downloads a real gzip archive', async () => {
      await pharmacist.goto(`${base}/audit`);
      await pharmacist.getByRole('heading',{name:/compliance & audit/i}).waitFor();
      const [download] = await Promise.all([pharmacist.waitForEvent('download'),pharmacist.getByRole('button',{name:/download.*gz/i}).click()]);
      assert.ok(download.suggestedFilename().endsWith('.gz'));
      const lines = gunzipSync(fs.readFileSync(await download.path())).toString().trim().split('\n').map(JSON.parse);
      assert.ok(lines.some(x=>x.action==='QUARANTINE_BATCH'));
      assert.ok(lines.every(x=>String(x.pharmacyId)===String(users.pharmacist.user.pharmacyId)));
    });
    await test('browser: Admin can access Audit (previous broken route)', async () => {
      await admin.goto(`${base}/dashboard`);
      await admin.locator('a[href="/audit"]').first().click();
      await admin.waitForURL('**/audit');
      await admin.getByRole('heading',{name:/compliance & audit/i}).waitFor();
      await admin.getByRole('button',{name:/download.*gz/i}).waitFor();
    });
    await test('browser: another pharmacy cannot see clerk inventory', async () => {
      outsider = await newPage();
      await login(outsider,users.otherAdmin.user.email);
      await outsider.getByPlaceholder(/Paracetamol/i).fill(batchCode);
      await outsider.getByRole('button',{name:/apply/i}).click();
      await outsider.getByText(/No batches found/i).waitFor();
      assert.equal(await outsider.getByRole('cell',{name:batchCode,exact:true}).count(),0);
    });
    await test('browser: role change revokes existing browser session', async () => {
      const body = expectStatus(await request('PUT',`/users/${users.pharmacist.user.id}`,users.admin.token,{role:'clerk'}),200);
      assert.ok(body);
      await pharmacist.reload();
      await pharmacist.waitForURL('**/login');
      await pharmacist.getByRole('heading',{name:/sign in/i}).waitFor();
    });
    await test('browser: Sign out clears session and navigation requires login', async () => {
      await clerk.goto(`${base}/dashboard`);
      await clerk.getByRole('button',{name:/sign out/i}).last().click();
      await clerk.waitForURL('**/login');
      await clerk.goto(`${base}/dashboard`);
      await clerk.waitForURL('**/login');
    });
    await test('browser: no uncaught React/browser errors', async () => assert.equal(browserErrors.length,0));
  } finally {
    await browser.close();
  }
};
