# FinançasApp — Local Personal Finance Manager

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

🌐 **English** · [Português (PT-PT)](README.pt.md)

A personal, **strictly local** web app for managing household finances and
economics: accounts and transactions, bank-statement import from any bank
without silent duplicates, people/debts/settlements, planning, budgets,
net worth, savings goals, investments, loans, reports and simulators.

**Data model:** GitHub holds only the base code. The database, statements
and backups are created and stay on the computer where the app runs —
cloning the app on another PC creates a fresh local database on that PC.
The app makes no external calls.

> Scope: this app is finances/economics only. Tasks, calendar and a
> personal agent are (or will be) separate applications, which may consume
> this app's API.

---

## Download and open

[![Download](https://img.shields.io/badge/⬇_Download-latest_release-green)](https://github.com/GTurtl3/financas-app/releases/latest)

- **Windows/Linux/macOS, no Docker/terminal:** download your system's
  portable bundle (`financas-app-v<version>-windows-x64-portable.zip`,
  `-linux-x64-portable.tar.gz` or `-macos-arm64-portable.tar.gz`), extract
  it and double-click the launcher — server and web app open together,
  data outside the program folder. Guide:
  [`docs/install-portable.md`](docs/install-portable.md).
- **Desktop app:** Tauri installer from the same release (paired client;
  the server above/Docker must be running).
- **Phone:** install the PWA over Tailscale HTTPS to your home computer —
  see [`docs/phone.md`](docs/phone.md). No official APK.

Honest limits: builds are **unsigned** (no signing certificate yet), so
Windows SmartScreen/Smart App Control and macOS Gatekeeper may warn or
block. Verify downloads
against `SHA256SUMS.txt` in the release. If no release is published yet or
your system blocks the portable bundle, use the one-click Docker installer
below — it is the guaranteed route.

### Which file should I choose?

| System | File | Notes |
|---|---|---|
| Windows x64 | `financas-app-v1.2.0-windows-x64-portable.zip` | Extract, double-click launcher; no Docker/terminal |
| Linux x64 | `financas-app-v1.2.0-linux-x64-portable.tar.gz` | Extract, run `Abrir-Financas.sh` |
| macOS arm64 | `financas-app-v1.2.0-macos-arm64-portable.tar.gz` | Extract, open `Abrir-Financas.command` |
| Home server | GHCR image `ghcr.io/gturtl3/financas-app:1.2.0` | Docker; data in the volume |
| Phone | PWA via Tailscale HTTPS | No official APK in this release |
| Source | Repository archive | Node 24; for development |

Upgrading from v1.1.4: replace only the program folder (data lives outside it) or pull the new image. On first start, migrations create a verified `.pre-v<N>.bak` beside the database before changing it. Verify the download against `SHA256SUMS.txt` first (commands in [`SECURITY.md`](SECURITY.md)).

## Install — choose one way

| You want | Easiest way | Where the data lives |
|---|---|---|
| **Just use it on this computer** | One-click installer below (Docker) | This computer |
| **Use it in the browser / phone** | Same installer, then PWA via Tailscale | This computer/server |
| **Desktop or mobile app** | Native shells (Tauri/Capacitor), paired to the server | This computer/server |
| **Develop / contribute** | Node 24 setup further down | Your clone |

### One-click install (for everyone)

No building, no Node: you only need Docker (the installer helps install it
if missing).

- **Windows:** download `Instalar-Financas.bat` + `install.ps1` and
  double-click the `.bat`.
- **Linux/macOS:** `./install.sh`

The installer creates a `FinancasApp` folder, downloads the published image
(`ghcr.io/gturtl3/financas-app`), starts the app and opens
**http://localhost:3001**. Running it again **updates** — your data lives
in the Docker volume `financas-data` and is never deleted by the installer.
Phone: step-by-step guide in [`docs/phone.md`](docs/phone.md).

> The GHCR image is public: install without a GitHub login.

### Desktop and mobile apps

The same interface also builds as a **desktop app (Tauri)** and a
**mobile app (Capacitor)**. They are paired clients: the database stays on
your PC/home server, so the server must be on. Signed installers and store
releases are **not available yet** — building them today needs Rust
(desktop) or Android Studio/Xcode (mobile). Guide:
[`docs/native-apps.md`](docs/native-apps.md). If you do not want a native
app, the browser/PWA route above needs no extra install.

## Features

### Accounts and transactions
- Generic accounts — any bank, card or physical cash — each with its own
  currency (ISO). Initial seed: only `Dinheiro`
  (cash) at €0, plus base categories — no bank accounts are pre-created;
  detected accounts are created only with your confirmation.
- Manual creation, editing, combined filters, sorting by
  date/description/amount, inline categorisation, internal transfers and
  linking of existing pairs (internal transfer or expense ↔ refund).
- Bulk actions: assign category/type/tags or unlink a profile on many
  transactions in a single SQLite transaction.
- Categories with type `BOTH` (expense and income, e.g. Travel) and
  cross-cutting tags (`#MBWAY`, `#Fixo`, `#Férias`, `#Reembolsável` by
  default), with profile/tag filters and dashboard rankings.
- **Real Cost** statistics (deducts shares owed by third parties, refunds
  and settlements) vs. **Cash Flow**, monthly/yearly/custom views and
  category drill-down.

### Universal statement import
- Formats: **CSV/TSV, XLS/XLSX, OFX/QFX, QIF and MT940** (uploads up to
  5 MB each; select up to 500 files and they are processed in an internal queue of 10-file/25 MB batches, with progress and retry for failures). Santander statement PDFs are parsed automatically with opening/closing balance validation; other PDFs are refused with a clear message.
- Automatic recognition with a confidence score and preview: encoding
  (UTF-8/UTF-16/windows-1252), separator, header row, date/description/
  amount/balance/debit/credit columns, date format (DMY/MDY/YMD), decimal
  separator and sign/inversion — all editable before confirming.
- Built-in profiles for **Santander** and **Revolut** (ignores Revolut
  `PENDING`; `Topup`/*Pockets* marked as `TRANSFER`) and **user-saved
  profiles**: map a new bank's columns once and reuse them.
- **Anti-duplicate quarantine** for every source: hash detection
  (`external_hash` with occurrence index) and similarity (±2 days and
  description), side-by-side view, duplicate protection inside the
  quarantine itself. Suspects never slip in silently.
- `balance_check`: reconciles the statement balance with the account
  balance after importing.
- Rule suggestions from repeated uncategorised transactions — only applied
  with confirmation.

### Automation and rules
- Non-destructive auto-categorisation rules that can assign category, type,
  profile (person/entity) and tags.
- One-click rules while categorising inline, plus a dictionary of common
  Portuguese entities (supermarkets, transport, restaurants,
  subscriptions, services, fees/commissions).
- **Auto-Organize Everything**: applies rules, categorises known entities,
  creates/links detected profiles and pairs internal transfers between
  accounts (±2 days).
- Fast per-entity categorisation to clear the uncategorised backlog.

### People, debts and settlements
- Typed profiles (`Pessoa`/person or `Entidade`/entity) with automatic
  detection and bulk creation from statements.
- Direct linking of transactions to profiles, with total spent/received
  and net balance per profile.
- Splitting expenses across one or several people, standalone debts,
  settlements in cash or linked to bank transfers, automatic suggestions
  and bulk settlements.

### Planning and budgets
- Subscriptions/recurring payments (frequency, account, category, tag,
  profile) and bills with due date/status (overdue flagged).
- 30/90-day cash-flow forecast with minimum balance and alerts.
- Suggested reconciliation with imported transactions (manual confirmation,
  ambiguity flagged).
- Monthly budgets by category or tag: 80%/100% alerts, "you can spend
  X/day until month end" and optional rollover.

### Net worth, goals, investments and loans
- **Net worth**: accounts + assets + investments − liabilities −
  debts/loans, manual items and snapshots with an evolution chart.
- **Savings goals**: target, deadline, contributions linkable to
  transactions/account, progress, monthly pace, projected date and the
  monthly amount needed.
- **Investments**: positions (asset, fractional quantity, average cost),
  manual prices or pasted-CSV import (no network), returns, dividends and
  total return; the value feeds into net worth.
- **Loans/credit**: principal, rate, term, amortisation table (constant
  instalment), total cost/interest, payments linkable to transactions and
  outstanding balance in net worth.

### Reports, simulators and insights
- Monthly/yearly report (income, expenses, balance, savings rate, by
  category/account, top expenses) and local CSV export.
- Generic IRS-style (Portuguese income tax) summary — not an official tax
  document.
- Simulators: compound interest/monthly savings and the annual cost of
  subscriptions.
- Insights: price rises on recurring payments (last payment vs. median),
  anomalous category spending vs. a 6-month median, and cost per
  person/entity over time.

### Backup, restore and audit
- Consistent hot manual backup of the SQLite DB, **always encrypted**
  (`.sqlite.enc`, AES-256-GCM envelope) with a local `backup.key` stored
  outside the `backups/` folder; an optional passphrase (or
  `BACKUP_PASSPHRASE`) adds a second way to decrypt on another computer.
- Schedulable automatic backup (configurable interval, keeps 10, runs while
  the server is on), encrypted the same way, as is the pre-restore backup.
- **Recovery Kit** export/import in the More → System: keep it off this
  computer — without the key or passphrase, a backup cannot be recovered.
  Do not copy the whole data folder to unencrypted cloud storage (the key
  would go with it).
- UI restore with confirmation and an automatic pre-restore backup.
- **Vault (opt-in):** encrypts the database at rest (`.vault`,
  AES-256-GCM + scrypt, KEK/DEK envelope). The app starts locked and asks
  for the Vault passphrase (or the one-time-shown Recovery Key, which you
  must re-enter to enable it); the DB then lives in memory and is persisted
  atomically on every change. Enabling migrates the current DB with a
  verified pre-Vault backup (`.pre-vault.bak`, removed after the first
  successful unlock). Disable/export-to-plain are available in the
  More → System with credential + typed confirmation. Backups stay
  encrypted separately and restore works in Vault mode.
- Local audit log and undo for transaction deletion.

### Interface
- Design system with semantic tokens, automatic light/dark theme via
  `prefers-color-scheme`, system font, no CDN and no UI dependencies.
- WCAG 2.2 AA accessibility: contrast ≥ 4.5:1, visible focus, skip-link,
  associated labels, `aria-current`, modals with `role="dialog"` and Escape,
  touch targets ≥ 40 px, `prefers-reduced-motion` respected.
- Transactions, Analysis, Home, Planning and People/Debts are built
  only from the Ui* design-system templates (table, buttons, fields,
  modal, metric cards, keyboard-friendly segmented controls,
  empty/loading/error states); with an empty database, Home shows a
  light 3-step
  onboarding (import statement → link transfers → organise the 10
  largest groups), dismissible and never blocking navigation.
- Responsive: sidebar on large screens, mobile navigation with a quick
  **+** button to record a transaction, cards on small screens.
- Money amounts with tabular digits and an explicit sign (+/−).
- **Languages:** Portuguese (PT-PT) and English, with automatic browser
  language detection and an in-app switcher (choice stored locally).

---

## Easy install — Docker (recommended)

No Node, no npm, nothing to build on your PC. You only need
[Docker Desktop](https://www.docker.com/products/docker-desktop/)
(Windows/Mac) or Docker Engine (Linux).

```powershell
git clone https://github.com/GTurtl3/financas-app.git
cd financas-app
docker compose up -d --build
```

**Without building (published image):** the image is published to GHCR on
every push to `main` (see [`.github/workflows/publish-image.yml`](.github/workflows/publish-image.yml))
and is public — the `compose.release.yml` file is enough, no clone, build
or login:

```powershell
docker compose -f compose.release.yml up -d
docker compose -f compose.release.yml pull   # update (data stays)
docker compose -f compose.release.yml up -d --force-recreate   # apply the update
```

> The repository and the GHCR image are public (open source, MIT); the
> image contains only code, never data — your data always stays on your PC.

Open **http://localhost:3001**. The database and backups live in the Docker
volume `financas-data` (they survive updates and container deletion).
The port is published **on loopback only** (`127.0.0.1`): the app is not
exposed to your local network or the internet.

Day-to-day commands:

```powershell
docker compose ps          # status + healthcheck
docker compose logs -f     # logs
docker compose down        # stop (data stays in the volume)
docker compose up -d --build --force-recreate   # update after git pull
```

**Bringing your existing DB into the volume** (stop the app first and back
up the `.sqlite` file):

```powershell
docker compose up -d --build
docker compose stop
docker compose cp G:\Projetos\financas-app\data\financas.sqlite financas:/data/financas.sqlite
docker compose cp G:\Projetos\financas-app\data\financas.sqlite-wal financas:/data/financas.sqlite-wal
docker compose cp G:\Projetos\financas-app\data\financas.sqlite-shm financas:/data/financas.sqlite-shm
docker compose start
```

On Linux/macOS use `./data/financas.sqlite` as the path.
**Important (WAL):** copy all three files (`financas.sqlite`, `-wal`,
`-shm`) with the app stopped — recent data lives in the `-wal`; copying
only the `.sqlite` gives you a nearly empty database. If `-wal`/`-shm` do
not exist, the data was already checkpointed and the `.sqlite` alone is
enough.
**Old UI or "readonly database"?** You are running an old container/image
or the volume files are owned by root (e.g. copied in with `docker cp`).
Update and recreate — data stays in the volume and the entrypoint fixes
ownership before dropping to the `node` user:
`docker compose pull && docker compose up -d --force-recreate`
(or `docker compose up -d --build --force-recreate` for the local build),
then hard-refresh the browser (Ctrl+F5).
Optional variables: copy `.env.example` to `.env` (`API_TOKEN`,
`BACKUP_PASSPHRASE`, `ALLOWED_HOSTS` for Tailscale) — the real `.env` never
goes to Git. Delete everything including data: `docker compose down -v`
(irreversible; back up first).

---

## Phone — PWA via Tailscale

The app is an **installable PWA** (Android/Chrome: ⋮ menu → "Install app";
iOS/Safari: Share → "Add to Home Screen"). The service worker caches
**only the shell and static assets** — never API responses or financial
data; offline you see the interface without data, not stale data.

To reach the data living on your PC/server from your phone, use a private
network — **never expose the app to the open internet**:

1. Install [Tailscale](https://tailscale.com/) on the PC/server and on the
   phone, on the same account (the free personal plan is enough).
2. On the PC, with the app in Docker, publish the port on the Tailscale
   interface instead of loopback only, and allow the PC's Tailscale name in
   the guard. In a `.env`:
   `ALLOWED_HOSTS=your-pc.tailnet.ts.net` and
   `CORS_ORIGIN=https://your-pc.tailnet.ts.net`.
   In `docker-compose.yml`, change the mapping to
   `"100.x.y.z:3001:3001"` (the PC's Tailscale IP) — or use
   `tailscale serve` for HTTPS with the `*.ts.net` name.
3. On the phone open `https://your-pc.tailnet.ts.net` (or
   `http://100.x.y.z:3001`) and install the PWA.

The guard stays active: only hosts in `ALLOWED_HOSTS` (exact list, no
wildcard) or loopback get through; any other Host/Origin gets a 403.
For an extra layer set `API_TOKEN` — note the browser does not send it, so
token + phone PWA don't combine; there, authentication is your tailnet.
Do not port-forward this app on your router.

---

## Windows without Docker — portable bundle (experimental)

`npm run build && npm run package:windows` produces
`dist-windows/FinancasApp/` (Node runtime + app + `Financas.bat`, data in
`%APPDATA%\FinancasApp`). Full assessment — Smart App Control, signing,
Tauri/Electron and the `node:sqlite` path — in
[`docs/windows-installer.md`](docs/windows-installer.md).
If Smart App Control blocks startup, Docker remains the guaranteed route;
do not disable Smart App Control.

---

## Prerequisites (development without Docker only)

- **Node.js ≥ 24** (CI runs Node 24) and **npm**.
- Windows, Linux or macOS.

## Install and run

On a new PC, from a clean clone:

```bash
npm run setup   # installs backend + frontend (npm ci)
npm run dev     # starts backend (127.0.0.1:3001) + frontend (5173)
```

Open **`http://localhost:5173`** in your browser. On first run the server
creates `data/financas.sqlite` (schema + seed) and applies safe, idempotent
migrations on later starts, preserving your data. `DB_PATH` is resolved
relative to the `backend/` folder, so starting from another folder does not
create a new database elsewhere.

**Windows:** if npm blocks the native install scripts, approve them once
and restart:

```powershell
npm --prefix backend approve-scripts better-sqlite3
npm --prefix frontend approve-scripts esbuild
npm run dev
```

Alternative in two terminals: `npm --prefix backend run dev` and
`npm --prefix frontend run dev`.

### Commands (from the root)

| Command | What it does |
|---|---|
| `npm run setup` | Installs backend and frontend dependencies (`npm ci`) |
| `npm run dev` | Starts backend + frontend |
| `npm test` | Backend tests, incl. release smoke/upgrade (`backend/tests/releaseSmoke.test.js`; [manual checklist](docs/release-smoke-checklist.md)) |
| `npm run test:frontend` | Frontend tests (Vitest: Ui* components, batch selection, PT-PT/EN formatting) |
| `npm run build` | Frontend production build |

Decrypt an encrypted backup:

```bash
BACKUP_PASSPHRASE='your-passphrase' node scripts/decrypt-backup.mjs backup.sqlite.enc financas.sqlite
```

### Environment variables (optional)

In `backend/.env` (copy from `backend/.env.example`):

```env
HOST=127.0.0.1
PORT=3001
DB_PATH=../data/financas.sqlite
CORS_ORIGIN=http://localhost:5173
# API_TOKEN=...        # recommended: local token required by the API (min. 16 chars)
# BACKUP_PASSPHRASE=... # encrypts automatic backups (never stored in the DB)
```

With `API_TOKEN`, start with the same value in the environment so the Vite
proxy injects it into requests (the token never reaches the browser):

```bash
API_TOKEN='your-long-token' npm run dev
```

## Updating safely (pull)

Before updating an install with real data:

1. **Back up the database** (More → System in the app, or copy
   `data/financas.sqlite` with the app stopped).
2. Check the clone's state:

   ```bash
   git fetch origin
   git status -sb
   ```

3. If there are unexpected local changes, stop and resolve them first —
   don't force the pull over them. If clean:

   ```bash
   git pull
   npm run setup
   npm run dev
   ```

Schema migrations run at startup and are idempotent, but the prior backup
remains your safety net.

> ⚠️ Never run `git add .` in this repository: it lives next to your local
> data. Add files by name.

---

## Security and privacy

- **Local-first:** Express listens on `127.0.0.1` and refuses to start with
  a non-loopback `HOST` unless `API_TOKEN` is set. No external calls.
- **Local access guard:** every request requires a loopback `Host` (anti
  DNS-rebinding), the local frontend's `Origin` when present (websites open
  in your browser cannot call the API), and rejects
  `Sec-Fetch-Site: cross-site`. With `API_TOKEN` set, the token is required
  on every request.
- **HTTP and payloads:** `helmet()`, strict CORS for `CORS_ORIGIN` (no
  `*`), JSON capped at 1 MB and capped uploads (statements 5 MB with an
  extension allowlist; restore has its own limit).
- **Injection:** `better-sqlite3` queries with prepared statements (`?`),
  dynamic sorting via allowlist, and no `v-html` in the frontend.
- **Data at rest:** the `data/` folder and DB file get restricted
  permissions (`0700`/`0600` on POSIX). By default the DB itself is **not
  encrypted**: enable OS disk encryption (BitLocker/FileVault/LUKS), or turn
  on the opt-in **Vault** (above) to encrypt it with a passphrase +
  Recovery Key. While the app is running unlocked, the DB is in memory —
  malware under the same OS user is out of scope either way.
- **Git:** `.gitignore` blocks databases (`*.sqlite`, `/data/`), statements
  (`*.csv`, `*.xlsx`, `*.xls`, `/uploads/`, `/imports/`) and `.env`, with
  folder rules anchored at the root so they never hide source code.
  CI fails if any personal-data file is tracked.
- Only import statements you exported yourself from your banks' official
  websites.

## Architecture

- **Frontend (`frontend/`):** Vue 3 (`<script setup>`), Vue Router,
  Tailwind CSS, Chart.js and Lucide Icons.
- **Backend (`backend/`):** Node.js + Express, modular REST API by
  `routes/`, `controllers/`, `services/`, `repositories/` and `utils/`.
- **Database:** local SQLite via `better-sqlite3`; money amounts in
  **cents (`INTEGER`)** to avoid rounding errors; safe, idempotent
  migrations at startup.
- **Modules:** manifest in `backend/src/modules/registry.js` and
  `frontend/src/modules/registry.js` (`financas` and `sistema` modules);
  navigation, routes and API mounting are generated from the manifest and
  views are lazy-loaded (per-route code-splitting). Growing = adding a
  manifest, routes, services and your own tables, without touching the core.
- **API:** `/api/*` with a versioned alias `/api/v1/*`;
  `GET /api/modules` lists the active modules and their endpoints.

```text
financas-app/
├── .github/workflows/ci.yml   # CI: tests, build, personal-data scan
├── .gitignore                 # Isolates local DB, statements and .env
├── data/                      # Created at runtime (ignored by Git)
├── scripts/                   # dev.mjs (startup), decrypt-backup.mjs
├── backend/
│   ├── server.js
│   ├── tests/                 # Node tests (synthetic data)
│   └── src/
│       ├── app.js
│       ├── db/                # database.js (migrations), schema.sql, seed.sql
│       ├── middleware/        # Local access guard
│       ├── modules/           # Module manifest (backend)
│       ├── routes/  controllers/  services/  repositories/  utils/
└── frontend/
    └── src/
        ├── i18n/              # PT-PT / EN dictionaries + composable
        ├── modules/           # Module manifest (frontend)
        ├── views/             # Home, Transactions, Organize, Analysis, More
        │                      # (+ Planning, Net worth, Goals, Investments,
        │                      # Loans, Reports, System under More)
        ├── components/  services/  router/  utils/
```

## Tests and CI

- `npm test` runs the backend suite (Node test runner, synthetic data,
  including old-DB migration, universal import per format, and PT/EN
  translation-key parity). `npm run test:frontend` runs the Vitest
  frontend suite (dev-only, exact-pinned, no native addons).
- CI (`.github/workflows/ci.yml`, Node 24) runs on pushes to `main` and on
  pull requests: installs and tests the backend, installs and builds the
  frontend, and fails if personal data is tracked by Git. The prepared
  `packaging/ci/ci.yml` also runs the frontend tests; it only becomes
  active when the repository owner moves it over
  `.github/workflows/ci.yml` (the automation has no workflows
  permission).

## Honest limits

- Investment prices are manual or CSV-imported — no automatic quotes
  (the app makes no external calls).
- The IRS-style summary is generic and does not replace official tax
  documents.
- Only Santander statement PDFs are parsed automatically; other banks' PDFs are refused (use CSV/OFX).
- The SQLite database is encrypted at rest only with the opt-in Vault enabled (see Security); forgetting both the Vault passphrase and the Recovery Key means the data is unrecoverable.
- Automatic backup only runs while the server is on.
- Forecast balance is the total across all accounts, not per account.

---

## License and contributing

Open source under the [MIT](LICENSE) license © David Freitas.
Contributions welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md),
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) and
[`SECURITY.md`](SECURITY.md).
Never share real financial data in issues/PRs; use synthetic data.
