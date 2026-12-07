# PaySplit API

Secure salary-splitting backend API and engine — authentication, Nigerian KYC (Dojah), dedicated virtual salary accounts & transfers (Paystack), double-entry ledger, automated split engine, and transactional emails (Resend).

## Current Status

- The Dojah (KYC) and Paystack (payments) adapters are written but have **not yet been tested against the live services** (provider accounts and API keys are pending).
- Until keys are available the app runs on the built-in **mock adapters** (`ALLOW_MOCK_PROVIDERS=true`), locally and on the deployed Render instance.
- Mock KYC approves users without checking them and mock payments move no money. Do not use mock mode with real users or real funds.

## Tech Stack

| Layer | Choice |
|---|---|
| Runtime | Node.js 24 + TypeScript |
| Framework | Express + Helmet + Zod + Rate Limit |
| Database / ORM | Supabase (PostgreSQL) + Prisma |
| Auth | JWT access + rotating revocable refresh tokens |
| Money | Integer minor units (`BigInt` kobo) + double-entry ledger |
| KYC | `VerificationProvider` port → Dojah adapter (pending live testing) + mock adapter (active) |
| Payments | `PaymentProvider` port → Paystack adapter (pending live testing) + mock adapter (active) |
| Email | Resend REST API (+ dev console fallback) |
| Scheduler | `node-cron` (daily payday cycle) |
| Docs | OpenAPI 3.0 (`/openapi.json`, `/docs`) + Postman collection |

## Project Structure

```text
src/
├── config/                  # env validation (Zod), constants
├── infrastructure/
│   ├── database/            # Prisma client
│   ├── email/               # Resend email service
│   ├── providers/           # Payment (Paystack) & Verification (Dojah) ports/adapters
│   └── queue/               # node-cron payday scheduler
├── modules/
│   ├── auth/                # register, verify, login, refresh, logout, password reset
│   ├── users/               # profile & user audit logs
│   ├── kyc/                 # NIN/BVN verification + webhook
│   ├── wallets/             # savings destination wallets CRUD
│   ├── beneficiaries/       # external recipients + bank list/account resolve
│   ├── split-rules/         # FIXED & PERCENTAGE rules + dry-run preview
│   ├── splits/              # deterministic split engine, run-now, retry
│   ├── payments/            # virtual salary account, Paystack webhook, simulate-salary
│   ├── ledger/              # double-entry balances, ledger entries, transactions
│   └── admin/               # user/KYC management, execution/audit inspection
└── shared/                  # errors, auth/validation/rate-limit middleware, money utils
```

## Setup (Supabase + Local)

### 1. Configure Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Fill in:
- `DATABASE_URL`: From Supabase → **Project Settings → Database → Connection string (URI)**. Use the **Session Pooler (port 5432)** URI; the direct connection is IPv6-only and often unreachable from hosts such as Render.
- `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`: Each at least 32 characters.
- Optional while mocks are active (`ALLOW_MOCK_PROVIDERS=true`): `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `DOJAH_APP_ID`, `DOJAH_SECRET_KEY`, `RESEND_API_KEY`.

### Mock providers

`ALLOW_MOCK_PROVIDERS` defaults to `true` outside production and to `false` in production. In production, the deployed instance must set `ALLOW_MOCK_PROVIDERS=true` explicitly to use the mock adapters; otherwise KYC and payment endpoints return errors such as "Dojah credentials ... are not configured".

Mock mode is for development and testing only. When real provider keys are added, set `ALLOW_MOCK_PROVIDERS=false`.

### 2. Install & Run Migrations

> **Windows PowerShell note:** If `npm` is blocked by execution policy, use `npm.cmd` and `npx.cmd`.

```bash
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run dev
```

Locally the API runs at `http://localhost:3000` (set `PORT` to change it):
- Health check: `GET /health`
- Swagger UI: `GET /docs`
- OpenAPI JSON: `GET /openapi.json`
- Postman Collection: [docs/PaySplit.postman_collection.json](docs/PaySplit.postman_collection.json)

## End-to-End Curl Walkthrough

```bash
# 1. Register (in development, response includes verificationToken for quick testing)
curl -s -X POST http://localhost:3000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"firstName":"Ada","lastName":"Okafor","email":"ada@example.com","password":"StrongPass123","country":"NG","expectedSalaryDay":25}'

# 2. Verify email
curl -s http://localhost:3000/api/v1/auth/verify-email/<VERIFICATION_TOKEN>

# 3. Login & capture ACCESS_TOKEN
curl -s -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"ada@example.com","password":"StrongPass123"}'

# 4. Complete KYC (NIN)
curl -s -X POST http://localhost:3000/api/v1/kyc/start \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"idType":"NIN","idNumber":"12345678901"}'

# 5. Provision Dedicated Virtual Salary Account
curl -s -X POST http://localhost:3000/api/v1/payments/salary-account \
  -H "Authorization: Bearer <ACCESS_TOKEN>"

# 6. Create Savings Wallet (200,000 target) & Mother Beneficiary
curl -s -X POST http://localhost:3000/api/v1/wallets \
  -H "Authorization: Bearer <ACCESS_TOKEN>" -H "Content-Type: application/json" \
  -d '{"name":"Savings","category":"savings","targetMinor":20000000}'

curl -s -X POST http://localhost:3000/api/v1/beneficiaries \
  -H "Authorization: Bearer <ACCESS_TOKEN>" -H "Content-Type: application/json" \
  -d '{"name":"Mother","accountNumber":"0123456789","bankCode":"058","bankName":"GTBank"}'

# 7. Add Split Rules (100,000 fixed to Mother + 10% to Savings)
curl -s -X POST http://localhost:3000/api/v1/split-rules \
  -H "Authorization: Bearer <ACCESS_TOKEN>" -H "Content-Type: application/json" \
  -d '{"beneficiaryId":"<BENEFICIARY_ID>","type":"FIXED","value":10000000,"priority":1}'

curl -s -X POST http://localhost:3000/api/v1/split-rules \
  -H "Authorization: Bearer <ACCESS_TOKEN>" -H "Content-Type: application/json" \
  -d '{"walletId":"<WALLET_ID>","type":"PERCENTAGE","value":10,"priority":2}'

# 8. Simulate 600,000 NGN Salary Deposit & Auto-Split
curl -s -X POST http://localhost:3000/api/v1/payments/simulate-salary \
  -H "Authorization: Bearer <ACCESS_TOKEN>" -H "Content-Type: application/json" \
  -d '{"amountMinor":60000000,"cycleKey":"2026-12","autoSplit":true}'

# 9. Inspect Derived Balances & Transactions
curl -s http://localhost:3000/api/v1/ledger/balances -H "Authorization: Bearer <ACCESS_TOKEN>"
curl -s http://localhost:3000/api/v1/ledger/transactions -H "Authorization: Bearer <ACCESS_TOKEN>"
```

## Deployment (Render / Railway / Fly.io)

The repo includes a `render.yaml` Blueprint.

1. Push repo to GitHub.
2. Create a Render Web Service (or import `render.yaml`).
3. Set `DATABASE_URL` (Supabase Session Pooler URI). While provider keys are pending, set `ALLOW_MOCK_PROVIDERS=true` (testing only). Later also set `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `DOJAH_APP_ID`, `DOJAH_SECRET_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`.
4. Build command: `npm ci --include=dev && npm run build` (the `prebuild` script runs `prisma generate` automatically).
5. Start command: `npx prisma migrate deploy && npm start`
6. Node version: set `NODE_VERSION=24` (already in `render.yaml`).
7. Do not set `PORT`; Render provides it and the app reads it.

### Scheduler on free hosting

The daily payday scheduler runs inside the web process with `node-cron`. Free Render web services spin down after a period of inactivity, so scheduled runs can be missed while the instance is asleep. For real payouts use an always-on instance, or trigger the split run from a Render Cron Job or an external scheduler. Split execution is idempotent per `(userId, cycleKey)`, so retries do not pay twice.

### Go-live checklist (when provider keys arrive)

- [ ] Add `DOJAH_APP_ID`, `DOJAH_SECRET_KEY`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY` in Render.
- [ ] Set `ALLOW_MOCK_PROVIDERS=false`.
- [ ] Test KYC against the Dojah sandbox and payments with Paystack test keys.
- [ ] Verify the Paystack webhook signature check and the Dojah webhook secret.
- [ ] Restrict `CORS_ORIGIN` to known origins (it defaults to `*`).
- [ ] Move scheduling to an always-on service or Render Cron Job.

## Tool-Choice Writeup

See [docs/tool-choice.md](docs/tool-choice.md).
