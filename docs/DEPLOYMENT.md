# Secure deployment runbook (v2)

## 1. Release gate

Run `npm ci`, `npm run build`, `npm audit`, and the real MongoDB replica-set regression suite documented in QA_REGRESSION.md. Verify the exact Git revision and all failures before deployment. Use Node 24 and a dedicated Atlas database. Backend authorization fails closed if required configuration is missing.

## 2. Vercel + Atlas

The root Vercel config builds the React/Vite app to frontend/dist and routes /api/* to the Node Express handler. SPA deep links go to index.html. No browser-visible database keys are needed. MongoDB is the persistent system of record; serverless filesystems are not used for audits.

In the Vercel project’s Environment Variables settings, configure separate values per target:

| Key | Preview | Production |
|---|---|---|
| MONGODB_URI | Secret; dedicated preview DB user | Secret; dedicated production DB user |
| MONGODB_DB_NAME | pharmacy_tracker_preview | pharmacy_tracker_prod |
| JWT_SECRET | Secret; unique random >=32 bytes | Different Secret; unique random >=32 bytes |
| CORS_ORIGINS | Unset for same-origin | Unset for same-origin |

Use app-specific database users with read/write and index-creation permission on only the respective database; do not reuse an Atlas administrative account. Change database names if these already contain other/legacy records. Choose the closest available Functions region to the Atlas cluster, and configure restricted Atlas network access for the hosting environment. Do not weaken network rules just to make a failed connection work. Vercel Hobby's egress is not generally fixed; use supported private/static egress for a sensitive real-world installation. Require TLS and keep backups appropriate to the inventory's importance.

Never copy the Atlas URI to GitHub, browser code, issue comments, CI logs, shell history, screenshots, or chat. Configure values directly as hosting secrets. Do not enable unreviewed branch builds with access to production secrets. Keep preview and production data separate.

## 3. Preview, validation, then production

- Create a deployment from the reviewed feature branch or exact verified source.
- Ensure Vercel reports READY. On the exact deployment, check /api/health returns HTTP 200 {"status":"ok"}, unauthorized stock access returns 401, and /login and SPA deep links render correctly.
- In a fresh, disposable preview database, register a synthetic administrator and approve synthetic staff membership requests; verify register/login, same-pharmacy sharing, FEFO, expiry, import, audit export, and permissions. Keep preview protected where the plan supports it.
- Remove temporary preview test secrets and data only after explicit approval; leave production credentials untouched.
- Deploy verified production configuration, confirm health, open login and registration, and validate actual database connectivity without inserting real patient or medication data. Inspect runtime logs for errors without exposing tokens/URIs.
- Retain the previous working deployment for rollback. Never run a destructive seed or automatically migrate real inventory.

## 4. Initial administrator and additional pharmacies

Open /register, choose Administrator and create a new pharmacy. Each new pharmacy is isolated by its unique ID. Existing pharmacies are never selected by display name. To join, choose a role and enter the pharmacy ID supplied by the administrator. The new account cannot access any data until the administrator independently verifies the person's identity and approves their requested role in Team. Reject unknown requests. Do not approve an administrator request unless you trust that person with full administrative authority; ordinary staff management cannot revoke existing administrator accounts.

Existing active accounts and inventory remain intact. The setup token is no longer required; remove the obsolete BOOTSTRAP_TOKEN only after the new deployment is confirmed and the previous deployment is no longer needed for first-time setup. Old invitation records are no longer used and are not deleted automatically.

There is no automatic email verification or password recovery service. For a sensitive real-world rollout, add verified email ownership, authorized account recovery and an administrator revocation workflow.

## 5. Legacy data

The old application stored records per user with no pharmacy identifier. Do not drop or overwrite its collections. Keep v2 on a new named database. To migrate, backup/export legacy users, inventory and file-based audits; have the actual pharmacy owner approve an explicit tenant mapping and resolve duplicate batch numbers. Use a separately reviewed migration and verify membership and counts before cutover. Never guess tenant membership or re-enable old tokens or demo credentials.

The prior destructive seed is intentionally disabled. QA uses its own temporary databases and must not run against preview/production.

## 6. Operational limitations

The full test suite covers identified issues and common regression paths; dependency audit results are point-in-time and do not constitute a guarantee of security. Review known advisories and test before each release. Add production backups/retention, account recovery and operational monitoring in the hosting and data platforms. This educational project should not be relied on for actual regulated pharmacy operations without separate domain and compliance validation.
