/* Only used by run-local.sh for a new disposable single-node local replica set. */
'use strict';
const mongoose = require('mongoose');
const port = Number(process.env.QA_LOCAL_PORT);
const name = process.env.QA_LOCAL_REPLSET;
if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^qa_rs_[A-Za-z0-9_]+$/.test(name || '')) throw new Error('Invalid disposable replica set settings');
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function main() {
  let connection;
  const timeout = Date.now()+30000;
  while (Date.now()<timeout && !connection) {
    try {
      connection = await mongoose.createConnection(`mongodb://127.0.0.1:${port}/admin?directConnection=true`,{serverSelectionTimeoutMS:800}).asPromise();
    } catch { await sleep(300); }
  }
  if (!connection) throw new Error('Disposable MongoDB was not reachable');
  try {
    const admin=connection.db.admin();
    const current=await admin.command({hello:1});
    if (current.setName) throw new Error('Refusing to initialize a replica set on an already-configured server');
    await admin.command({replSetInitiate:{_id:name,members:[{_id:0,host:`127.0.0.1:${port}`} ]}});
    while(Date.now()<timeout) {
      try {
        const status=await admin.command({hello:1});
        if(status.isWritablePrimary && status.setName===name) return;
      } catch { /* election in progress */ }
      await sleep(300);
    }
    throw new Error('Disposable replica set did not elect a primary');
  } finally { await connection.close(); }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
