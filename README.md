# Pharmacy & Lab Kit Batch Expiry Tracker (v2)

A React, Express and MongoDB inventory application for a pharmacy team. Each pharmacy is an isolated tenant: its Clerk, Pharmacist, and Administrator accounts share inventory and audit records, but cannot access any other pharmacy's information.

## Features

- Direct registration with role selection, separate pharmacy creation, and administrator-approved membership requests.
- Clerk receives batches and imports Excel stock; pharmacists share the same stock and can dispense, quarantine, and return it; administrators manage their own team, can delete incorrect batches, and view/download the audit archive.
- FEFO (First Expired, First Out) enforced by the backend within the same normalized product/category; expired or within-30-calendar-day stock cannot be dispensed.
- Inventory transactions serialize changes per pharmacy, preventing stale-stock concurrent dispensing and preserving an audit event for committed operations.
- Search, category/status filters, pagination, tenant-wide summary, expiry buckets, and eligibility indicators.
- Excel .xlsx/.xls preview and all-or-nothing confirmation of valid rows. Maximum 2 MB, 250 rows, 50 columns; reject negative/fractional quantities, malformed dates, formulas in imported fields, and duplicate batch numbers. MM/YY expires at the end of the indicated month.
- Persistent MongoDB audit events and streamed gzip NDJSON export.
- One-hour signed sessions, current DB-backed authorization, session revocation on logout/role change, hashed passwords, persistent authentication throttling, bounded input, and security headers.

## Quick start (development)

Requirements: Node.js 22 or 24 LTS, npm, MongoDB Atlas or a **local MongoDB replica set** (transactions require a replica set or sharded cluster).

From the repository root:

```bash
npm ci
cp backend/.env.example backend/.env
```

Set the dedicated development database URI/name, a unique JWT secret (at least 32 bytes) in the untracked backend/.env file. Do not store real credentials in Git or share them in chat. See [deployment instructions](docs/DEPLOYMENT.md).

Start these in separate terminals:

```bash
npm run dev:backend
npm run dev:frontend
```

Open https://pharmacy-batch-expiry-tracker.vercel.app/. The local Vite proxy sends API calls to backend port 5001. Choose **Register** and **Create a new pharmacy** as an administrator. Staff joining an existing pharmacy select their role and enter the pharmacy ID from the administrator’s Team page. The administrator verifies their identity and approves them in Team before they can sign in.

## Role permissions

| Action | Clerk | Pharmacist | Administrator |
|---|---|---|---|
| Shared dashboard and stock listing | Yes | Yes | Yes |
| Receive and Excel import | Yes | Yes | Yes |
| Dispense eligible stock, quarantine, return | No | Yes | No |
| View / export shared audit events | No | Yes | Yes |
| Delete mistaken inventory record | No | No | Yes |
| Approve requests, update, and remove staff | No | No | Yes |

Administrators can only manage members of their own pharmacy. Users may request any role, but cannot access an existing pharmacy before an administrator approves their request. A new pharmacy always has a distinct ID, even if its display name matches another pharmacy. Administrators must verify the applicant’s identity and email independently before approval; administrator approval grants full admin access and cannot be undone through ordinary staff management.

## Tests and build

```bash
npm run build
npm audit
# Test with your local mongod executable (disposable database only):
QA_MONGOD_BIN=/path/to/mongod bash backend/tests/run-local.sh
```

See [QA regression instructions](docs/QA_REGRESSION.md) for browser tests and the test matrix. The harness deliberately refuses a non-loopback MongoDB URI and cleans up its generated QA database. Never point tests at production.

## API

| Endpoint | Purpose |
|---|---|
| GET /api/health | Database-backed readiness |
| POST /api/auth/register | Create a pharmacy as admin or request membership in an existing pharmacy |
| POST /api/auth/login | Sign in |
| GET /api/auth/me | Validate current identity |
| POST /api/auth/logout | Revoke the user's active bearer sessions |
| GET /api/users | Tenant-scoped admin directory |
| POST /api/users/:id/approve or /reject | Approve or reject a pending membership request (admin; own pharmacy only) |
| GET, PUT, DELETE /api/users/:id | Manage staff or view member (admin; own pharmacy only) |
| GET, POST /api/batches | Shared stock listing / receive |
| PUT /api/batches/:id/dispense | Dispense (pharmacist) |
| PUT /api/batches/:id/quarantine | Quarantine (pharmacist) |
| PUT /api/batches/:id/return | Return (pharmacist) |
| DELETE /api/batches/:id | Remove mistaken record (admin) |
| POST /api/import/preview | Validate spreadsheet without writing |
| POST /api/import/confirm | Confirm validated rows atomically |
| GET /api/batches/audit/summary | Tenant audit summary |
| GET /api/batches/audit/export | Gzip NDJSON audit download |

## Deployment and existing data

Vercel hosts the Vite SPA and same-origin Express Node function; Atlas holds all application state, including membership requests, rate-limit records and audits. See [deployment runbook](docs/DEPLOYMENT.md).

**Do not use the old `seed.js` against any database.** It is now disabled. v1 records did not identify a pharmacy; they are not silently reassigned. Existing databases remain untouched. A verified operator must separately review/export, back up and explicitly assign any legacy records to the right pharmacy before migrating them. Historic architecture and codebase guide documents in this repository are v1 snapshots and not the authoritative v2 deployment instructions.

This is a classroom/demo inventory project, not a certified pharmacy or clinical system. Validate operational policy and regulatory requirements before real-world use.
