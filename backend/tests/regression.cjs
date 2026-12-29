/* Real HTTP + real MongoDB regression suite. Use a disposable local replica set only. */
'use strict';
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { gunzipSync } = require('node:zlib');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const mongoose = require('mongoose');
const xlsx = require('xlsx');

const testUri = process.env.QA_MONGODB_URI;
// Deliberately refuse all cloud, multi-host, unauthenticated remote and production DB URIs.
if (!/^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+\/(?:\?[^#]*)?$/.test(testUri || '')) {
  console.error('Set QA_MONGODB_URI to a disposable LOCAL MongoDB replica set, e.g. mongodb://127.0.0.1:27028/?replicaSet=rs0');
  process.exit(2);
}
const runId = randomUUID().slice(0, 8);
const generatedDb = `pharmacy_qa_${runId.replaceAll('-', '')}`;
const password = `Qa1!${randomBytes(20).toString('hex')}`;
Object.assign(process.env, {
  NODE_ENV: 'test', JWT_SECRET: randomBytes(48).toString('hex'),
  MONGODB_URI: testUri, MONGODB_DB_NAME: generatedDb, AUTH_RATE_LIMIT_MAX: '2000',
});
const app = require('../src/app');
const User = require('../src/models/User');
const Pharmacy = require('../src/models/Pharmacy');
const Batch = require('../src/models/BatchItem');

const states = { passed: 0, failed: 0, failures: [] };
const users = {};
const batches = {};
let base, server, browserServer = false;
const email = (prefix) => `${prefix.toLowerCase()}-${runId}@example.test`;
const dateAt = (days) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const monthYear = (date = new Date()) => `${String(date.getUTCMonth() + 1).padStart(2, '0')}/${String(date.getUTCFullYear()).slice(-2)}`;
const fixture = (code, extra = {}) => ({ itemName: `QA product ${code}`, category: 'medicine', batchNumber: `${runId}-${code}`, quantity: 10, expiryDate: dateAt(90), ...extra });
const id = (record) => String(record?._id || record?.id);

function expectStatus(result, ...expected) {
  assert.ok(result && expected.includes(result.status), `HTTP ${result?.status ?? 'none'}; expected ${expected.join(' or ')}`);
  return result.body;
}
function noCredentials(body) {
  let value = JSON.stringify(body);
  assert.ok(!value.includes(password), 'plaintext password leaked');
  assert.ok(!/"(?:password|passwordHash|tokenHash)"\s*:/.test(value), 'credential field leaked');
}
async function test(description, fn) {
  try {
    await fn();
    states.passed++;
    console.log(`PASS ${description}`);
  } catch (error) {
    const summary = String(error?.message || error).replaceAll(password, '[redacted]');
    states.failed++;
    states.failures.push(`${description}: ${summary}`);
    console.error(`FAIL ${description}: ${summary}`);
  }
}
async function request(method, route, token, body, headers = {}) {
  const opts = { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, signal: AbortSignal.timeout(20000) };
  if (body !== undefined) {
    if (body instanceof FormData) opts.body = body;
    else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }
  const response = await fetch(`${base}/api${route}`, opts);
  let data;
  if (response.headers.get('content-type')?.includes('json')) data = await response.json();
  else data = Buffer.from(await response.arrayBuffer());
  return { status: response.status, body: data, headers: response.headers };
}
async function signIn(address, pw = password) {
  const payload = expectStatus(await request('POST', '/auth/login', null, { email: address, password: pw }), 200);
  assert.ok(payload.token && payload.user?.id && payload.user?.pharmacyId && payload.user?.pharmacyName, 'session payload missing fields');
  noCredentials(payload.user);
  return payload;
}
async function register(address, fields = {}) {
  return request('POST', '/auth/register', null, { name: 'QA team member', email: address, password, ...fields });
}
async function findTeamUser(admin, addressOrUserId) {
  const result = expectStatus(await request('GET','/users',admin.token), 200);
  const member = result.users.find(user => user.email === String(addressOrUserId).toLowerCase() || id(user) === addressOrUserId);
  assert.ok(member, 'team member not found');
  return member;
}
async function requestJoin(address, adminOrPharmacyId, role='clerk', extra={}) {
  const pharmacyId = typeof adminOrPharmacyId === 'string' ? adminOrPharmacyId : adminOrPharmacyId.user.pharmacyId;
  const result = expectStatus(await register(address,{role,pharmacyId,...extra}),202);
  assert.equal(result.pending,true, 'join request did not enter pending state');
  assert.ok(!result.token, 'pending registration must not issue an authentication token');
  noCredentials(result);
  return result;
}
async function approve(admin, addressOrUserId) {
  const pending = await findTeamUser(admin,addressOrUserId);
  assert.equal(pending.status,'pending');
  expectStatus(await request('POST',`/users/${id(pending)}/approve`,admin.token),200);
  const active = await findTeamUser(admin,addressOrUserId);
  assert.equal(active.status,'active');
  return active;
}
async function onboard(key, admin, role) {
  const address = email(key);
  await requestJoin(address,admin,role);
  await approve(admin,address);
  const result = await signIn(address);
  assert.equal(result.user.role,role);
  assert.equal(String(result.user.pharmacyId),String(admin.user.pharmacyId));
  users[key] = result;
  return result;
}
async function receive(key, actor, extra = {}) {
  const result = expectStatus(await request('POST', '/batches', actor.token, fixture(key, extra)), 201);
  assert.ok(result.batch && id(result.batch) !== 'undefined');
  batches[key] = result.batch;
  return result;
}
async function list(actor, query = '') {
  const result = expectStatus(await request('GET', `/batches${query}`, actor.token), 200);
  assert.ok(Array.isArray(result.items), 'items missing');
  return result;
}
async function getBatch(actor, key) {
  const result = await list(actor, `?search=${encodeURIComponent(batches[key].batchNumber)}`);
  const found = result.items.find(b => id(b) === id(batches[key]));
  assert.ok(found, 'batch is not visible in tenant inventory');
  return found;
}
const dispense = (actor, batch, quantity) => request('PUT', `/batches/${typeof batch === 'string' ? encodeURIComponent(batch) : id(batch)}/dispense`, actor.token, { quantity });
const action = (actor, batch, name) => request('PUT', `/batches/${id(batch)}/${name}`, actor.token);
const workbook = (rows, bookType = 'xlsx') => {
  const wb = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(wb, xlsx.utils.aoa_to_sheet(rows), 'QA stock');
  return xlsx.write(wb, { type: 'buffer', bookType });
};
const preview = (actor, rows, name = 'qa.xlsx', bookType = 'xlsx') => {
  const data = new FormData();
  data.append('file', new Blob([Buffer.isBuffer(rows) ? rows : workbook(rows, bookType)]), name);
  return request('POST', '/import/preview', actor.token, data);
};
const rawImportRow = (suffix, extra = {}) => fixture(`import-${suffix}`, extra);
const confirm = (actor, rows) => request('POST', '/import/confirm', actor.token, { rows });
const auditSummary = async (actor) => expectStatus(await request('GET', '/batches/audit/summary', actor.token), 200);
async function auditRows(actor) {
  const response = await request('GET', '/batches/audit/export', actor.token);
  const data = expectStatus(response, 200);
  assert.ok(/gzip/.test(response.headers.get('content-type') || ''), 'audit download does not use gzip type');
  assert.ok(/\.gz/.test(response.headers.get('content-disposition') || ''), 'missing archive filename');
  return gunzipSync(data).toString('utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
}

async function inventoryTests() {
  const { clerk, pharmacist, admin, otherPharmacist, otherAdmin } = users;
  await test('clerk receives stock and pharmacist/admin see same pharmacy batch', async () => {
    await receive('shared', clerk, { quantity: 14, supplier: 'QA supplier', shelfLocation: 'QA shelf' });
    const x = await getBatch(pharmacist, 'shared');
    assert.equal(x.quantity, 14);
    assert.equal(x.supplier, 'QA supplier');
    assert.ok(await getBatch(admin, 'shared'));
    const creator = x.addedBy?._id || x.addedBy?.id || x.addedBy;
    assert.equal(String(creator), id(clerk.user));
  });
  await test('another pharmacy has separate inventory and cannot manipulate foreign stock', async () => {
    assert.equal((await list(otherPharmacist)).total, 0);
    expectStatus(await dispense(otherPharmacist, batches.shared, 1), 404);
    expectStatus(await action(otherPharmacist, batches.shared, 'quarantine'), 404);
    expectStatus(await action(otherPharmacist, batches.shared, 'return'), 404);
    expectStatus(await request('DELETE', `/batches/${id(batches.shared)}`, otherAdmin.token), 404);
  });
  await test('same batch number permitted in different pharmacy only', async () => {
    const own = await receive('other-shared', otherPharmacist, { batchNumber: batches.shared.batchNumber, quantity: 5 });
    assert.notEqual(id(own.batch), id(batches.shared));
    expectStatus(await request('POST', '/batches', clerk.token, fixture('dup', { batchNumber: batches.shared.batchNumber.toUpperCase() })), 409);
    assert.equal((await getBatch(pharmacist, 'shared')).quantity, 14);
  });
  await test('clerk/administrator cannot perform pharmacist dispensing or quarantine', async () => {
    expectStatus(await dispense(clerk, batches.shared, 1), 403);
    expectStatus(await dispense(admin, batches.shared, 1), 403);
    expectStatus(await action(clerk, batches.shared, 'quarantine'), 403);
    expectStatus(await action(clerk, batches.shared, 'return'), 403);
    expectStatus(await request('DELETE', `/batches/${id(batches.shared)}`, pharmacist.token), 403);
  });
  await test('pharmacy and creator fields cannot be forged when receiving', async () => {
    const result = await request('POST', '/batches', clerk.token, fixture('spoof', { pharmacyId: otherAdmin.user.pharmacyId, addedBy: otherAdmin.user.id }));
    if (result.status === 201) {
      const doc = await Batch.findById(id(result.body.batch));
      assert.equal(String(doc.pharmacyId), String(clerk.user.pharmacyId));
      assert.equal(String(doc.addedBy), id(clerk.user));
    } else expectStatus(result, 400, 403);
    const other = await list(otherAdmin, `?search=${encodeURIComponent(`${runId}-spoof`)}`);
    assert.equal(other.total, 0);
  });
  await test('manual receive validates missing fields, category, date and quantity', async () => {
    const payloads = [fixture('empty', { itemName: '' }), fixture('fraction', { quantity: 1.5 }), fixture('negative', { quantity: -1 }), fixture('zero', { quantity: 0 }), fixture('bad-category', { category: 'arbitrary' }), fixture('bad-date', { expiryDate: '2027-02-30' }), fixture('bad-object', { itemName: { $ne: null } })];
    for (const payload of payloads) expectStatus(await request('POST', '/batches', clerk.token, payload), 400);
  });
  await test('positive dispense updates shared quantity regardless of who received batch', async () => {
    const result = expectStatus(await dispense(pharmacist, batches.shared, 4), 200);
    assert.equal(result.batch.quantity, 10);
    assert.equal((await getBatch(clerk, 'shared')).quantity, 10);
  });
  await test('dispense validates quantity and unknown batch', async () => {
    for (const qty of [0, -1, 1.25, 'nonsense', 100]) expectStatus(await dispense(pharmacist, batches.shared, qty), 400);
    expectStatus(await dispense(pharmacist, `${runId}-not-present`, 1), 404);
  });
  await test('FEFO warning: earlier arrival warns while later arrival does not', async () => {
    const itemName = `QA FEFO ${runId}`;
    await receive('fefo-late', clerk, { itemName, quantity: 2, expiryDate: dateAt(100) });
    const earlier = await receive('fefo-early', pharmacist, { itemName: itemName.toLowerCase(), quantity: 2, expiryDate: dateAt(70) });
    assert.equal(earlier.outOfOrderWarning, true);
    assert.ok(earlier.warning);
    const latest = await receive('fefo-latest', clerk, { itemName, quantity: 2, expiryDate: dateAt(120) });
    assert.ok(!latest.outOfOrderWarning);
  });
  await test('FEFO rejects later batch until earlier eligible stock is exhausted', async () => {
    expectStatus(await dispense(pharmacist, batches['fefo-late'], 1), 400);
    const done = expectStatus(await dispense(pharmacist, batches['fefo-early'], 2), 200);
    assert.equal(done.batch.quantity, 0); assert.equal(done.batch.status, 'disposed');
    expectStatus(await dispense(pharmacist, batches['fefo-late'].batchNumber.toLowerCase(), 1), 200);
  });
  await test('FEFO does not mix distinct categories or pharmacies', async () => {
    const itemName = `QA category ${runId}`;
    await receive('lab', clerk, { itemName, category: 'lab_kit', expiryDate: dateAt(100) });
    await receive('medicine', clerk, { itemName, category: 'medicine', expiryDate: dateAt(60) });
    await receive('other-fefo', otherPharmacist, { itemName, category: 'lab_kit', expiryDate: dateAt(50) });
    expectStatus(await dispense(pharmacist, batches.lab, 1), 200);
  });
  await test('expired and <=30-calendar-day inventory cannot dispense; does not block eligible batch', async () => {
    const common = `QA critical ${runId}`;
    await receive('expired', clerk, { itemName: common, expiryDate: dateAt(-1) });
    await receive('critical', clerk, { itemName: common, expiryDate: dateAt(30) });
    await receive('eligible', clerk, { itemName: common, expiryDate: dateAt(31) });
    expectStatus(await dispense(pharmacist, batches.expired, 1), 400);
    expectStatus(await dispense(pharmacist, batches.critical, 1), 400);
    expectStatus(await dispense(pharmacist, batches.eligible, 1), 200);
    assert.equal((await getBatch(clerk, 'critical')).quantity, 10);
  });
  await test('quarantine prevents dispensing; quarantined lot can return to distributor', async () => {
    await receive('quarantine', clerk);
    const held = expectStatus(await action(pharmacist, batches.quarantine, 'quarantine'), 200);
    assert.equal(held.batch.status, 'quarantined');
    expectStatus(await dispense(pharmacist, batches.quarantine, 1), 400);
    const returned = expectStatus(await action(pharmacist, batches.quarantine, 'return'), 200);
    assert.equal(returned.batch.status, 'returned_to_distributor');
    expectStatus(await action(pharmacist, batches.quarantine, 'quarantine'), 400);
    expectStatus(await dispense(pharmacist, batches.quarantine, 1), 400);
  });
  await test('simultaneous dispense requests cannot oversell available stock', async () => {
    await receive('concurrency', clerk, { quantity: 5 });
    const results = await Promise.all(Array.from({ length: 5 }, () => dispense(pharmacist, batches.concurrency, 4)));
    assert.equal(results.filter(x => x.status === 200).length, 1);
    assert.ok(results.every(x => [200, 400, 409].includes(x.status)), 'oversell test returned a server error');
    assert.equal((await getBatch(clerk, 'concurrency')).quantity, 1);
  });
  await test('search, sorting, pagination and pharmacy-wide summary', async () => {
    const result = await list(clerk, '?category=medicine&status=active&sortBy=expiryDate&order=asc&page=1&limit=2');
    assert.equal(result.items.length, 2); assert.ok(result.total > 2);
    assert.ok(new Date(result.items[0].expiryDate) <= new Date(result.items[1].expiryDate));
    assert.equal(result.pages, Math.ceil(result.total / 2));
    const second = await list(clerk, '?category=medicine&status=active&sortBy=expiryDate&order=asc&page=2&limit=2');
    assert.ok(second.items.every(row => !result.items.some(first => id(first) === id(row))));
    assert.ok(result.summary.total >= result.total); assert.ok(result.summary.criticalExpired >= 2);
    assert.deepEqual(second.summary, result.summary);
  });
  await test('query filters reject invalid pagination and sort; literal regex search is safe', async () => {
    for (const query of ['?page=0','?limit=100001','?maxDays=-1','?sortBy=__proto__']) expectStatus(await request('GET', `/batches${query}`, clerk.token), 400);
    const pattern = await list(clerk, '?search=%2E%2A'); assert.equal(pattern.total, 0);
    const injected = await request('GET', '/batches?category%5B%24ne%5D=medicine', clerk.token);
    if (injected.status === 200) assert.ok(injected.body.items.every(x => String(x.pharmacyId) === String(clerk.user.pharmacyId)));
    else expectStatus(injected, 400);
  });
  await test('admin deletes a batch in own shared inventory only', async () => {
    await receive('delete-by-admin', clerk);
    expectStatus(await request('DELETE', `/batches/${id(batches['delete-by-admin'])}`, admin.token), 200, 204);
    assert.equal((await list(clerk, `?search=${encodeURIComponent(batches['delete-by-admin'].batchNumber)}`)).total, 0);
  });
}

async function start() {
  await mongoose.connect(testUri, { dbName: generatedDb, serverSelectionTimeoutMS: 10000 });
  const handshake = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!handshake.setName) throw new Error('QA requires a MongoDB replica set to exercise transactions');
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  browserServer = process.env.QA_BROWSER === '1';
  if (browserServer) {
    const dist = path.resolve(__dirname, '../../frontend/dist');
    assert.ok(fs.existsSync(path.join(dist, 'index.html')), 'Build frontend first with npm run build');
    const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
    // Serve locally from same origin, as in the target deployment, with no external calls.
    server = http.createServer((req, res) => {
      const urlPath = new URL(req.url, 'http://localhost').pathname;
      if (urlPath.startsWith('/api/')) return app(req, res);
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
      let decoded;
      try { decoded = decodeURIComponent(urlPath); } catch { res.writeHead(400); return res.end(); }
      const candidate = path.resolve(dist, '.' + decoded);
      if (!candidate.startsWith(dist + path.sep) && candidate !== dist) { res.writeHead(404); return res.end(); }
      const file = fs.existsSync(candidate) && fs.statSync(candidate).isFile() ? candidate : path.join(dist, 'index.html');
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  } else server = http.createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
  console.log(`Isolated regression target: ${base} (disposable DB ${generatedDb})`);
  const ctx = { test, expectStatus, request, users, batches, runId, dateAt, monthYear, fixture, list, preview, confirm, auditSummary, auditRows, base, password, email, workbook, register, signIn, requestJoin, approve, onboard, findTeamUser, noCredentials, id, User, Pharmacy };
  if (process.env.QA_LEGACY_ONLY === '1') {
    await require('./legacy-compat.cjs')(ctx);
    return;
  }
  await require('./registration-auth.cjs')(ctx);
  await require('./legacy-compat.cjs')(ctx);
  await inventoryTests();
  await require('./import-audit.cjs')(ctx);
  if (process.env.QA_SERVERLESS_WRAPPER === '1') await require('./serverless-wrapper.cjs')(ctx);
  if (browserServer) await require('../../frontend/tests/browser-regression.cjs')(ctx);
  else console.log('Browser tests skipped: enable QA_BROWSER=1 after building frontend');
}
start().catch(error => {
  const safe = String(error.message || error).replaceAll(password,'[redacted]');
  console.error(`FATAL ${safe}`); states.failed++; states.failures.push(safe);
}).finally(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  if (mongoose.connection.readyState === 1) {
    // Test-created database only; never use the operator's Atlas or existing database.
    if (mongoose.connection.name === generatedDb) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
  console.log(`\nRESULT ${states.passed} passed; ${states.failed} failed`);
  process.exitCode = states.failed ? 1 : 0;
});
