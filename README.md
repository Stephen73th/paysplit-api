# PaySplit API

Secure salary-splitting backend API and engine — authentication, Nigerian KYC (Dojah), dedicated virtual salary accounts & transfers (Paystack), double-entry ledger, automated split engine, and transactional emails (Resend).

## Tech Stack

| Layer | Choice |
|---|---|
| Runtime | Node.js + TypeScript |
| Framework | Express + Helmet + Zod + Rate Limit |
| Database / ORM | Supabase (PostgreSQL) + Prisma |
| Auth | JWT access + rotating revocable refresh tokens |
| Money | Integer minor units (`BigInt` kobo) + double-entry ledger |
| KYC | `VerificationProvider` port → Dojah adapter (+ sandbox fallback) |
| Payments | `PaymentProvider` port → Paystack adapter (+ sandbox fallback) |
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
- `DATABASE_URL`: From Supabase → **Project Settings → Database → Connection string (URI)**. Use the **Session Pooler (port 5432)** or **Direct connection** URI for Prisma migrations.
- `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`: Each at least 32 characters.
- Optional in local dev (`ALLOW_MOCK_PROVIDERS=true` falls back cleanly to sandbox adapters): `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `DOJAH_APP_ID`, `DOJAH_SECRET_KEY`, `RESEND_API_KEY`.

### 2. Install & Run Migrations

> **Windows PowerShell note:** If `npm` is blocked by execution policy, use `npm.cmd` and `npx.cmd`.

```bash
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run dev
```

API runs at `http://localhost:3000`:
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

1. Push repo to GitHub.
2. Create a Render Web Service (or import `render.yaml`).
3. Set `DATABASE_URL` (Supabase), `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `DOJAH_APP_ID`, `DOJAH_SECRET_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`.
4. Build command: `npm install && npx prisma generate && npm run build`
5. Start command: `npx prisma migrate deploy && npm start`

## Tool-Choice Writeup

See [docs/tool-choice.md](docs/tool-choice.md).
