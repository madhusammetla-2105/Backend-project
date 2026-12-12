# Pharmacy & Lab Kit Batch Expiry Tracker — Key Features

A batch-centric MERN web application that replaces manual notebooks/spreadsheets for tracking medicine and lab-kit batches by expiry date. Enforces FEFO (First Expired, First Out) dispensing, role-based access, expiry buckets, quarantine locks, and streamed audit exports.

---

## 1. Batch-Level Tracking (instead of flat totals)

Every incoming delivery creates a distinct batch record storing:
- `itemName`, `category` (medicine / lab_kit / consumable)
- `batchNumber` (required), `supplier`, `shelfLocation`
- `quantity`, `expiryDate` (required), `status`
- `addedBy` (which user logged it), `createdAt`

This lets staff see **which lot each unit came from and when that specific lot expires** — solving the ~200-SKU notebook breakdown described in the problem.

---

## 2. Authentication & Role-Based Access Control (RBAC)

- **Registration** hashes passwords with `bcrypt`; **login** issues a signed **JWT** containing `{ userId, role }`.
- `authenticateToken` middleware — rejects missing/invalid tokens with `401 Unauthorized`, attaches `req.user`.
- `authorizeRoles(...)` — returns `403 Forbidden` on unauthorized attempts.

| Role | Permissions |
|---|---|
| **clerk** | Record incoming batches (`POST /api/batches`), view FEFO picking lists (`GET /api/batches`) |
| **pharmacist** | Dispense stock via FEFO (`PUT .../dispense`), quarantine lots (`PUT .../quarantine`), log distributor returns (`PUT .../return`) |
| **admin** | Manage users, delete mistaken records (`DELETE /api/batches/:id`), export audit archive |

---

## 3. Automated FEFO Dispensing & Shelf-Order Warnings

- When stock is dispensed, MongoDB sorts active batches by `expiryDate` ascending → the earliest-expiring valid batch is picked first.
- Dispense is blocked (`400 Bad Request`) if the batch is quarantined or already expired.
- When a new delivery is logged, the API checks existing active batches of the same item and flags an **out-of-order warning** if the new batch expires *earlier* than stock already on the shelf — telling staff to place it in front (FEFO over FIFO).

---

## 4. Date-Driven Expiry Buckets

Backend date queries organize stock into actionable buckets (days until expiry):

| Bucket | Days | Action |
|---|---|---|
| **Safe** | > 180 | Normal sale / lab use |
| **Monitor / Return Window** | 31–180 | Prioritize dispensing or initiate distributor return |
| **Critical / Expired** | ≤ 30 or past expiry | Blocked from dispensing → quarantined |

Quarantined / expired stock can never be issued by mistake.

---

## 5. REST API Query Engine (search, filter, sort, paginate)

`GET /api/batches` supports dynamic query strings such as:

```
?search=amox&category=medicine&maxDays=90&status=active
&sortBy=expiryDate&order=asc&page=1&limit=10
```

- **Recall / batch search:** `$regex` across `itemName` and `batchNumber` to isolate recalled batches in seconds.
- **Expiry-window filter:** `cutoffDate = now + maxDays days`; `expiryDate: { $lte: cutoffDate }`.
- **FEFO sort + pagination:** `.sort({ expiryDate: 1 })`, `.skip()`, `.limit()`.

---

## 6. File System Audit Trail (`fs`)

An async `fs.appendFile()` logger writes one line per event into `logs/batch_audit.log`:
- Batch receipt, dispense, blocked expired-dispense attempt, quarantine hold, distributor return.

Each entry is timestamped, creating an immutable compliance trail.

---

## 7. Streamed Audit Export (`streams` + `zlib`)

- **`GET /api/batches/audit/summary`** — checks log size via `fs.stat()` and uses `fs.createReadStream()` to count `QUARANTINE`, `BLOCKED_EXPIRED`, and `RETURN_INITIATED` events chunk-by-chunk (never loads the whole file into RAM).
- **`GET /api/batches/audit/export`** — pipes `fs.createReadStream("logs/batch_audit.log")` through `zlib.createGzip()` via `stream.pipeline()` so an inspector-ready `.gz` audit archive downloads directly.

---

## 8. React Frontend (4 views)

1. **Login / Register** — authenticates as clerk / pharmacist / admin; JWT persisted in `localStorage`.
2. **FEFO & Expiry Alert Dashboard** — color-coded count cards (Expired/Quarantined, Critical <30 days, Return Window 31–90 days, Monitor 91–180 days), live search/category/window filters, pagination, and a **"FEFO Next-Out"** badge highlighting the earliest-expiring active batch per item.
3. **Receiving & Dispense Workspace** — Receive Batch Form (clerk/pharmacist) with out-of-order warning popup; Dispense & Quarantine Controls (pharmacist) — FEFO Dispense button disabled on quarantined/expired rows, plus Quarantine / Mark Returned actions.
4. **Compliance & Audit Panel** (admin/pharmacist) — stream-counted quarantine/expiry stats and a **"Download Audit Archive (.gz)"** button.

---

## 9. Demo Scope Guardrails (per syllabus)

- Barcode/QR scanners replaced by standard React form inputs.
- External WhatsApp/SMS notifications replaced by in-app dashboard alert buckets.
- Classroom demos use synthetic medicine and lab-kit data.

---

*Plan kept aside at `/Users/madhusammetla/.claude/plans/pasted-content-id-8da6-here-is-expressive-yao.md`. Implementation awaits your go-ahead.*