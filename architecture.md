> **Historical v1 design snapshot.** This document predates pharmacy-scoped access, transactional stock and audits, invitation-only registration, and the non-destructive v2 deployment. Do not use its legacy seed, passwords, or environment instructions. Current instructions: [README](README.md) and [Deployment](docs/DEPLOYMENT.md).

# Architecture — Pharmacy & Lab Kit Batch Expiry Tracker (MERN)

## 1. Project Structure

```
backend project/
├── architecture.md                    # This document
├── AGENTS.md                          # Agent coordination guidelines
├── CLAUDE.md                          # Project instructions (Ruflo)
├── features.md                        # Key features specification
├── .gitignore                         # Git ignore rules
├── .mcp.json                          # MCP server configuration
│
├── backend/                           # Express + Mongoose backend (port 5000)
│   ├── server.js                      # Entry point: Express listener, mongoose connect, graceful shutdown
│   ├── package.json                   # Backend dependencies & scripts
│   ├── package-lock.json
│   ├── .env                           # Environment variables (local, gitignored)
│   ├── .env.example                   # Environment variable template
│   ├── .gitignore                     # Backend-specific gitignore
│   ├── seed.js                        # Demo seeder: 3 users + 5 sample batches
│   │
│   └── src/
│       ├── app.js                     # Express app: middleware, route mounting, 404 + error handlers
│       │
│       ├── config/
│       │   └── db.js                  # mongoose.connect(MONGODB_URI), dbName: 'pharmacy'
│       │
│       ├── controllers/
│       │   ├── authController.js      # POST /register, POST /login (bcryptjs + JWT)
│       │   ├── batchController.js     # GET/POST/PUT/DELETE batches, dispense, quarantine, return
│       │   ├── auditController.js     # GET /audit/summary (stream-chunked), GET /audit/export (gzip)
│       │   └── userController.js      # GET/PUT/DELETE /users (admin CRUD)
│       │
│       ├── middleware/
│       │   ├── auth.js                # authenticateToken (401/403), authorizeRoles (RBAC)
│       │   └── errorHandler.js        # Global JSON error handler
│       │
│       ├── models/
│       │   ├── User.js                # name, email(unique), password(bcrypt), role(enum)
│       │   └── BatchItem.js           # itemName, category, batchNumber, qty, expiryDate, status, addedBy
│       │
│       ├── routes/
│       │   ├── authRoutes.js          # POST /api/auth/register, /api/auth/login
│       │   ├── batchRoutes.js         # All batch + audit routes with role guards
│       │   ├── auditRoutes.js         # GET /api/batches/audit/summary, /api/batches/audit/export
│       │   └── userRoutes.js          # GET/PUT/DELETE /api/users (admin only)
│       │
│       ├── utils/
│       │   └── auditLogger.js         # fs.appendFileSync to logs/batch_audit.log
│       │
│       └── logs/                      # Created at runtime: batch_audit.log (gitignored)
│
├── frontend/                          # Vite + React SPA (port 5173)
│   ├── index.html
│   ├── package.json                   # Frontend dependencies & scripts
│   ├── package-lock.json
│   ├── vite.config.js                 # Vite config: port 5173, /api proxy to :5000
│   │
│   └── src/
│       ├── main.jsx                   # React entry point
│       ├── App.jsx                    # Router: public routes (/login, /register) + protected routes
│       │
│       ├── api/
│       │   └── index.js               # fetch wrapper with Bearer token from localStorage
│       │
│       ├── components/
│       │   └── PrivateRoute.jsx       # Auth + role-gating wrapper
│       │
│       ├── context/
│       │   └── AuthContext.jsx        # JWT in localStorage, login/register/logout state
│       │
│       └── pages/
│           ├── Login.jsx              # Sign in form
│           ├── Register.jsx           # Create account form (name, email, password, role)
│           ├── Dashboard.jsx          # FEFO & Expiry Alert Dashboard (count cards, filters, table)
│           ├── ReceiveBatch.jsx       # Receive batch form + out-of-order warning popup
│           ├── Dispense.jsx           # FEFO dispense form, quarantine / return actions
│           └── Audit.jsx              # Compliance panel: stream-counted stats + .gz download
│
└── .claude/, .claude-flow/, .swarm/, .codex/  # Agent coordination & memory tooling (runtime)
```

---

## 2. Problem Statement

Independent pharmacies, clinic dispensaries, and diagnostic/research labs typically track only total item quantities without recording which manufacturing batch (lot) each unit came from or when that specific batch expires. Staff fall back on fragile manual workarounds:

- **Paper notebooks & monthly shelf sweeps** — break down around 200 SKUs when multiple batches from the same supplier sit on one shelf with different expiry dates.
- **Colored stickers & taped printouts** — manually rotated and recopied; error-prone under workload.
- **Stale spreadsheets** — conditional formatting breaks the moment staff remove items without logging the removal.

**Real-world consequences:**

- **Out-of-order deliveries & the FIFO trap:** New shipments often expire sooner than stock already on the shelf. Standard FIFO overlooks earlier-expiring batches, which then expire unsold. Medicines and lab kits require **FEFO (First Expired, First Out)**.
- **Missed distributor return windows:** Distributors accept near-expiry returns only within a strict pre-expiry window (commonly 1–3 months). Once a batch expires, the pharmacy absorbs 100% of the dead-stock loss.
- **Patient safety, recalls & inspection risks:** Mixing expired items with good stock creates the danger of dispensing expired medication or using invalid lab kits, and invites regulatory penalties. Paper logs make supplier recalls slow to trace.

---

## 3. Solution Overview

A batch-centric MVC web application (MERN stack) that replaces manual notebooks and spreadsheets. All expiry logic, FEFO enforcement, and audit exports live inside clean Express APIs, MongoDB queries, Node.js core modules (`fs`, `stream`, `zlib`), and a 4-page React SPA.

**Demo scope guardrails:** Barcode/QR scanners are replaced with standard React form inputs; external WhatsApp/SMS notifications are replaced by in-app dashboard alert buckets; classroom demos use synthetic medicine and lab-kit data.

---

## 4. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                         CLIENT (React SPA)                          │
│  Login • Register • Dashboard • Receive/Dispense • Audit            │
│  JWT persisted in localStorage                                      │
│  Role-gated routes (clerk / pharmacist / admin)                     │
└─────────────────────────────────────────────────────────────────────┘
                              HTTPS / fetch
                     (localhost:5173 → http://localhost:5000)
┌─────────────────────────────────────────────────────────────────────┐
│                       API LAYER (Express)                           │
│  Routes: /api/auth  •  /api/batches  •  /api/users                  │
│            /api/batches/audit                                       │
│  Middleware: authenticateToken (JWT verify) + authorizeRoles (RBAC) │
└─────────────────────────────────────────────────────────────────────┘
                              Mongoose ODM
                    (mongodb+srv://  or  mongodb://127.0.0.1:27017)
┌─────────────────────────────────────────────────────────────────────┐
│                    DATABASE (MongoDB, db: pharmacy)                 │
│  Collections: users, batchItems                                     │
│  Indexes: itemName+expiryDate, status+expiryDate                    │
└─────────────────────────────────────────────────────────────────────┘
                              Node.js fs / stream / zlib
┌─────────────────────────────────────────────────────────────────────┐
│                 AUDIT TRAIL (logs/batch_audit.log)                  │
│  • Append-only JSONL log (fs.appendFileSync)                        │
│  • Streamed summary (createReadStream, chunk-count)                 │
│  • Gzip-piped .gz export (stream.pipeline + createGzip)             │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 5. Layer Responsibilities & Syllabus Mapping

| Layer | Technologies | Syllabus Concepts | Responsibility |
|---|---|---|---|
| **Frontend** | React SPA, React Router, fetch API, date-fns, Tailwind CSS | Hooks, conditional role UI, query URLs | Displays expiry buckets, FEFO badges, out-of-order shelf alerts, pagination controls |
| **API & Auth** | Express, bcryptjs, jsonwebtoken, mongoose | MVC layout, bcrypt, JWT, authorizeRoles | Enforces clerk/pharmacist/admin boundaries (401/403), blocks expired dispenses (400) |
| **Database** | MongoDB + Mongoose | Schema validation, $regex, $lte, .sort(), .skip(), .limit() | Powers FEFO ordering, batch recall search, 30/90/180-day expiry filtering |
| **File I/O & Streams** | Node.js core (fs, stream, zlib) | fs.appendFile, fs.stat, createReadStream, zlib.createGzip, pipeline | Writes immutable audit logs; streams .gz inspection archives |

---

## 6. Data Models

### User (`backend/src/models/User.js`)
| Field | Type | Constraints |
|---|---|---|
| `name` | String | Required, trimmed |
| `email` | String | Required, unique, lowercase, trimmed |
| `password` | String | Required, min 6 chars, `select: false` |
| `role` | String | Enum: `clerk` \| `pharmacist` \| `admin`, default `clerk` |
| `createdAt`, `updatedAt` | Date | Mongoose timestamps |

### BatchItem (`backend/src/models/BatchItem.js`)
| Field | Type | Constraints |
|---|---|---|
| `itemName` | String | Required, trimmed, indexed |
| `category` | String | Enum: `medicine` \| `lab_kit` \| `consumable`, required, indexed |
| `batchNumber` | String | Required, trimmed, indexed |
| `supplier` | String | Trimmed |
| `shelfLocation` | String | Trimmed |
| `quantity` | Number | Required, min 0 |
| `expiryDate` | Date | Required, indexed |
| `status` | String | Enum: `active` \| `quarantined` \| `returned_to_distributor` \| `disposed`, default `active`, indexed |
| `addedBy` | ObjectId | Ref: `User`, required |
| `createdAt`, `updatedAt` | Date | Mongoose timestamps |

**Compound indexes:** `{ itemName: 1, expiryDate: 1 }`, `{ status: 1, expiryDate: 1 }` — support FEFO sort and expiry-window queries.

---

## 7. API Route Map

| Method | Path | Role | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | public | Hash password (bcryptjs), create user |
| `POST` | `/api/auth/login` | public | Verify credentials, sign JWT `{userId, role}` |
| `GET` | `/api/batches` | clerk/pharmacist/admin | List batches; query `search`, `category`, `maxDays`, `status`, `sortBy`, `order`, `page`, `limit` |
| `POST` | `/api/batches` | clerk/pharmacist | Create batch; flag out-of-order warning if new batch expires earlier than existing active stock |
| `PUT` | `/api/batches/:id/dispense` | pharmacist | Validate `status === "active"` and `expiryDate > now` (else 400); FEFO deduct quantity |
| `PUT` | `/api/batches/:id/quarantine` | pharmacist | Set `status = quarantined` |
| `PUT` | `/api/batches/:id/return` | pharmacist | Set `status = returned_to_distributor` |
| `DELETE` | `/api/batches/:id` | admin | Delete mistaken record |
| `GET` | `/api/batches/audit/summary` | pharmacist/admin | Stream-counted `QUARANTINE_BATCH`, `BLOCKED_EXPIRED`, `RETURN_INITIATED` events |
| `GET` | `/api/batches/audit/export` | pharmacist/admin | Pipe log through `zlib.createGzip()` → `.gz` download |
| `GET` | `/api/users` | admin | List all users (no passwords) |
| `GET` | `/api/users/:id` | admin | Get a single user |
| `PUT` | `/api/users/:id` | admin | Update user role / name / email |
| `DELETE` | `/api/users/:id` | admin | Delete a user |
| `GET` | `/api/health` | public | Health check |

---

## 8. Core Domain Rules

### FEFO Dispensing
- When stock is dispensed, MongoDB sorts active batches by `expiryDate` ascending; the earliest-expiring valid batch is picked first.
- Dispense is blocked (400) if the batch is quarantined or already expired.
- When quantity reaches 0, batch `status` becomes `disposed`.
- Every dispense, quarantine, return, and blocked-expired attempt is appended to the audit log.

### Shelf-Order (Out-of-Order) Warning
- When a new delivery is logged, the API checks existing active batches of the same `itemName`.
- If the new batch expires earlier than stock already on the shelf, an `outOfOrderWarning` flag is returned so staff place it in front (FEFO over FIFO).

### Expiry Buckets
| Bucket | Days to Expiry | Action |
|---|---|---|
| **Safe** | > 180 | Normal sale / lab use |
| **Monitor / Return Window** | 31–180 | Prioritize dispensing or initiate distributor return |
| **Critical / Expired** | ≤ 30 or past expiry | Blocked from dispensing → quarantined |

Quarantined/expired stock can never be issued by mistake.

### Audit Trail
- Every batch receipt, dispense, blocked-expired attempt, quarantine hold, and distributor return is written as a timestamped JSON line to `logs/batch_audit.log` via `fs.appendFileSync`.
- `GET /api/batches/audit/summary` streams the log with `fs.createReadStream()`, counting event types chunk-by-chunk (never loads the whole file into RAM).
- `GET /api/batches/audit/export` pipes `createReadStream("logs/batch_audit.log")` through `zlib.createGzip()` via `stream.pipeline()` for a downloadable `.gz` archive.

---

## 9. Frontend Views

| View | Route | Roles | Purpose |
|---|---|---|---|
| Login / Register | `/login`, `/register` | public | Authenticate as clerk / pharmacist / admin; JWT in localStorage |
| Dashboard | `/dashboard` | all | Color-coded count cards, live search/category/status filters, FEFO-sorted batch table, "Next-Out" badge |
| Receive Batch | `/receive` | clerk/pharmacist | Intake form; out-of-order warning popup |
| Dispense | `/dispense` | pharmacist/admin | FEFO dispense form, active-batch table, quarantine / return actions |
| Compliance & Audit | `/audit` | pharmacist/admin | Stream-counted event stats, "Download Audit Archive (.gz)" button |

---

## 10. Tech Stack

**Backend (`backend/`):**
- `express` ^4.19.2 — web framework
- `mongoose` ^8.6.0 — MongoDB ODM
- `bcryptjs` ^2.4.3 — password hashing
- `jsonwebtoken` ^9.0.2 — JWT signing/verification
- `cors` ^2.8.5 — cross-origin requests
- `dotenv` ^16.4.5 — environment config
- `nodemon` ^3.1.0 — dev auto-restart

**Frontend (`frontend/`):**
- `react` ^18.3.1, `react-dom` ^18.3.1 — UI library
- `react-router-dom` ^6.26.0 — client-side routing
- `lucide-react` ^0.468.0 — icons
- `date-fns` ^3.6.0 — date formatting
- `vite` ^5.4.5 — build tool / dev server

**Database:** MongoDB Atlas (cloud) or local Docker `mongo` container, URI via `MONGODB_URI`.

---

## 11. Deployment & Running

1. **Backend:** `cd backend && npm install && cp .env.example .env` (set `MONGODB_URI`, `JWT_SECRET`, `PORT=5000`)
2. **MongoDB:** Start Atlas cluster or `docker run -d -p 27017:27017 mongo`
3. **Seed:** `cd backend && node seed.js` (creates admin/pharmacist/clerk users + 5 sample batches)
4. **Start backend:** `npm run dev` (runs on :5000)
5. **Frontend:** `cd frontend && npm install && npm run dev` (runs on :5173, proxies `/api` to :5000)
6. **Verify:** Register users of each role, log in, create/dispense/quarantine batches, download audit `.gz`

---

## 12. Verification Checklist (from implementation plan)

- [ ] Backend + frontend start and every route returns expected 200/401/403/400 as each role
- [ ] `logs/batch_audit.log` is appended on receipt/dispense/quarantine/return/blocked-attempt
- [ ] `/api/batches/audit/summary` returns stream-counted event stats without loading the whole log
- [ ] `/api/batches/audit/export` downloads a valid gzipped `.gz` of the log
- [ ] FEFO ordering (earliest expiry first) and out-of-order warning on receive work correctly
- [ ] `.env` is not committed (already in `.gitignore`)
