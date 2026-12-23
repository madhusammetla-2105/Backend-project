# Pharmacy & Lab Kit Batch Expiry Tracker (MERN)

A batch-centric MERN web application that replaces fragile manual notebooks and spreadsheets for tracking medicine and lab-kit batches by expiry date. Enforces **FEFO (First Expired, First Out)** dispensing, role-based access control, expiry buckets, quarantine locks, user-scoped data isolation, and a streamed audit trail.

---

## Table of Contents

- [About the Project](#about-the-project)
- [Who Is Going to Use It](#who-is-going-to-use-it)
- [What Is It Used For](#what-is-it-used-for)
- [End-to-End Flow](#end-to-end-flow)
- [Key Features](#key-features)
- [Project Structure](#project-structure)
- [Tech Stack](#tech-stack)
- [API Route Map](#api-route-map)
- [Data Models](#data-models)
- [Expiry Buckets](#expiry-buckets)
- [Getting Started](#getting-started)
- [Running the App](#running-the-app)
- [Demo / Verification Checklist](#demo--verification-checklist)
- [Security](#security)
- [License](#license)

---

## About the Project

Independent pharmacies, clinic dispensaries, and diagnostic/research labs typically track only total item quantities without recording which manufacturing batch (lot) each unit came from or when that specific batch expires. Staff fall back on fragile manual workarounds:

- **Paper notebooks & monthly shelf sweeps** — break down around 200 SKUs when multiple batches from the same supplier sit on one shelf with different expiry dates.
- **Colored stickers & taped printouts** — manually rotated and recopied; error-prone under workload.
- **Stale spreadsheets** — conditional formatting breaks the moment staff remove items without logging the removal.

**Real-world consequences:**

- **Out-of-order deliveries & the FIFO trap:** New shipments often expire sooner than stock already on the shelf. Standard FIFO overlooks earlier-expiring batches, which then expire unsold. Medicines and lab kits require **FEFO (First Expired, First Out)**.
- **Missed distributor return windows:** Distributors accept near-expiry returns only within a strict pre-expiry window (commonly 1–3 months). Once a batch expires, the pharmacy absorbs 100% of the dead-stock loss.
- **Patient safety, recalls & inspection risks:** Mixing expired items with good stock creates the danger of dispensing expired medication or using invalid lab kits, and invites regulatory penalties. Paper logs make supplier recalls slow to trace.

This application solves all of these problems by giving every batch its own record with expiry tracking, FEFO enforcement, role-based access, user-scoped data isolation, and an immutable append-only audit trail.

---

## Who Is Going to Use It

| User Role | Who They Are | What They Do |
|-----------|-------------|--------------|
| **Clerk** | Pharmacy / lab front-desk or inventory assistant | Record incoming batches (Receive Batch), view FEFO picking lists and browse batches (Dashboard) |
| **Pharmacist** | Licensed pharmacist or lab technician | Dispense stock via FEFO, quarantine lots, log distributor returns, view audit summary, export audit archive |
| **Admin** | Pharmacy owner / lab manager / system administrator | Manage users (create, view, update, delete), delete mistaken batch records, export audit archive |
| **Seller** | Product supplier / catalog manager | Add products to the product catalog (seller-only route) |

**Target environments:**
- Independent retail pharmacies
- Clinic dispensaries
- Diagnostic laboratories
- Research labs with kit inventory

**Demo scope guardrails (per syllabus):**
- Barcode/QR scanners are replaced with standard React form inputs.
- External WhatsApp/SMS notifications are replaced by in-app dashboard alert buckets.
- Classroom demos use synthetic medicine and lab-kit data.

---

## What Is It Used For

1. **Batch-level tracking** — Every incoming delivery creates a distinct batch record storing item name, category, batch number, supplier, shelf location, quantity, expiry date, status, and which user logged it. Staff see exactly which lot each unit came from and when that specific lot expires.

2. **FEFO dispensing** — When stock is dispensed, the system sorts active batches by expiry date ascending and picks the earliest-expiring valid batch first. Dispensing is blocked (400) if the batch is quarantined or already expired. When quantity reaches zero, the batch status becomes `disposed`.

3. **Shelf-order (out-of-order) warnings** — When a new delivery is logged, the API checks existing active batches of the same item. If the new batch expires earlier than stock already on the shelf, an out-of-order warning is returned so staff place it in front (FEFO over FIFO).

4. **Expiry buckets** — Stock is organized into actionable buckets based on days until expiry:
   - **Safe** (> 180 days): Normal sale / lab use
   - **Monitor / Return Window** (31–180 days): Prioritize dispensing or initiate distributor return
   - **Critical / Expired** (≤ 30 days or past expiry): Blocked from dispensing → quarantined

5. **Quarantine & returns** — Pharmacists can quarantine suspect batches or mark batches as returned to distributor. Quarantined/expired stock can never be issued by mistake.

6. **Product catalog** — Sellers can add products to the catalog (`POST /api/products/add-product`). Authenticated users can list products they own (`GET /api/products`). Product data is user-scoped so each seller sees only their own products.

7. **Audit trail** — Every batch receipt, dispense, blocked-expired attempt, quarantine hold, and distributor return is written as a timestamped JSON line to an append-only log (`logs/batch_audit.log`). The summary endpoint streams the log and counts event types without loading the whole file into memory. The export endpoint pipes the log through gzip for a downloadable `.gz` archive.

8. **Excel import** — Stock can be bulk-imported from Excel files (.xlsx/.xls) with a two-step preview/confirm workflow.

9. **User management** — Admins manage clerks, pharmacists, and other admins with role-based access control enforced at every API endpoint.

---

## End-to-End Flow

```
1. USER REGISTRATION / LOGIN
   ┌─────────────┐      ┌──────────────────┐      ┌─────────────────┐
   │ Clerk/Pharm │─────►│  POST /auth/     │─────►│  JWT issued     │
   │   /Admin    │      │   register/login │      │  {userId,role}  │
   └─────────────┘      └──────────────────┘      └─────────────────┘
                                   │
                                   ▼
2. RECEIVE A NEW BATCH
   ┌─────────────┐      ┌──────────────────┐      ┌─────────────────┐
   │   Clerk     │─────►│  POST /batches   │─────►│ Batch created   │
   │ (pharmacist)│      │   + item details │      │ + audit log     │
   └─────────────┘      └──────────────────┘      │ RECEIVE_BATCH   │
                                                   └─────────────────┘
                                   │ (out-of-order warning if earlier expiry)
                                   ▼
3. VIEW STOCK (DASHBOARD)
   ┌─────────────┐      ┌──────────────────┐      ┌─────────────────┐
   │   Any role  │─────►│  GET /batches    │─────►│ FEFO-sorted list│
   │  (filtered) │      │  search/filter   │      │ + expiry buckets│
   └─────────────┘      └──────────────────┘      └─────────────────┘
                                   │
                                   ▼
4. DISPENSE STOCK (FEFO)
   ┌─────────────┐      ┌──────────────────┐      ┌─────────────────┐
   │ Pharmacist  │─────►│  PUT /batches/:id│─────►│ Qty deducted    │
   │   + Admin   │      │   /dispense      │      │ + audit log     │
   └─────────────┘      │  (blocked if     │      │ DISPENSE_BATCH  │
   │   (seller for    │   expired/QA)    │      └─────────────────┘
   │   products only) │      └──────────────────┘
   └─────────────────────┘

5. PRODUCT CATALOG (SELLER)
   ┌─────────────┐      ┌──────────────────┐      ┌─────────────────┐
   │   Seller    │─────►│ POST /products/  │─────►│ Product created │
   │             │      │   add-product    │      │ + user-scoped   │
   └─────────────┘      └──────────────────┘      └─────────────────┘
                                   │
                                   ▼
   ┌─────────────┐      ┌──────────────────┐      ┌─────────────────┐
   │   Any role  │─────►│  GET /products   │─────►│ Own products    │
   └─────────────┘      └──────────────────┘      └─────────────────┘

6. QUARANTINE / RETURN
   ┌─────────────┐      ┌──────────────────┐      ┌─────────────────┐
   │ Pharmacist  │─────►│ PUT /quarantine  │─────►│ status updated  │
   │   + Admin   │      │ PUT /return      │─────►│ + audit log     │
   └─────────────┘      └──────────────────┘      │ QUARANTINE_     │
                                                  │ BATCH / RETURN  │
                                                  └─────────────────┘
                                   │
                                   ▼
7. AUDIT & COMPLIANCE
   ┌─────────────┐      ┌──────────────────┐      ┌─────────────────┐
   │ Pharmacist  │─────►│ GET /audit/summary│────►│ Stream-counted  │
   │   + Admin   │      │ GET /audit/export │────►│ event stats     │
   └─────────────┘      └──────────────────┘      └─────────────────┘
                                                   │ .gz download    │
                                                   └─────────────────┘
```

**End-to-end summary:** A user registers/logs in → receives batches (with out-of-order warnings) → views FEFO-sorted stock on the dashboard → dispenses the earliest-expiring active batch first → quarantines or returns stock as needed → manages products (seller) → reviews the streamed audit summary and downloads the gzip-archived audit log for compliance. Every action is immutably logged and scoped to the authenticated user.

---

## Key Features

### 1. Batch-Level Tracking (instead of flat totals)

Every incoming delivery creates a distinct batch record storing:
- `itemName`, `category` (medicine / lab_kit / consumable)
- `batchNumber` (required), `supplier`, `shelfLocation`
- `quantity`, `expiryDate` (required), `status`
- `addedBy` (which user logged it), `createdAt`

This lets staff see **which lot each unit came from and when that specific lot expires**.

### 2. Authentication & Role-Based Access Control (RBAC)

- **Registration** hashes passwords with bcrypt; **login** issues a signed JWT containing `{ userId, role }`.
- `authenticateToken` middleware — rejects missing/invalid tokens with `401 Unauthorized`, attaches `req.user`.
- `authorizeRoles(...)` — returns `403 Forbidden` on unauthorized attempts.

| Role | Permissions |
|------|-------------|
| **clerk** | Record incoming batches (`POST /api/batches`), view FEFO picking lists (`GET /api/batches`) |
| **pharmacist** | Dispense stock via FEFO (`PUT .../dispense`), quarantine lots (`PUT .../quarantine`), log distributor returns (`PUT .../return`) |
| **admin** | Manage users, delete mistaken records (`DELETE /api/batches/:id`), export audit archive |
| **seller** | Add products to catalog (`POST /api/products/add-product`) |

### 3. User-Scoped Data Isolation

Every batch and product is tagged to its creator via `addedBy`. List endpoints (`GET /api/batches`, `GET /api/products`) return **only** the data belonging to the authenticated user (`req.user.userId`). Users never see another user's batches or products.

### 4. Automated FEFO Dispensing & Shelf-Order Warnings

- When stock is dispensed, MongoDB sorts active batches by `expiryDate` ascending → the earliest-expiring valid batch is picked first.
- Dispense is blocked (`400 Bad Request`) if the batch is quarantined or already expired.
- When a new delivery is logged, the API checks existing active batches of the same item and flags an **out-of-order warning** if the new batch expires *earlier* than stock already on the shelf — telling staff to place it in front (FEFO over FIFO).

### 5. Date-Driven Expiry Buckets

| Bucket | Days | Action |
|--------|------|--------|
| **Safe** | > 180 | Normal sale / lab use |
| **Monitor / Return Window** | 31–180 | Prioritize dispensing or initiate distributor return |
| **Critical / Expired** | ≤ 30 or past expiry | Blocked from dispensing → quarantined |

Quarantined / expired stock can never be issued by mistake.

### 6. REST API Query Engine (search, filter, sort, paginate)

`GET /api/batches` supports dynamic query strings such as:
```
?search=amox&category=medicine&maxDays=90&status=active
&sortBy=expiryDate&order=asc&page=1&limit=10
```
- **Recall / batch search:** `$regex` across `itemName` and `batchNumber` to isolate recalled batches in seconds.
- **Expiry-window filter:** `cutoffDate = now + maxDays days`; `expiryDate: { $lte: cutoffDate }`.
- **FEFO sort + pagination:** `.sort({ expiryDate: 1 })`, `.skip()`, `.limit()`.

### 7. File System Audit Trail (`fs`)

An async `fs.appendFileSync` logger writes one line per event into `logs/batch_audit.log`:
- Batch receipt, dispense, blocked expired-dispense attempt, quarantine hold, distributor return.
Each entry is timestamped, creating an immutable compliance trail.

### 8. Streamed Audit Export (`streams` + `zlib`)

- **`GET /api/batches/audit/summary`** — checks log size via `fs.stat()` and uses `fs.createReadStream()` to count `QUARANTINE_BATCH`, `BLOCKED_EXPIRED`, and `RETURN_INITIATED` events chunk-by-chunk (never loads the whole file into RAM).
- **`GET /api/batches/audit/export`** — pipes `fs.createReadStream("logs/batch_audit.log")` through `zlib.createGzip()` via `stream.pipeline()` so an inspector-ready `.gz` audit archive downloads directly.

### 9. React Frontend (4 views)

1. **Login / Register** — authenticates as clerk / pharmacist / admin; JWT persisted in `localStorage`.
2. **FEFO & Expiry Alert Dashboard** — color-coded count cards (Expired/Quarantined, Critical <30 days, Return Window 31–90 days, Monitor 91–180 days), live search/category/window filters, pagination, and a **"FEFO Next-Out"** badge highlighting the earliest-expiring active batch per item.
3. **Receiving & Dispense Workspace** — Receive Batch Form (clerk/pharmacist) with out-of-order warning popup; Dispense & Quarantine Controls (pharmacist) — FEFO Dispense button disabled on quarantined/expired rows, plus Quarantine / Mark Returned actions.
4. **Compliance & Audit Panel** (admin/pharmacist) — stream-counted quarantine/expiry stats and a **"Download Audit Archive (.gz)"** button.

### 10. Excel Import

- Upload .xlsx/.xls files with required product columns (Product, Batch, Expiry MM/YY, No of Packs).
- Two-step preview/confirm workflow: validate rows without writing to DB, then confirm import.

---

## Project Structure

```
backend project/
├── README.md                      # This file
├── AGENTS.md                      # Agent coordination guidelines
├── CLAUDE.md                      # Project instructions (Ruflo)
├── architecture.md                # Architecture document
├── features.md                    # Key features specification
├── .gitignore                     # Git ignore rules
├── .mcp.json                      # MCP server configuration
│
├── backend/                       # Express + Mongoose backend (port 5000)
│   ├── server.js                  # Entry point: Express listener, mongoose connect, graceful shutdown
│   ├── package.json               # Backend dependencies & scripts
│   ├── package-lock.json
│   ├── .env.example               # Environment variable template
│   ├── .gitignore                 # Backend-specific gitignore
│   ├── .mcp.json                  # Backend MCP config
│   │
│   └── src/
│       ├── app.js                 # Express app: middleware, route mounting, 404 + error handlers
│       │
│       ├── config/
│       │   └── db.js              # mongoose.connect(MONGODB_URI), dbName: 'pharmacy'
│       │
│       ├── controllers/
│       │   ├── authController.js      # POST /register, POST /login (bcryptjs + JWT)
│       │   ├── batchController.js     # GET/POST/PUT/DELETE batches, dispense, quarantine, return
│       │   ├── productController.js   # GET /products (user-scoped), POST /products/add-product (seller)
│       │   ├── auditController.js     # GET /audit/summary (stream-chunked), GET /audit/export (gzip)
│       │   ├── userController.js      # GET/PUT/DELETE /users (admin CRUD)
│       │   └── importController.js    # Excel preview + confirm import
│       │
│       ├── middleware/
│       │   ├── auth.js                # authenticateToken (401/403), authorizeRoles (RBAC)
│       │   └── errorHandler.js        # Global JSON error handler
│       │
│       ├── models/
│       │   ├── User.js                # name, email(unique), password(bcrypt), role(enum incl. seller)
│       │   ├── BatchItem.js           # itemName, category, batchNumber, qty, expiryDate, status, addedBy
│       │   └── Product.js             # name, price, category, addedBy (owner-scoped)
│       │
│       ├── routes/
│       │   ├── authRoutes.js          # POST /api/auth/register, /api/auth/login
│       │   ├── batchRoutes.js         # All batch routes with role guards
│       │   ├── productRoutes.js       # GET /api/products, POST /api/products/add-product
│       │   ├── auditRoutes.js         # GET /api/batches/audit/summary, /api/batches/audit/export
│       │   ├── userRoutes.js          # GET/PUT/DELETE /api/users (admin only)
│       │   └── importRoutes.js        # POST /api/import/preview, /api/import/confirm
│       │
│       └── utils/
│           └── auditLogger.js         # fs.appendFileSync to logs/batch_audit.log
│
├── frontend/                      # Vite + React SPA (port 5173)
│   ├── index.html
│   ├── package.json               # Frontend dependencies & scripts
│   ├── package-lock.json
│   ├── vite.config.js             # Vite config: port 5173, /api proxy to :5000
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   │
│   └── src/
│       ├── main.jsx               # React entry point
│       ├── App.jsx                # Router: public routes (/login, /register) + protected routes
│       ├── api/
│       │   └── index.js           # fetch wrapper with Bearer token from localStorage
│       │
│       ├── components/
│       │   ├── Layout.jsx           # Sidebar + main content wrapper
│       │   ├── Sidebar.jsx          # Left navigation drawer
│       │   └── PrivateRoute.jsx     # Auth + role-gating wrapper
│       │
│       ├── context/
│       │   └── AuthContext.jsx      # JWT in localStorage, login/register/logout state
│       │
│       ├── pages/
│       │   ├── Login.jsx              # Sign in form
│       │   ├── Register.jsx           # Create account form (name, email, password, role)
│       │   ├── Dashboard.jsx          # FEFO & Expiry Alert Dashboard
│       │   ├── ReceiveBatch.jsx       # Receive batch form + out-of-order warning popup
│       │   ├── ImportBatches.jsx      # Excel import + Receive Batch combined page
│       │   ├── Dispense.jsx           # FEFO dispense form, quarantine / return actions
│       │   └── Audit.jsx              # Compliance panel: stream-counted stats + .gz download
│       │
│       └── styles/
│           ├── index.css            # Tailwind directives + custom utilities
│           └── tokens.css           # Design tokens
│
└── .claude/, .claude-flow/, .swarm/, .codex/  # Agent coordination & memory tooling (runtime, gitignored)
```

---

## Tech Stack

**Backend (`backend/`):**

| Technology | Version | Purpose |
|------------|---------|---------|
| Express | ^4.19.2 | Web framework |
| Mongoose | ^8.6.0 | MongoDB ODM |
| bcryptjs | ^2.4.3 | Password hashing |
| jsonwebtoken | ^9.0.2 | JWT signing/verification |
| cors | ^2.8.5 | Cross-origin requests |
| dotenv | ^16.4.5 | Environment config |
| nodemon | ^3.1.0 | Dev auto-restart |
| multer | ^2.5.0 | File upload handling |
| xlsx | ^0.18.5 | Excel file parsing |

**Frontend (`frontend/`):**

| Technology | Version | Purpose |
|------------|---------|---------|
| React | ^18.3.1 | UI library |
| React DOM | ^18.3.1 | DOM rendering |
| React Router DOM | ^6.26.0 | Client-side routing |
| Lucide React | ^0.468.0 | Icons |
| date-fns | ^3.6.0 | Date formatting |
| Vite | ^5.4.5 | Build tool / dev server |
| Tailwind CSS | ^3.4.1 | Styling |
| PostCSS | ^8.5.34 | CSS processing |
| Autoprefixer | ^10.7.1 | CSS vendor prefixes |

**Database:** MongoDB Atlas (cloud) or local Docker `mongo` container, URI via `MONGODB_URI`.

---

## API Route Map

| Method | Path | Role | Description |
|--------|------|------|-------------|
| `GET` | `/api/health` | public | Health check |
| `POST` | `/api/auth/register` | public | Hash password (bcryptjs), create user |
| `POST` | `/api/auth/login` | public | Verify credentials, sign JWT `{userId, role}` |
| `GET` | `/api/batches` | clerk/pharmacist/admin | List batches (user-scoped); query `search`, `category`, `maxDays`, `status`, `sortBy`, `order`, `page`, `limit` |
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
| `GET` | `/api/products` | all authenticated | List products belonging to the authenticated user |
| `POST` | `/api/products/add-product` | seller | Create a product (seller only, tagged to user) |
| `POST` | `/api/import/preview` | clerk/pharmacist/admin | Preview Excel file (no DB writes) |
| `POST` | `/api/import/confirm` | clerk/pharmacist/admin | Confirm and create batches from validated rows |

---

## Data Models

### User (`backend/src/models/User.js`)

| Field | Type | Constraints |
|-------|------|-------------|
| `name` | String | Required, trimmed |
| `email` | String | Required, unique, lowercase, trimmed |
| `password` | String | Required, min 6 chars, `select: false` |
| `role` | String | Enum: `clerk` \| `pharmacist` \| `admin` \| `seller`, default `clerk` |
| `createdAt`, `updatedAt` | Date | Mongoose timestamps |

### BatchItem (`backend/src/models/BatchItem.js`)

| Field | Type | Constraints |
|-------|------|-------------|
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

### Product (`backend/src/models/Product.js`)

| Field | Type | Constraints |
|-------|------|-------------|
| `name` | String | Required, trimmed, indexed |
| `price` | Number | Required, min 0 |
| `category` | String | Required, trimmed, indexed |
| `addedBy` | ObjectId | Ref: `User`, required, indexed |
| `createdAt`, `updatedAt` | Date | Mongoose timestamps |

---

## Expiry Buckets

| Bucket | Days to Expiry | Action |
|--------|---------------|--------|
| **Safe** | > 180 | Normal sale / lab use |
| **Monitor / Return Window** | 31–180 | Prioritize dispensing or initiate distributor return |
| **Critical / Expired** | ≤ 30 or past expiry | Blocked from dispensing → quarantined |

---

## Getting Started

### Prerequisites

- Node.js >= 20.0.0
- MongoDB (Atlas cloud or local Docker container)
- npm

### Installation

```bash
# Clone the repository
git clone https://github.com/madhusammetla-2105/Backend-project.git
cd "Backend-project"

# Install backend dependencies
cd backend
npm install

# Install frontend dependencies
cd ../frontend
npm install
```

### Environment Setup

**Backend** (`backend/.env`):

```env
PORT=5000
MONGODB_URI=mongodb+srv://<user>:<password>@cluster.mongodb.net/pharmacy?retryWrites=true&w=majority
# Local docker alternative:
# MONGODB_URI=mongodb://127.0.0.1:27017/pharmacy

JWT_SECRET=change_this_to_a_strong_random_secret
JWT_EXPIRES_IN=7d
BCRYPT_SALT_ROUNDS=10
NODE_ENV=development
```

> ⚠️ Never commit `.env` files. `.env.example` is provided as a template.

---

## Running the App

### 1. Start MongoDB

```bash
# Option A: Local Docker
docker run -d -p 27017:27017 mongo

# Option B: Use MongoDB Atlas (set MONGODB_URI in .env)
```

### 2. Start the Backend

```bash
cd backend
npm run dev      # Runs on http://localhost:5000
```

### 3. Start the Frontend

```bash
cd frontend
npm run dev      # Runs on http://localhost:5173 (proxies /api to :5000)
```

### 4. Verify

- Register users of each role, log in
- Create/dispense/quarantine batches
- Check FEFO ordering and out-of-order warnings
- Sellers: add products via `POST /api/products/add-product`
- Authenticated users: list their own products via `GET /api/products`
- Download audit `.gz` from the Compliance panel

---

## Demo / Verification Checklist

- [ ] Backend + frontend start and every route returns expected 200/401/403/400 as each role
- [ ] `logs/batch_audit.log` is appended on receipt/dispense/quarantine/return/blocked-attempt
- [ ] `/api/batches/audit/summary` returns stream-counted event stats without loading the whole log
- [ ] `/api/batches/audit/export` downloads a valid gzipped `.gz` of the log
- [ ] FEFO ordering (earliest expiry first) and out-of-order warning on receive work correctly
- [ ] Data isolation: `GET /api/batches` and `GET /api/products` return only the authenticated user's data
- [ ] Seller-only route: `POST /api/products/add-product` returns 403 for non-seller roles
- [ ] `.env` is not committed (already in `.gitignore`)

---

## Security

### Critical Rules

- NEVER commit secrets, credentials, or `.env` files
- NEVER hardcode API keys
- Always validate user input at system boundaries
- Passwords are hashed with bcrypt before storage
- JWTs are signed and verified on every authenticated request
- Role-based access control (`authorizeRoles`) enforces clerk/pharmacist/admin/seller boundaries
- Output is sanitized to prevent XSS (React handles escaping by default)

### Path Security

- All file paths are validated and absolute internally
- Directory traversal (`../`) is prevented
- Audit log writes are confined to `logs/batch_audit.log`

### Data Isolation

- Every `BatchItem` and `Product` is tagged with `addedBy` referencing the creating `User`
- List endpoints filter by `addedBy: req.user.userId`, so users never see another user's data

---

## License

This project is part of a course syllabus implementation. See the repository for usage guidelines.