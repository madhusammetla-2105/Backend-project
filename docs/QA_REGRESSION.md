# Regression checks (disposable local MongoDB)

These tests exercise the **actual Express API, MongoDB transactions and indexes**, and optionally the production React build using Chromium. Test users, emails, inventory, secrets and pharmacy records are synthesized on every run. Never use an Atlas/production connection; the harness rejects remote connection strings and creates/deletes a unique `pharmacy_qa_*` database.

## Run the backend checks

Requirements: Node.js supported by `backend/package.json`, installed backend dependencies, and a local MongoDB binary that supports replica sets. The convenience runner starts a new loopback-only replica set on an available port and removes its disposable files on exit:

```bash
cd backend
npm ci
bash tests/run-local.sh
```

If `mongod` is outside PATH, set `QA_MONGOD_BIN=/absolute/path/to/mongod`.

Alternatively, use an already-running **local disposable** replica set (not shared with production):

```bash
cd backend
QA_MONGODB_URI='mongodb://127.0.0.1:27028/?replicaSet=rs0' node tests/regression.cjs
```

## Include browser tests

Build the frontend before running the harness, install Playwright and Chromium in an isolated QA tools directory (not as production dependencies), and pass the module path:

```bash
cd frontend
npm ci
npm run build
cd ..
npm install --prefix /tmp/batchtracker-qa-tools playwright
/tmp/batchtracker-qa-tools/node_modules/.bin/playwright install chromium
cd backend
QA_BROWSER=1 QA_PLAYWRIGHT_MODULE=/tmp/batchtracker-qa-tools/node_modules/playwright \
  bash tests/run-local.sh
```

Optional `QA_CHROMIUM_PATH` points to an already-installed compatible Chrome/Chromium binary. `QA_CHROMIUM_PACKAGE` can point to the module entrypoint of an installed serverless Chromium distribution. Browser tests serve the built frontend and API from the **same local origin** and require no external browser access.

## Include the serverless handler smoke checks

Set `QA_SERVERLESS_WRAPPER=1` to additionally test the `api/index.js` Node handler against the same isolated database. The checks simulate direct and internally rewritten URLs, JSON login, authenticated search, multipart preview and gzip audit download. This is not a substitute for a real protected deployment smoke test.

## Coverage

* Direct administrator registration; role selection, pending membership requests, approval and rejection, password hashing, invalid input, concurrent requests, tenant authorization and denied access before approval.
* Pharmacy-shared inventory, cross-pharmacy isolation, scoped team administration, role changes and stale JWTs, deleted-account sessions.
* Batch receiving, duplicate prevention, strict validation, search/filter/sort/pagination, pharmacy-wide dashboard counts, FEFO warning and enforced dispensing order, critical and expired batches, quantity and status checks, concurrent dispensing, quarantine, returns and admin deletion.
* Genuine `.xlsx` and `.xls` previews, negative/fractional quantities, invalid or fake files, atomic confirmation, duplicate detection, end-of-month expiry, scoped ownership.
* Tenant-scoped durable audit counts, actor/timestamp attribution, genuine gzip NDJSON export and non-permissive CORS.
* Browser signup/sign-in/sign-out, dashboard and search, manual receiving and importing, shared pharmacy inventory, dispensing/quarantine/returns, audit download, Admin audit route, Team UI and cross-pharmacy isolation.

Exit code `0` means all requested checks passed. Any failed or fatal check exits nonzero. If `QA_BROWSER=1` wasn't requested, the runner explicitly marks browser checks as skipped. Dependency auditing, hosting configuration and external production smoke tests remain separate release gates.
