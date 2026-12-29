/* Simulates Vercel's Node handler and internal API rewrite with a real local database. */
'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { gunzipSync } = require('node:zlib');

module.exports = async(ctx) => {
  const { test, users, password, batches, workbook, monthYear, runId } = ctx;
  const handler = require('../../api/index');
  const server = http.createServer((req,res) => {
    // Vercel injects these Node response helpers; our direct local simulation does too.
    res.status = code => { res.statusCode = code; return res; };
    res.json = body => { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(body)); return res; };
    Promise.resolve(handler(req,res)).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const route = name => `${base}/api/index?__trackerRoute=${encodeURIComponent(name)}`;
  const fetchLocal = (url, options={}) => fetch(url,{ ...options, signal:AbortSignal.timeout(15000) });
  const auth = role => ({Authorization:`Bearer ${users[role].token}`});
  try {
    await test('serverless wrapper: direct and rewritten health use real database',async()=>{
      for(const url of [`${base}/api/health`,route('health')]) {
        const res=await fetchLocal(url); assert.equal(res.status,200); assert.equal((await res.json()).status,'ok');
      }
    });
    await test('serverless wrapper: JSON login through rewritten route',async()=>{
      const res=await fetchLocal(route('auth/login'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:users.clerk.user.email,password})});
      assert.equal(res.status,200); const result=await res.json(); assert.equal(result.user.role,'clerk'); assert.ok(result.token);
    });
    await test('serverless wrapper: rewritten route retains authenticated query filters',async()=>{
      const res=await fetchLocal(`${route('batches')}&search=${encodeURIComponent(batches.shared.batchNumber)}`,{headers:auth('clerk')});
      assert.equal(res.status,200); const result=await res.json(); assert.equal(result.total,1); assert.equal(result.items[0].batchNumber,batches.shared.batchNumber);
    });
    await test('serverless wrapper: multipart workbook preview through rewritten route',async()=>{
      const stock=workbook([['Product','Batch','Expiry','Quantity'],['QA serverless import',`${runId}-serverless`,monthYear(new Date(Date.now()+150*86400000)),5]]);
      const form=new FormData(); form.append('file',new Blob([stock]),'qa.xlsx');
      const res=await fetchLocal(route('import/preview'),{method:'POST',headers:auth('clerk'),body:form});
      assert.equal(res.status,200); assert.equal((await res.json()).valid,1);
    });
    await test('serverless wrapper: protected audit streams gzip and unsafe/empty rewrites reject',async()=>{
      const archive=await fetchLocal(route('batches/audit/export'),{headers:auth('admin')});
      assert.equal(archive.status,200); assert.ok(gunzipSync(Buffer.from(await archive.arrayBuffer())).toString().trim().length);
      for(const url of [`${base}/api/index`,route('../users'),route('batches')]) {
        const res=await fetchLocal(url); assert.ok([401,404].includes(res.status));
      }
    });
  } finally {
    server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));
  }
};
