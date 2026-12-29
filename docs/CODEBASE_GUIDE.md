> **Historical v1 design snapshot.** This document predates pharmacy-scoped access, transactional stock and audits, invitation-only registration, and the non-destructive v2 deployment. Do not use its legacy seed, passwords, or environment instructions. Current instructions: [README](../README.md) and [Deployment](DEPLOYMENT.md).

# Complete Project & Codebase Guide: Pharmacy & Lab Kit Batch Expiry Tracker

> **Who this guide is for:** Someone who understands general full-stack concepts (React frontend, Express/Node backend, REST APIs, database models, JWT authentication) and is seeing **this project for the first time**.
> Every explanation below is grounded directly in the actual source code in this repository.

---

## Table of Contents

1. [What Problem Does This Project Solve? (Plain-English Overview)](#1-what-problem-does-this-project-solve-plain-english-overview)
2. [Core Domain Concepts in 2 Minutes](#2-core-domain-concepts-in-2-minutes)
3. [High-Level Architecture & Tech Stack](#3-high-level-architecture--tech-stack)
4. [How the Whole App Connects (Big-Picture Map)](#4-how-the-whole-app-connects-big-picture-map)
5. [Every File Explained: What Each File Does](#5-every-file-explained-what-each-file-does)
   - [5.1 Root & Project Configuration Files](#51-root--project-configuration-files)
   - [5.2 Backend Files (`backend/`)](#52-backend-files-backend)
   - [5.3 Frontend Files (`frontend/`)](#53-frontend-files-frontend)
6. [How Files Are Interlinked (Dependency & Connection Maps)](#6-how-files-are-interlinked-dependency--connection-maps)
   - [6.1 Backend File Dependency Graph](#61-backend-file-dependency-graph)
   - [6.2 Frontend File Dependency Graph](#62-frontend-file-dependency-graph)
   - [6.3 Frontend ↔ Backend API Link Table](#63-frontend--backend-api-link-table)
7. [End-to-End Walkthroughs: Follow a Request Through the Code](#7-end-to-end-walkthroughs-follow-a-request-through-the-code)
   - [Flow A: Logging In & Keeping the Session](#flow-a-logging-in--keeping-the-session)
   - [Flow B: Receiving a Batch Manually (and the Out-of-Order Shelf Warning)](#flow-b-receiving-a-batch-manually-and-the-out-of-order-shelf-warning)
   - [Flow C: Bulk Importing Stock from an Excel File](#flow-c-bulk-importing-stock-from-an-excel-file)
   - [Flow D: Viewing the Dashboard & Expiry Buckets](#flow-d-viewing-the-dashboard--expiry-buckets)
   - [Flow E: Dispensing Stock (FEFO) + Safety Blocks](#flow-e-dispensing-stock-fefo--safety-blocks)
   - [Flow F: Audit Trail Summary & `.gz` Export (Streams + Gzip)](#flow-f-audit-trail-summary--gz-export-streams--gzip)
8. [Role-Based Access Control (Who Can Do What?)](#8-role-based-access-control-who-can-do-what)
9. [Database Schema & Audit Log Format](#9-database-schema--audit-log-format)
10. [Important Code Quirks, Legacy Files & Differences From Docs](#10-important-code-quirks-legacy-files--differences-from-docs)

---

## 1. What Problem Does This Project Solve? (Plain-English Overview)

Imagine a small pharmacy, clinic dispensary, or diagnostic laboratory with ~200 different medicines, test kits, and medical supplies.

In a regular retail store, if you have 50 bottles of water, you just store the number `50` in a spreadsheet. **You cannot do that safely in a pharmacy or lab**, because:

1. **Same item, different manufacturing batches ("lots"):**
   Suppose you already have 20 boxes of *Amoxicillin 250mg* on the shelf expiring in **December 2027**. Today a new delivery arrives with 30 more boxes of *Amoxicillin 250mg*, but this shipment expires in **March 2027** (earlier than what you already had!).
   - If you just store `total = 50`, you lose track of which boxes expire first.
   - If you use **FIFO** (*First In, First Out* — sell oldest delivery first), you would sell the December 2027 stock first and let the March 2027 stock expire on the shelf!
2. **Pharmacies must follow FEFO (*First Expired, First Out*):**
   Whichever batch expires **soonest** must be placed in front and dispensed **first**, regardless of when it arrived.
3. **Return windows & safety locks:**
   Suppliers often accept near-expiry returns only 1–3 months before expiry. Once a batch is expired or damaged, staff must **quarantine** it (lock it so it cannot be dispensed to a patient by accident) or mark it **returned to distributor**.
4. **Regulatory inspections:**
   Health inspectors want an immutable history of what came in, what was dispensed, what expired stock was blocked, and what was quarantined or returned.

**This project replaces paper notebooks and fragile Excel spreadsheets with a MERN (MongoDB, Express, React, Node.js) web application** where every delivery is stored as its own **Batch** record with an expiry date, status, role permissions, automated FEFO sorting, bulk Excel import, and an append-only audit log file.

---

## 2. Core Domain Concepts in 2 Minutes

| Term | Plain-English Meaning in This App |
|------|-----------------------------------|
| **Batch (Lot)** | One specific shipment/manufacturing run of an item (e.g., `Amoxicillin 250mg`, batch `#AMX-2025-010`, qty `60`, expires `2027-02-01`). Stored as one `BatchItem` document in MongoDB. |
| **FEFO (First Expired, First Out)** | Always sort and pick active batches by `expiryDate` ascending (earliest expiry date first). |
| **Out-of-Order Warning** | When you receive a new batch of `Item X`, the server checks if an *already active* batch of `Item X` on the shelf expires *earlier* than the new one, and warns staff to dispense the earlier-expiring stock first. |
| **Expiry Bucket** | A color-coded urgency label calculated from how many days remain until `expiryDate`:<br>• **Expired** (`<= 0` days)<br>• **Critical** (`1–30` days)<br>• **Monitor** (`31–180` days — prioritize or return to distributor)<br>• **Safe** (`> 180` days) |
| **Batch Status** | Lifecycle state of a batch:<br>• `active` — usable and available to dispense<br>• `quarantined` — locked; cannot be dispensed<br>• `returned_to_distributor` — sent back to supplier<br>• `disposed` — automatically set when `quantity` reaches `0` after dispensing |
| **User Roles (RBAC)** | • **clerk**: logs incoming stock (manual or Excel) and views inventory<br>• **pharmacist**: everything a clerk does + dispenses stock, quarantines batches, logs distributor returns, views/exports audit logs<br>• **admin**: manages users (via backend API), deletes mistaken batch records, views/exports audit logs |

---

## 3. High-Level Architecture & Tech Stack

The project is split cleanly into two independent folders: **`backend/`** (REST API server) and **`frontend/`** (Single Page Application in React).

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                       USER'S BROWSER (React SPA)                        │
│  Runs on http://localhost:5173 (Vite dev server)                        │
│  Pages: Login, Register, Dashboard, Stock/Import, Dispense, Audit       │
│  Stores JWT + user profile in localStorage                              │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   │ HTTP fetch('/api/...')
                                   │ (Vite dev proxy forwards /api → :5001)
                                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                      BACKEND API (Node.js + Express)                    │
│  Runs on PORT from backend/.env (defaults to 5000 if unset)             │
│  Auth: bcryptjs password hashing + JWT (Bearer token)                   │
│  Excel parsing: multer (memory buffer) + xlsx (SheetJS)                 │
└──────────────┬────────────────────────────────────────┬─────────────────┘
               │ Mongoose ODM                           │ Node.js fs / stream / zlib
               ▼                                        ▼
┌──────────────────────────────┐         ┌────────────────────────────────┐
│   DATABASE (MongoDB)         │         │  AUDIT FILE (File System)      │
│   Database name: "pharmacy"  │         │  backend/logs/batch_audit.log  │
│   Collections:               │         │  • 1 JSON line per event       │
│   • users                    │         │  • Stream-counted for summary  │
│   • batchitems               │         │  • Gzip-streamed for .gz export│
└──────────────────────────────┘         └────────────────────────────────┘
```

### Tech Stack Summary

- **Backend (`backend/package.json`):** Node.js (`>=20`, ES Modules `"type": "module"`), Express `4.x`, Mongoose `8.x` (MongoDB ODM), `bcryptjs` (password hashing), `jsonwebtoken` (JWT auth), `cors`, `dotenv`, `multer` (multipart file uploads), `xlsx` (Excel `.xlsx`/`.xls` parsing), plus built-in Node modules `fs`, `path`, `stream`, `zlib`, `util`.
- **Frontend (`frontend/package.json`):** React `18`, React Router DOM `6`, Vite `5`, Tailwind CSS `3` + PostCSS/Autoprefixer, `lucide-react` (icons), `date-fns` (date formatting).

---

## 4. How the Whole App Connects (Big-Picture Map)

```mermaid
flowchart LR
  subgraph FE["Frontend (frontend/src)"]
    Main["main.jsx"] --> App["App.jsx"]
    App --> AuthCtx["context/AuthContext.jsx"]
    App --> Guard["components/PrivateRoute.jsx"]
    App --> Layout["components/Layout.jsx"]
    Layout --> Sidebar["components/Sidebar.jsx"]
    App --> Pages["Pages: Login, Register, Dashboard, ImportBatches, Dispense, Audit"]
    AuthCtx --> ApiClient["api/index.js"]
    Pages --> ApiClient
  end

  subgraph BE["Backend (backend/)"]
    Server["server.js"] --> DbCfg["src/config/db.js"]
    Server --> ExpressApp["src/app.js"]
    ExpressApp --> AuthMW["src/middleware/auth.js"]
    ExpressApp --> ErrMW["src/middleware/errorHandler.js"]
    ExpressApp --> Routes["src/routes/*"]
    Routes --> Controllers["src/controllers/*"]
    Controllers --> Models["src/models/User.js & BatchItem.js"]
    Controllers --> Logger["src/utils/auditLogger.js"]
  end

  subgraph Data["Persistence"]
    Mongo["MongoDB (db: pharmacy)"]
    LogFile["backend/logs/batch_audit.log"]
  end

  ApiClient -->|"HTTP JSON / FormData (/api/*)"| ExpressApp
  DbCfg --> Mongo
  Models --> Mongo
  Logger -->|"fs.appendFileSync"| LogFile
  Controllers -->|"fs.createReadStream + zlib.createGzip"| LogFile
```

---

## 5. Every File Explained: What Each File Does

### 5.1 Root & Project Configuration Files

| File | Purpose |
|------|---------|
| `README.md` | Main project documentation: problem statement, user roles, feature list, folder tree, API map, and local setup instructions. |
| `architecture.md` | Earlier architecture & course-syllabus mapping document. *(Note: written before the Excel import feature and Sidebar/Layout UI refactor were added.)* |
| `features.md` | Earlier feature breakdown document. *(Also predates the Excel import feature.)* |
| `.gitignore` | Tells Git not to track `node_modules/`, `.env` secret files, `frontend/dist/`, logs, `backend/referances/`, and AI tool runtime folders. |
| `AGENTS.md`, `CLAUDE.md`, `.mcp.json` | Configuration & instructions for AI coding tools (Claude Flow / Ruflo / Codex). **Not executed by the pharmacy web app at runtime.** |

---

### 5.2 Backend Files (`backend/`)

#### Configuration, Entry & Seeding

| File | What It Does | Linked To |
|------|-------------|-----------|
| `backend/package.json` | Defines ES module mode (`"type": "module"`), npm scripts (`start`: `node server.js`, `dev`: `node --env-file=.env --watch server.js`), and dependencies (`express`, `mongoose`, `bcryptjs`, `jsonwebtoken`, `cors`, `dotenv`, `multer`, `xlsx`, `ruflo`). | `backend/server.js` |
| `backend/.env.example` | Template listing required environment variables: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `BCRYPT_SALT_ROUNDS`, `NODE_ENV`. | `backend/.env`, `server.js`, `db.js`, `authController.js`, `seed.js` |
| `backend/.env` | Local (gitignored) environment file holding actual database URI, port, and JWT secret. | Loaded by `node --env-file=.env` and `dotenv` |
| `backend/server.js` | **Startup file.** Loads `./.env`, awaits `connectDB()`, starts listening on `process.env.PORT \|\| 5000`, and handles `SIGINT`/`SIGTERM` for clean shutdown. | `src/config/db.js`, `src/app.js` |
| `backend/seed.js` | **Standalone demo setup script** (`node seed.js`). Connects directly to MongoDB (`pharmacy`), **wipes** `User` and `BatchItem` collections, and creates 3 test users (`admin@pharmacy.local` / `Admin123!`, `pharmacist@pharmacy.local` / `Pharm123!`, `clerk@pharmacy.local` / `Clerk123!`) plus 5 sample batches (`Paracetamol 500mg`, `Amoxicillin 250mg`, `COVID Test Kit`, `Sterile Gauze`, `Insulin Pen`). | `src/models/User.js`, `src/models/BatchItem.js` |
| `backend/src/config/db.js` | Exports `connectDB()`. Validates `MONGODB_URI` exists and connects Mongoose to the `pharmacy` database. | Called by `backend/server.js` |
| `backend/src/app.js` | **Central Express router/middleware setup.** Enables `cors()` and `express.json()`, defines `GET /api/health`, mounts the 5 route files under `/api/...`, adds a JSON `404` catch-all, and finishes with `errorHandler`. | Imported by `server.js`; mounts all 5 files in `src/routes/` and `src/middleware/errorHandler.js` |

#### Database Models (`backend/src/models/`)

| File | What It Does | Linked To |
|------|-------------|-----------|
| `backend/src/models/User.js` | Defines the **User** MongoDB schema: `name`, `email` (unique, lowercase), `password` (minimum 6 chars, `select: false` so queries never leak password hashes by default), `role` (`'clerk' \| 'pharmacist' \| 'admin'`, defaults to `'clerk'`), and automatic `createdAt`/`updatedAt` timestamps. | `authController.js`, `userController.js`, `batchController.js`, `seed.js` |
| `backend/src/models/BatchItem.js` | Defines the **BatchItem** MongoDB schema: `itemName`, `category` (`'medicine' \| 'lab_kit' \| 'consumable'`), `batchNumber`, `supplier`, `shelfLocation`, `quantity` (`>= 0`), `expiryDate`, `status` (`'active' \| 'quarantined' \| 'returned_to_distributor' \| 'disposed'`, default `'active'`), `addedBy` (ObjectId referencing `User`), and timestamps. Adds compound indexes `{ itemName: 1, expiryDate: 1 }` and `{ status: 1, expiryDate: 1 }` to speed up FEFO sorting and expiry-window queries. | `batchController.js`, `importController.js`, `seed.js` |

#### Middleware (`backend/src/middleware/`)

| File | What It Does | Linked To |
|------|-------------|-----------|
| `backend/src/middleware/auth.js` | Exports two middlewares:<br>1. `authenticateToken`: extracts `Bearer <token>` from the `Authorization` header, verifies it with `JWT_SECRET`, attaches decoded `{ userId, role }` to `req.user`. Returns `401` if missing or `403` if invalid/expired.<br>2. `authorizeRoles(...roles)`: checks whether `req.user.role` is in the allowed list; otherwise returns `403 Forbidden`. | Used by `batchRoutes.js`, `auditRoutes.js`, `userRoutes.js`, `importRoutes.js` |
| `backend/src/middleware/errorHandler.js` | Express 4-argument error middleware `(err, _req, res, _next)`. Formats thrown or forwarded (`next(err)`) errors as JSON `{ message, stack? }` (stack included only when `NODE_ENV === 'development'`). | Registered last in `backend/src/app.js` |

#### Routes (`backend/src/routes/`)

| File | Mounted At (in `app.js`) | Endpoints & Role Guards | Calls Controller |
|------|--------------------------|-------------------------|------------------|
| `authRoutes.js` | `/api/auth` | `POST /register` (public)<br>`POST /login` (public) | `authController.js` |
| `batchRoutes.js` | `/api/batches` | `GET /` (clerk, pharmacist, admin)<br>`POST /` (clerk, pharmacist, admin)<br>`PUT /:id/dispense` (**pharmacist only**)<br>`PUT /:id/quarantine` (**pharmacist only**)<br>`PUT /:id/return` (**pharmacist only**)<br>`DELETE /:id` (**admin only**) | `batchController.js` |
| `auditRoutes.js` | `/api/batches/audit` | `GET /summary` (pharmacist, admin)<br>`GET /export` (pharmacist, admin) | `auditController.js` |
| `userRoutes.js` | `/api/users` | All routes require `admin`:<br>`GET /`, `GET /:id`, `PUT /:id`, `DELETE /:id` | `userController.js` |
| `importRoutes.js` | `/api/import` | Uses `multer` (`memoryStorage()`, 10 MB limit):<br>`POST /preview` (`upload.single('file')`, all 3 roles)<br>`POST /confirm` (all 3 roles) | `importController.js` |

#### Controllers (`backend/src/controllers/`)

| File | What It Does | Linked To |
|------|-------------|-----------|
| `authController.js` | **User signup & sign-in.**<br>• `register`: checks duplicate email (`409`), hashes password with `bcryptjs`, creates `User`, signs JWT `{ userId, role }`, returns `201` with `{ user, token }`.<br>• `login`: queries `User` with `.select('+password')`, checks hash with `bcrypt.compare`, signs JWT, returns `{ user, token }`. | `authRoutes.js`, `User.js` |
| `batchController.js` | **Core inventory & FEFO business logic.**<br>• `getBatches`: supports `search` (case-insensitive `$regex` on `itemName` or `batchNumber`), `category`, `status`, `maxDays` (batches expiring between now and `now + maxDays`), `sortBy` (default `expiryDate`), `order` (`asc`/`desc`), `page`, `limit`. Populates `addedBy` (`name`, `email`, `role`).<br>• `createBatch`: creates batch with `status: 'active'` and checks if an existing active batch of the same `itemName` expires earlier — if yes, returns `outOfOrderWarning: true` and a warning message. Logs `RECEIVE_BATCH`.<br>• `dispenseBatch`: accepts **either** a MongoDB `_id` or a `batchNumber` string. Blocks with `400` if `status !== 'active'`, if `expiryDate <= now` (also logs `BLOCKED_EXPIRED`), or if requested quantity exceeds available stock. Subtracts quantity, sets `status = 'disposed'` if quantity hits `0`, and logs `DISPENSE_BATCH`.<br>• `quarantineBatch` / `returnBatch`: look up batch by `_id`, update `status` to `'quarantined'` or `'returned_to_distributor'`, and log `QUARANTINE_BATCH` or `RETURN_INITIATED`.<br>• `deleteBatch`: deletes batch by `_id` and logs `DELETE_BATCH`. | `batchRoutes.js`, `BatchItem.js`, `User.js` (imported), `auditLogger.js` |
| `auditController.js` | **Memory-safe audit reading & gzip export.**<br>• `getAuditSummary`: checks if `logs/batch_audit.log` exists, gets file size via `fs.statSync`, then streams the file in chunks with `fs.createReadStream` (never loads the entire log into RAM at once). Parses line-by-line JSON and counts `totalEvents` plus specific counts for `QUARANTINE_BATCH`, `BLOCKED_EXPIRED`, and `RETURN_INITIATED`.<br>• `exportAudit`: sets `Content-Type: application/gzip` and attachment filename `batch_audit.log.gz`, then pipes `createReadStream(LOG_FILE)` → `zlib.createGzip()` → HTTP response (`res`) via `stream.pipeline`. | `auditRoutes.js`, `backend/logs/batch_audit.log` |
| `importController.js` | **Two-step Excel bulk import.**<br>• `previewImport`: validates `.xlsx`/`.xls` extension, parses uploaded buffer using `XLSX.read`, scans the first 10 rows (`detectHeaderRow`) to find column headers matching `HEADER_MAP` (supports aliases like `Product` / `Item Name`, `Batch` / `Batch Number`, `Expiry` / `Expiry (MM/YY)`, `No of Packs` / `Quantity`), validates required fields, `MM/YY` date format (`parseExpiryMMYY`), and numeric quantity. Returns `validRows` and `invalidRows` **without writing to MongoDB**.<br>• `confirmImport`: loops over confirmed `rows`, parses expiry date, inserts each `BatchItem` into MongoDB, logs `IMPORT_BATCH` for each, and returns counts + created documents. | `importRoutes.js`, `BatchItem.js`, `auditLogger.js` |
| `userController.js` | **Admin user management CRUD.**<br>• `getUsers`, `getUserById`, `updateUser` (can change `name`, `email`, `role`), `deleteUser`. Always excludes password (`-password`). | `userRoutes.js`, `User.js` |

#### Utilities, Logs & Reference Data

| File | What It Does | Linked To |
|------|-------------|-----------|
| `backend/src/utils/auditLogger.js` | Ensures `<cwd>/logs/` exists and exports `auditLogger(record)`. Prepends `timestamp: new Date().toISOString()` and appends one JSON line (`\n`) to `logs/batch_audit.log` via `fs.appendFileSync`. | Called by `batchController.js` and `importController.js`; file is read by `auditController.js` |
| `backend/logs/batch_audit.log` | Append-only JSON Lines (`.jsonl`) file created at runtime containing every batch receipt, import, dispense, blocked-expired attempt, quarantine, return, and delete event. | Written by `auditLogger.js`, read by `auditController.js` |
| `backend/referances/Current_Stock_Products_with_Value-V_K_ENTERPRISES-2026-12-02_to_2026-12-09.xlsx` | Real-world style sample Excel stock report (from V K Enterprises) used as a test/reference spreadsheet for the Excel import feature. | Tested with `importController.js` |

---

### 5.3 Frontend Files (`frontend/`)

#### Build, Styling & Entry Files

| File | What It Does | Linked To |
|------|-------------|-----------|
| `frontend/package.json` | Defines Vite dev/build/preview scripts and frontend packages (`react`, `react-dom`, `react-router-dom`, `date-fns`, `lucide-react`, `tailwindcss`). | Used by Vite & npm |
| `frontend/index.html` | Single HTML page hosting `<div id="root"></div>` and loading `/src/main.jsx`. | `src/main.jsx` |
| `frontend/vite.config.js` | Configures Vite on port `5173` and **proxies `/api` calls to `http://localhost:5001`** during local development. | `src/api/index.js`, backend server |
| `frontend/.env` | Sets `VITE_API_URL=` (empty string in dev so requests go to `/api/...` via Vite's proxy without CORS headaches). | `src/api/index.js`, `src/pages/Audit.jsx` |
| `frontend/tailwind.config.js` & `frontend/postcss.config.js` | Configures Tailwind CSS content paths, custom theme colors (`navy`, `blue`, `surface`, `text`, `border`), and PostCSS plugins. | `src/styles/index.css` |
| `frontend/src/styles/index.css` | Loads `@tailwind base/components/utilities` plus explicit utility classes (colors, focus rings, `.label-overflow`, `.sr-only`, file input button styling). | Imported by `src/main.jsx` |
| `frontend/src/styles/tokens.css` | Defines CSS custom properties (design tokens for colors, light/dark surface variables, sidebar widths `260px` / `64px`, z-index layers). | Imported by `src/components/Sidebar.jsx` |
| `frontend/src/main.jsx` | Entry point: mounts `<App />` into `#root` inside `<React.StrictMode>`. | `index.html`, `src/App.jsx`, `src/styles/index.css` |

#### Routing, API & Auth Plumbing

| File | What It Does | Linked To |
|------|-------------|-----------|
| `frontend/src/App.jsx` | **Top-level React Router setup.** Wraps everything in `<AuthProvider>` and `<BrowserRouter>`.<br>• Public routes: `/login`, `/register`<br>• Authenticated routes (wrapped in `<PrivateRoute>` + `<Layout>`):<br>  - `/dashboard` (all roles)<br>  - `/import` (`clerk`, `pharmacist`, `admin`)<br>  - `/receive` (redirects to `/import`)<br>  - `/dispense` (`pharmacist`, `admin`)<br>  - `/audit` (`pharmacist`, `admin`)<br>  - `/` (redirects to `/dashboard`) | Imports `AuthContext`, `PrivateRoute`, `Layout`, `Login`, `Register`, `Dashboard`, `ImportBatches`, `Dispense`, `Audit` |
| `frontend/src/api/index.js` | Exports `API_BASE` and `apiRequest(endpoint, options)`. Reads JWT `token` from `localStorage`, sets `Content-Type: application/json` and `Authorization: Bearer <token>`, calls `fetch()`, parses JSON, and throws an `Error` with `.status` and `.data` if `!res.ok`. | Used by `AuthContext.jsx`, `Dashboard.jsx`, `ImportBatches.jsx`, `ReceiveBatch.jsx`, `Dispense.jsx`, `Audit.jsx` |
| `frontend/src/context/AuthContext.jsx` | Global auth state (`useReducer` + React Context). Initializes `token` and `user` from `localStorage`. Exposes `login(email, password)`, `register(userData)`, `logout()`, and `useAuth()` hook. | Uses `api/index.js`; consumed by `PrivateRoute`, `Sidebar`, `Login`, `Register`, `Dashboard`, `ImportBatches`, `ReceiveBatch`, `Dispense`, `Audit` |
| `frontend/src/components/PrivateRoute.jsx` | Route guard component. If no `token` or `user`, redirects to `/login`. If `allowedRoles` is passed and `user.role` isn't included, redirects to `/dashboard`. Otherwise renders `<Outlet />`. | Used in `App.jsx`; reads `AuthContext` |
| `frontend/src/components/Layout.jsx` | App shell for logged-in pages. Tracks sidebar `collapsed` state (`false` = 260px, `true` = 64px), renders `<Sidebar />`, and shifts `<main>` padding accordingly around `<Outlet />`. | Used in `App.jsx`; renders `Sidebar.jsx` |
| `frontend/src/components/Sidebar.jsx` | Collapsible/hover-expandable left navigation drawer. Filters menu links (`Dashboard`, `Import Batch`, `Dispense (FEFO)`, `Audit`) based on `user.role`, supports Escape key to collapse and mobile backdrop overlay, and provides a `Sign out` button. | Rendered by `Layout.jsx`; reads `AuthContext`, imports `tokens.css` |

#### Pages (`frontend/src/pages/`)

| File | Route | What It Does | Calls Backend |
|------|-------|-------------|---------------|
| `Login.jsx` | `/login` | Sign-in form (`email`, `password`). Calls `useAuth().login()`, navigates to `/dashboard`, or shows error banner. | `POST /api/auth/login` (via `AuthContext`) |
| `Register.jsx` | `/register` | Account creation form (`name`, `email`, `password`, `role` dropdown for clerk/pharmacist/admin). Calls `useAuth().register()` and redirects to `/dashboard`. | `POST /api/auth/register` (via `AuthContext`) |
| `Dashboard.jsx` | `/dashboard` | Main overview screen:<br>• 4 summary cards (`Total Batches`, `Active`, `Quarantined`, `Critical / Expired`)<br>• Filter bar: search box, category filter, status filter<br>• FEFO-sorted table showing Item, Batch #, Category, Expiry date, color-coded **Bucket** badge (`Expired`/`Critical`/`Monitor`/`Safe`), Qty, and Status badge<br>• Pagination controls (`Prev` / `Next`)<br>• Links to `/receive` (which redirects to `/import`) and `/dispense` (for pharmacist/admin). | `GET /api/batches?...` |
| `ImportBatches.jsx` | `/import` | Combines two workflows on one page:<br>1. **Import Excel** (top): file picker for `.xlsx`/`.xls`, immediately sends `FormData` via raw `fetch()` to `/api/import/preview`, then lets user click `Confirm Import` (`apiRequest('/api/import/confirm')`) and redirects to `/dashboard`.<br>2. **Receive Batch** (bottom): manual form (`itemName`, `batchNumber`, `category`, `supplier`, `shelfLocation`, `quantity`, `expiryDate`). Shows success and out-of-order FEFO warning banner if applicable. | `POST /api/import/preview`<br>`POST /api/import/confirm`<br>`POST /api/batches` |
| `ReceiveBatch.jsx` | *(not mounted)* | **Legacy standalone Receive Batch page.** Replaced when `ImportBatches.jsx` merged Receive Batch and Excel Import, and `App.jsx` added `<Route path="/receive" element={<Navigate to="/import" replace />} />`. | `POST /api/batches` |
| `Dispense.jsx` | `/dispense` | **Pharmacist action workspace.**<br>• Top form: enter a `Batch number` + `Quantity` → submits `PUT /api/batches/:id/dispense`.<br>• Table: fetches active batches sorted by `expiryDate` ascending (FEFO order). Expired rows are highlighted red with `"EXPIRED ..."` and `"Blocked"` (hiding the Quarantine button); non-expired rows have `Quarantine` (`PUT .../quarantine`) and `Return` (`PUT .../return`) buttons. | `GET /api/batches?status=active&limit=100&sortBy=expiryDate&order=asc`<br>`PUT /api/batches/:id/dispense`<br>`PUT /api/batches/:id/quarantine`<br>`PUT /api/batches/:id/return` |
| `Audit.jsx` | `/audit` | **Compliance & Audit screen** (pharmacist/admin). Fetches streamed summary stats (`Total Events`, `Log Size`, `Quarantine events`, `Blocked expired`, `Returns initiated`) and provides a `Download .gz` button that fetches the gzipped binary stream as a `Blob` and triggers browser download of `batch_audit.log.gz`. | `GET /api/batches/audit/summary`<br>`GET /api/batches/audit/export` |

---

## 6. How Files Are Interlinked (Dependency & Connection Maps)

### 6.1 Backend File Dependency Graph

```text
backend/server.js
 ├── src/config/db.js ──────────────────► MongoDB ("pharmacy" database)
 └── src/app.js
      ├── src/middleware/errorHandler.js
      ├── src/routes/authRoutes.js ──────► src/controllers/authController.js ──► src/models/User.js
      ├── src/routes/batchRoutes.js
      │    ├── src/middleware/auth.js
      │    └── src/controllers/batchController.js
      │         ├── src/models/BatchItem.js
      │         ├── src/models/User.js
      │         └── src/utils/auditLogger.js ──► backend/logs/batch_audit.log
      ├── src/routes/auditRoutes.js
      │    ├── src/middleware/auth.js
      │    └── src/controllers/auditController.js ──(streams/gzips)──► backend/logs/batch_audit.log
      ├── src/routes/userRoutes.js
      │    ├── src/middleware/auth.js
      │    └── src/controllers/userController.js ──► src/models/User.js
      └── src/routes/importRoutes.js (multer)
           ├── src/middleware/auth.js
           └── src/controllers/importController.js (xlsx)
                ├── src/models/BatchItem.js
                └── src/utils/auditLogger.js ──► backend/logs/batch_audit.log

backend/seed.js (standalone CLI script)
 ├── src/models/User.js
 └── src/models/BatchItem.js
```

### 6.2 Frontend File Dependency Graph

```text
frontend/index.html
 └── src/main.jsx
      ├── src/styles/index.css
      └── src/App.jsx
           ├── src/context/AuthContext.jsx ──► src/api/index.js
           ├── src/components/PrivateRoute.jsx ──► AuthContext
           ├── src/components/Layout.jsx
           │    └── src/components/Sidebar.jsx ──► AuthContext + src/styles/tokens.css
           └── Pages:
                ├── src/pages/Login.jsx ──────────► AuthContext
                ├── src/pages/Register.jsx ───────► AuthContext
                ├── src/pages/Dashboard.jsx ──────► AuthContext + src/api/index.js
                ├── src/pages/ImportBatches.jsx ──► AuthContext + src/api/index.js + raw fetch (/api/import/preview)
                ├── src/pages/Dispense.jsx ───────► AuthContext + src/api/index.js
                └── src/pages/Audit.jsx ──────────► AuthContext + src/api/index.js + raw fetch (/api/batches/audit/export)

(Orphaned / unmounted: src/pages/ReceiveBatch.jsx — replaced by ImportBatches.jsx + /receive redirect)
```

### 6.3 Frontend ↔ Backend API Link Table

| Action in UI | Frontend File | HTTP Call | Backend Route File | Backend Controller | Models / Files Touched |
|--------------|---------------|-----------|--------------------|--------------------|------------------------|
| Sign up | `Register.jsx` → `AuthContext.jsx` | `POST /api/auth/register` | `authRoutes.js` | `authController.register` | `User.js` |
| Sign in | `Login.jsx` → `AuthContext.jsx` | `POST /api/auth/login` | `authRoutes.js` | `authController.login` | `User.js` |
| View/filter stock | `Dashboard.jsx` | `GET /api/batches?...` | `batchRoutes.js` | `batchController.getBatches` | `BatchItem.js`, `User.js` (populate) |
| Manual receive batch | `ImportBatches.jsx` | `POST /api/batches` | `batchRoutes.js` | `batchController.createBatch` | `BatchItem.js`, `auditLogger.js` → `.log` |
| Preview Excel upload | `ImportBatches.jsx` | `POST /api/import/preview` | `importRoutes.js` | `importController.previewImport` | Parses in memory only (no DB write) |
| Confirm Excel import | `ImportBatches.jsx` | `POST /api/import/confirm` | `importRoutes.js` | `importController.confirmImport` | `BatchItem.js`, `auditLogger.js` → `.log` |
| Load active batches | `Dispense.jsx` | `GET /api/batches?status=active...` | `batchRoutes.js` | `batchController.getBatches` | `BatchItem.js` |
| Dispense stock | `Dispense.jsx` | `PUT /api/batches/:id/dispense` | `batchRoutes.js` | `batchController.dispenseBatch` | `BatchItem.js`, `auditLogger.js` → `.log` |
| Quarantine batch | `Dispense.jsx` | `PUT /api/batches/:id/quarantine` | `batchRoutes.js` | `batchController.quarantineBatch` | `BatchItem.js`, `auditLogger.js` → `.log` |
| Return to distributor | `Dispense.jsx` | `PUT /api/batches/:id/return` | `batchRoutes.js` | `batchController.returnBatch` | `BatchItem.js`, `auditLogger.js` → `.log` |
| Load audit stats | `Audit.jsx` | `GET /api/batches/audit/summary` | `auditRoutes.js` | `auditController.getAuditSummary` | Streams `batch_audit.log` |
| Download `.gz` audit | `Audit.jsx` | `GET /api/batches/audit/export` | `auditRoutes.js` | `auditController.exportAudit` | Streams + gzips `batch_audit.log` |
| *(Backend API only)* | *(No frontend page)* | `DELETE /api/batches/:id` | `batchRoutes.js` | `batchController.deleteBatch` | `BatchItem.js`, `auditLogger.js` → `.log` |
| *(Backend API only)* | *(No frontend page)* | `GET/PUT/DELETE /api/users` | `userRoutes.js` | `userController.*` | `User.js` |

---

## 7. End-to-End Walkthroughs: Follow a Request Through the Code

### Flow A: Logging In & Keeping the Session

1. User opens `/login` → `App.jsx` renders `Login.jsx`.
2. Submitting the form calls `login(email, password)` in `AuthContext.jsx`.
3. `AuthContext` calls `apiRequest('/api/auth/login', ...)` in `frontend/src/api/index.js`.
4. Vite dev proxy (`vite.config.js`) forwards `/api/auth/login` to the backend.
5. `app.js` routes `/api/auth` to `authRoutes.js`, which calls `authController.login`.
6. `authController.login` queries `User.findOne({ email }).select('+password')`, compares the bcrypt hash, signs a JWT containing `{ userId, role }`, and returns `{ user, token }`.
7. `AuthContext` saves `token` and `user` into `localStorage` and updates React state.
8. On every future API call, `api/index.js` reads `localStorage.getItem('token')` and adds `Authorization: Bearer <token>`.
9. On protected routes, `PrivateRoute.jsx` checks `token`, `user`, and `allowedRoles` before letting `Layout.jsx` + `Sidebar.jsx` render the page.

### Flow B: Receiving a Batch Manually (and the Out-of-Order Shelf Warning)

1. A `clerk`, `pharmacist`, or `admin` opens `/import` (`ImportBatches.jsx`) and fills out the **Receive Batch** form at the bottom.
2. Submitting calls `POST /api/batches`.
3. `batchRoutes.js` runs `authenticateToken` → `authorizeRoles('clerk', 'pharmacist', 'admin')` → `batchController.createBatch`.
4. `createBatch` runs a MongoDB query (`BatchItem.findOne({ itemName, status: 'active', expiryDate: { $lt: new Date(expiryDate) } })`) to check if an **active batch of the same item with an earlier expiry date** is already on the shelf.
5. It creates the new `BatchItem` (setting `addedBy: req.user.userId`) and calls `auditLogger` (`action: 'RECEIVE_BATCH'`), which appends one JSON line to `backend/logs/batch_audit.log`.
6. If `existingEarlier` was found, the response includes `outOfOrderWarning: true` and a warning string, which `ImportBatches.jsx` displays as an amber alert banner (`⚠️ Warning: ...`).

### Flow C: Bulk Importing Stock from an Excel File

1. On `/import` (`ImportBatches.jsx`), choosing an `.xlsx` or `.xls` file immediately triggers `uploadFile(f)`.
2. Because it sends a file upload (`FormData`), `ImportBatches.jsx` uses `fetch` directly (instead of `apiRequest`, which forces `Content-Type: application/json`) to call `POST /api/import/preview` with the Bearer token.
3. `importRoutes.js` passes the request through `authenticateToken`, `authorizeRoles`, and `multer` (`upload.single('file')` storing up to 10 MB in RAM as `req.file.buffer`).
4. `importController.previewImport` uses `xlsx` (`SheetJS`) to read the first sheet, auto-detects which of the first 10 rows is the header row (`detectHeaderRow`), maps flexible column headers (`Product`, `Batch`, `Expiry (MM/YY)`, `No of Packs`, etc.) via `HEADER_MAP`, validates `MM/YY` dates and numbers, and returns `{ validRows, invalidRows, ... }` **without writing to the database**.
5. Clicking **Confirm Import** sends `{ rows: preview.validRows }` to `POST /api/import/confirm`.
6. `importController.confirmImport` creates a `BatchItem` for each row, writes an `IMPORT_BATCH` entry to `batch_audit.log`, and returns the result; the UI redirects to `/dashboard`.

### Flow D: Viewing the Dashboard & Expiry Buckets

1. `Dashboard.jsx` calls `GET /api/batches?search=...&category=...&status=...&page=1&limit=100`.
2. `batchController.getBatches` builds a dynamic MongoDB filter (`$regex` across `itemName` and `batchNumber`, exact `category`/`status`, optional `maxDays` window), populates `addedBy` with user info, sorts by `expiryDate` ascending (FEFO order), and returns `{ items, total, page, pages }`.
3. `Dashboard.jsx` computes each row's expiry bucket (`Expired`, `Critical`, `Monitor`, `Safe`) in the browser using `expiryDate` vs `now`, updates the 4 summary cards, and displays the FEFO table.

### Flow E: Dispensing Stock (FEFO) + Safety Blocks

```mermaid
sequenceDiagram
  participant P as Pharmacist (Dispense.jsx)
  participant MW as auth.js (JWT + Role)
  participant Ctrl as batchController.dispenseBatch
  participant DB as MongoDB (BatchItem)
  participant Log as auditLogger.js

  P->>MW: PUT /api/batches/:id/dispense { quantity }
  MW->>MW: Verify JWT & check role === 'pharmacist'
  MW->>Ctrl: Forward request
  Ctrl->>DB: Find by _id OR batchNumber
  alt Batch is quarantined / disposed / returned
    Ctrl-->>P: 400 Cannot dispense (status)
  else Batch expiryDate <= now
    Ctrl->>Log: Append BLOCKED_EXPIRED
    Ctrl-->>P: 400 Cannot dispense: batch has expired
  else Requested qty > available qty
    Ctrl-->>P: 400 Exceeds available quantity
  else Valid active batch
    Ctrl->>DB: Subtract quantity (set status='disposed' if 0)
    Ctrl->>Log: Append DISPENSE_BATCH
    Ctrl-->>P: 200 Dispensed successfully
  end
```

- On `Dispense.jsx`, the pharmacist can also click **Quarantine** (`PUT /api/batches/:id/quarantine`, disabled when already expired) or **Return** (`PUT /api/batches/:id/return`), each updating `BatchItem.status` and appending `QUARANTINE_BATCH` or `RETURN_INITIATED` to `batch_audit.log`.

### Flow F: Audit Trail Summary & `.gz` Export (Streams + Gzip)

1. A `pharmacist` or `admin` opens `/audit` (`Audit.jsx`).
2. `Audit.jsx` requests `GET /api/batches/audit/summary`.
3. `auditController.getAuditSummary` uses Node.js `fs.statSync` for file size and `fs.createReadStream` to read `logs/batch_audit.log` chunk-by-chunk, splitting lines and counting `totalEvents`, `QUARANTINE_BATCH`, `BLOCKED_EXPIRED`, and `RETURN_INITIATED` **without loading the whole file into memory**.
4. Clicking **Download .gz** triggers `fetch` to `GET /api/batches/audit/export`.
5. `auditController.exportAudit` pipes `createReadStream(LOG_FILE)` through `zlib.createGzip()` directly into the HTTP response using `stream.pipeline`. The browser receives the binary blob and downloads `batch_audit.log.gz`.

---

## 8. Role-Based Access Control (Who Can Do What?)

| Capability | Clerk | Pharmacist | Admin | Enforced By |
|------------|:-----:|:----------:|:-----:|-------------|
| Register / Log in | ✅ | ✅ | ✅ | Public (`/api/auth/*`) |
| View Dashboard & Search Batches | ✅ | ✅ | ✅ | `batchRoutes` + `App.jsx` |
| Manual Receive Batch & Excel Import | ✅ | ✅ | ✅ | `batchRoutes`, `importRoutes`, `App.jsx` |
| Dispense / Quarantine / Return Batch | ❌ | ✅ | ⚠️ *UI allows `/dispense`, API rejects with `403`* | `batchRoutes.js` (`pharmacist` only) |
| View Audit Summary & Export `.gz` | ❌ | ✅ | ✅ | `auditRoutes.js` + `App.jsx` |
| Delete Batch (`DELETE /api/batches/:id`) | ❌ | ❌ | ✅ *(API only)* | `batchRoutes.js` |
| Manage Users (`/api/users/*`) | ❌ | ❌ | ✅ *(API only)* | `userRoutes.js` |

---

## 9. Database Schema & Audit Log Format

### `users` Collection (`backend/src/models/User.js`)
- `name`: String (required, trimmed)
- `email`: String (required, unique, lowercase, trimmed)
- `password`: String (required, min 6 chars, `select: false`, stored as bcrypt hash)
- `role`: `'clerk' | 'pharmacist' | 'admin'` (default `'clerk'`)
- `createdAt`, `updatedAt`: Date

### `batchitems` Collection (`backend/src/models/BatchItem.js`)
- `itemName`: String (required, trimmed, indexed)
- `category`: `'medicine' | 'lab_kit' | 'consumable'` (required, indexed)
- `batchNumber`: String (required, trimmed, indexed)
- `supplier`: String (trimmed)
- `shelfLocation`: String (trimmed)
- `quantity`: Number (required, min `0`)
- `expiryDate`: Date (required, indexed)
- `status`: `'active' | 'quarantined' | 'returned_to_distributor' | 'disposed'` (default `'active'`, indexed)
- `addedBy`: ObjectId → references `User` (required)
- `createdAt`, `updatedAt`: Date
- **Compound Indexes:** `{ itemName: 1, expiryDate: 1 }` and `{ status: 1, expiryDate: 1 }`

### `backend/logs/batch_audit.log` (JSON Lines Format)
Each line is an independent JSON object appended by `auditLogger.js`:
```json
{"timestamp":"2026-12-07T09:17:54.782Z","action":"DISPENSE_BATCH","actor":"6b16792237f91a4a8d7c4d57","batchId":"6b16792237f91a4a8d7c4d5f","details":{"itemName":"Sterile Gauze","quantityDispensed":10,"remaining":190}}
```
Possible `action` values written by the codebase:
- `RECEIVE_BATCH` (`batchController.createBatch`)
- `IMPORT_BATCH` (`importController.confirmImport`)
- `DISPENSE_BATCH` (`batchController.dispenseBatch`)
- `BLOCKED_EXPIRED` (`batchController.dispenseBatch`)
- `QUARANTINE_BATCH` (`batchController.quarantineBatch`)
- `RETURN_INITIATED` (`batchController.returnBatch`)
- `DELETE_BATCH` (`batchController.deleteBatch`)

---

## 10. Important Code Quirks, Legacy Files & Differences From Docs

If you explore or debug the codebase, these exact details from reading the source files will save you hours of confusion:

1. **Port alignment (`5001` vs `5000`):**
   `frontend/vite.config.js` proxies `/api` to `http://localhost:5001`, whereas `backend/server.js` defaults to `5000` if `PORT` is missing in `backend/.env` (and `backend/.env.example` says `PORT=5000`). Make sure `backend/.env` `PORT` matches `vite.config.js` (`5001`).
2. **ES Module `dotenv` loading in `backend/server.js` vs `authController.js`:**
   `authController.js` checks `if (!JWT_SECRET) throw new Error(...)` at **import time** (module top level). Because ES module `import` statements run before top-level code in `server.js` (`dotenv.config(...)`), `npm run dev` works reliably because `package.json` runs `node --env-file=.env --watch server.js` (preloading `.env` before imports), whereas `npm start` (`node server.js`) requires `JWT_SECRET` to already exist in the shell environment.
3. **Environment variable name mismatch for bcrypt rounds:**
   `backend/.env.example` and `seed.js` use `BCRYPT_SALT_ROUNDS`, while `authController.js` reads `SALT_ROUNDS` (and safely falls back to `10`).
4. **Express route mounting order in `backend/src/app.js`:**
   `app.use('/api/batches', batchRoutes)` is registered *before* `app.use('/api/batches/audit', auditRoutes)`. This works only because `batchRoutes.js` has no `GET /:id` route, so `GET /api/batches/audit/summary` and `/export` pass through to `auditRoutes.js`.
5. **Admin access mismatch on `/dispense`:**
   `App.jsx` and `Sidebar.jsx` allow both `pharmacist` and `admin` to open `/dispense`, but `batchRoutes.js` restricts `PUT /:id/dispense`, `PUT /:id/quarantine`, and `PUT /:id/return` to `authorizeRoles('pharmacist')` only. An `admin` clicking those buttons will get a `403 Forbidden` response.
6. **Excel preview UI bug in `frontend/src/pages/ImportBatches.jsx`:**
   `importController.previewImport` returns `valid` and `invalid` as **numbers** (row counts) and `validRows` / `invalidRows` as arrays. However, `ImportBatches.jsx` checks `preview.valid.length` (line 166) and `preview.invalid.length` (line 193), which evaluate to `undefined` on a number—so the preview table and invalid-row list stay hidden even when `Confirm Import (N)` shows the count! (It also checks `preview.file` while the backend returns `sheet`.)
7. **Legacy / unused code:**
   - `frontend/src/pages/ReceiveBatch.jsx` is unused (unmounted in `App.jsx`; `/receive` redirects to `/import` where `ImportBatches.jsx` provides the form).
   - `backend/src/routes/userRoutes.js` and `userController.js` (plus `DELETE /api/batches/:id`) have full backend support, with no UI screen built for them yet.
   - `expiryBucket()` in `batchController.js` is defined locally but unused (the frontend computes buckets in `Dashboard.jsx`).
8. **Dashboard card counts are page-scoped (`limit = 100`):**
   In `Dashboard.jsx`, the 4 summary cards (`Total Batches`, `Active`, `Quarantined`, `Critical / Expired`) are computed from the currently fetched `batches` array (up to 100 rows per page), while the pagination footer shows `totalCount` from the server.
9. **Public role selection on `/register`:**
   Both `Register.jsx` and `authController.register` let a new user choose `clerk`, `pharmacist`, or `admin` directly at signup—intentional for classroom demos, though a real-world deployment would restrict admin/pharmacist creation to admins.
10. **Working directory assumption for audit logs:**
    Both `auditLogger.js` and `auditController.js` locate `logs/batch_audit.log` via `path.resolve(process.cwd(), 'logs', ...)`, so backend commands (`npm run dev` / `npm start`) must be launched from inside `backend/`.
