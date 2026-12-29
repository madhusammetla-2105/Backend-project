# Batch Expiry Tracker — v2 key features

1. **Shared pharmacy inventory:** Clerk-created batches are visible to pharmacists and administrators in the same pharmacy. The database scopes stock, accounts, membership requests, and audit events by pharmacy ID.
2. **Secure registration:** Host-controlled first-time administrator setup; 48-hour, email-bound and single-use staff invites. Roles are assigned server-side. Bcrypt hashes passwords, one-hour JWT sessions are checked against the current database identity, and stale sessions are revoked.
3. **Batch receipt and FEFO:** Each batch stores product, category, number, supplier, location, quantity, expiry and creator. Earlier-expiring arrivals trigger a warning; dispensing must select the earliest eligible stock for that product/category.
4. **Expiry policy:** Safe (>180 days), Monitor (31–180 days), Critical (within 30 calendar days), Expired. Critical and expired stock are blocked from dispensing; quarantine/return/zero-stock status is respected.
5. **Shared role permissions:** Clerks receive and import; pharmacists additionally dispense/quarantine/return; admins manage staff, delete mistaken records, and audit. Administrators do not automatically receive dispensing permission.
6. **Search and statistics:** Bounded pagination, approved sorting, escaped search text, category and status filters, tenant-wide summary independent of the visible page, and server-computed eligibility.
7. **Excel:** .xlsx/.xls, preview before confirmation, positive whole quantities, strict dates (MM/YY = month end), duplicate and formula rejection, bounded uploads, atomic confirm with audit.
8. **Persistent audit:** Database-recorded actor and pharmacy; tenant-scoped counts and streamed gzip NDJSON export. Inventory modifications and associated audit records commit together.
9. **Concurrent integrity:** Transactions serialize a pharmacy’s inventory mutations, preventing simultaneous stock over-deductions and bypass of FEFO.
10. **Deployment:** Same-origin Vite + Express function on Vercel, MongoDB Atlas transactions, independent preview/production database configuration, HTTP security headers and environment secrets.

See [README](README.md) and [deployment runbook](docs/DEPLOYMENT.md).
