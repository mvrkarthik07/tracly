# Finance Tracker

A single-user personal finance tracker with an Express/Prisma/PostgreSQL API and an offline-friendly Vite/React PWA.

## Local development

Requirements: Node 20+ and npm. The backend uses Prisma migrations against the single Render-managed PostgreSQL database shared by development and production; the frontend talks to it with an httpOnly cookie.

1. Create the Render Postgres instance and copy its External Database URL.

2. Create the backend environment file:

   ```bash
   cp backend/.env.example backend/.env
   ```

   Set all backend variables from `backend/.env.example`: `DATABASE_URL` should be the Render External Database URL, while `JWT_SECRET`, `CRON_SECRET`, `FRONTEND_ORIGIN`, and `PORT` should be set for this environment. Add a bcrypt-compatible `PASSWORD_HASH`, `INGEST_SECRET` (a random secret shared only with Apps Script), `OWNER_NAME` (used to ignore transfers to the owner's own account), and optional comma-separated `IGNORE_COUNTERPARTIES` (for example, brokerage funding names; a payment is skipped when its name contains one of them, in any case). Generate a hash without putting the plaintext in source control:

   ```bash
   cd backend
   node -e "require('bcryptjs').hash('your-password', 12).then(console.log)"
   ```

   Copy only the resulting hash into `PASSWORD_HASH`.

3. Install and start the backend. Development and production share a database: do not run `prisma migrate dev`, `migrate reset`, or `db push`. Commit hand-written migration SQL and let Render apply it with `prisma migrate deploy` during deployment.

   ```bash
   cd backend
   npm install
   npm run dev
   ```

4. In another terminal, install and start the frontend:

   ```bash
   cd frontend
   npm install
   cp .env.example .env.local
   # Set VITE_API_BASE_URL to the Render backend URL in .env.local.
   npm run dev
   ```

Open http://localhost:5173. The API health check is at http://localhost:4000/health.

## Tests

`npm test` in `backend/` and `frontend/`. The database tests are skipped unless `TEST_DATABASE_URL` points at a throwaway Postgres on this computer with the migrations applied; they delete every row in it.

## Production builds

```bash
cd backend && npm ci && npm run build
cd ../frontend && npm ci && npm run build
```

## Render deployment

`backend/render.yaml` defines the web service, managed Postgres database, and weekly cron job. Create a Blueprint from the repository in Render and apply that file.

Set these backend service environment variables in Render:

- `DATABASE_URL` is supplied by the managed database in the Blueprint.
- `JWT_SECRET` and `CRON_SECRET` can be generated values.
- `PASSWORD_HASH` is the bcrypt-compatible hash for the one allowed password.
- `FRONTEND_ORIGIN` is the deployed Vercel origin, for example `https://finance.example.com`.

The cron runs at `16:01 UTC` every Sunday, which is `00:01 SGT on Monday`, after the Singapore week has closed, and calls the protected weekly-report endpoint with `X-Cron-Secret`.

## Vercel deployment

Create a Vercel project rooted at `frontend/`. The included `vercel.json` uses `npm run build` and publishes `dist`.

Set `VITE_API_BASE_URL` from `frontend/.env.example` to the public Render backend URL, for example `https://finance-tracker-api.onrender.com`. Because authentication uses cookies, the Render `FRONTEND_ORIGIN` must match the Vercel production origin exactly. Vercel preview URLs are intentionally not allowed by CORS; deploy previews will fail API requests by design until you explicitly choose to allow them.

## Gmail alert import

Set `INGEST_SECRET`, `OWNER_NAME`, and optionally `IGNORE_COUNTERPARTIES` on the Render backend. The ingest endpoint accepts alerts from `ibanking.alert@dbs.com`, `paylah.alert@dbs.com`, and `unialerts@uobgroup.com`; recognized imports are saved for review.

1. Open `scripts/gmail-ingest.gs` in a new Google Apps Script project and save it.
2. In **Project Settings → Script properties**, add `INGEST_URL` as `https://<your-render-host>/api/ingest/email` and `INGEST_SECRET` with the same value configured on Render.
3. Run `installIngestTrigger` once and approve Gmail and external request access. It creates the 15-minute trigger.
4. Review imported messages in tracly. Apps Script skips messages older than 7 days and remembers each processed message in its own Script Property until then; threads with unrecognized allowed-sender messages get the `tracly-unparsed` label.

## API overview

- `POST /api/auth/login` — password login and 30-day httpOnly JWT cookie.
- `GET|POST /api/transactions` — list and idempotent transaction creation.
- `GET /api/transactions/changes?since=&known=` — only rows written since the last cursor, plus the remaining IDs when something was deleted.
- `POST /api/ingest/email` — secret-authenticated Gmail import.
- `PATCH|DELETE /api/transactions/:id` — edit or remove a transaction.
- `GET /api/analytics/summary?range=week|month|ytd` — totals and daily/category data.
- `GET /api/reports/weekly` and `/api/reports/weekly/latest` — generated reports.
- `POST /api/reports/generate` — cron-only previous-week aggregation.

Writes created through Quick Add are stored in IndexedDB first, rendered optimistically, and retried with client IDs so reconnects are safe.
# tracly
