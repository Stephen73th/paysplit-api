# PaySplit Tool-Choice Writeup

## 1. Runtime & Language: Node.js 24 + TypeScript (Strict Mode)
- **Why**: TypeScript gives compile-time guarantees across money calculations, API request/response contracts, and provider port interfaces. Node.js 24 includes native `fetch` and `crypto`, eliminating extra HTTP client dependencies for Paystack, Dojah, and Resend integrations. Render's default Node version is 24, and `render.yaml` pins `NODE_VERSION=24`.
- **Alternative considered**: Python (FastAPI) or Go. TypeScript offered the fastest iteration within a 3-day window while preserving strict schema typing alongside Prisma and Zod.

## 2. Web Framework: Express + Helmet + CORS + Express Rate Limit
- **Why**: Express is lightweight, predictable, and easy to reason about for middleware ordering (security headers, raw body capture for Paystack HMAC-SHA512 webhook verification, rate limiting on auth endpoints, Zod validation, and centralized error handling).
- **Alternative considered**: NestJS. NestJS adds boilerplate and decorator complexity unnecessary for a focused, modular service-layer REST API.

## 3. Database & ORM: Supabase (PostgreSQL) + Prisma
- **Why**: Financial ledgers require ACID transactions, row-level consistency, and relational integrity (`@@unique([userId, cycleKey])` for idempotent splits, `idempotencyKey` on transactions, and atomic `prisma.$transaction` blocks for double-entry ledger pairs). Supabase provides a managed free-tier PostgreSQL instance with connection pooling and an instant dashboard. Prisma generates a type-safe client with `BigInt` support for integer minor units (kobo). Hosts such as Render should use the Supabase Session Pooler URI, because the direct connection is IPv6-only.
- **Alternative considered**: MongoDB (weak multi-document financial invariants for double-entry ledgers) or raw `pg` SQL (slower schema evolution in a 3-day build).

## 4. Money Representation & Ledger Design: Integer Minor Units (`BigInt`) + Double-Entry Ledger
- **Why**: Floating-point arithmetic (`0.1 + 0.2 !== 0.3`) causes rounding drift in financial systems. All monetary values are stored and computed in integer minor units (kobo). Every movement creates a balanced `DEBIT` + `CREDIT` pair inside a database transaction (`LedgerService`), making balances auditable and derivable from immutable ledger entries.

## 5. Validation & Authentication: Zod + JWT (Access + Rotating Refresh Tokens) + bcryptjs
- **Why**: Zod validates both environment variables at startup (fail-fast) and every incoming request body/query/params before controllers execute. Authentication uses short-lived JWT access tokens (15m) paired with SHA-256 hashed, revocable refresh tokens stored in PostgreSQL (`RefreshToken`) so logout and password resets immediately invalidate sessions.

## 6. External Providers & Sandboxes (Ports & Adapters)
- **Current status**: The Paystack and Dojah adapters are written but not yet tested against the live services, because provider accounts and keys are pending. The app currently runs on the mock adapters (`ALLOW_MOCK_PROVIDERS=true`), including on the deployed instance. Mock mode is for testing only.
- **Payments (Paystack)**: Selected for Nigerian Dedicated Virtual Accounts (DVA), NUBAN bank account resolution, and Transfers API with HMAC-SHA512 webhooks. Placed behind `PaymentProvider` (`payment.port.ts`) with a `MockPaymentAdapter` sandbox fallback used when API keys are omitted and `ALLOW_MOCK_PROVIDERS=true`.
- **KYC (Dojah)**: Selected for Nigerian NIN/BVN and liveness verification. Placed behind `VerificationProvider` (`verification.port.ts`) with country routing and a `MockVerificationAdapter` sandbox fallback under the same flag.
- **Transactional Email (Resend)**: Lightweight REST API for verification, password reset, KYC updates, and split execution receipts, with a safe console fallback in local dev/test.
- **Production note**: `ALLOW_MOCK_PROVIDERS` defaults to `false` in production, so a deployed instance needs real keys or the flag set explicitly for testing.
- **Swappable by design**: Because providers sit behind ports, a different KYC or payment provider can be added as one new adapter and registered in the matching `index.ts`.

## 7. Scheduling, Documentation & Testing
- **Scheduling (`node-cron`)**: Runs daily checks for users matching `expectedSalaryDay` and executes idempotent monthly splits (`YYYY-MM`), without requiring an external Redis broker. Caveat: on a free-tier host the instance sleeps when idle, so scheduled runs can be missed. For production use an always-on instance or an external trigger such as a Render Cron Job.
- **Documentation (OpenAPI 3.0 + Swagger UI + Postman)**: Served live at `/openapi.json` and `/docs` alongside an importable Postman collection (`docs/PaySplit.postman_collection.json`).
- **Testing (`Vitest`)**: Fast TypeScript-native test runner covering deterministic allocation math, ledger invariants, idempotency, and API HTTP contracts.

## 8. Hosting Platform
- **Target**: Render / Railway / Fly.io (Node web service with `npm ci --include=dev && npm run build` + `npx prisma migrate deploy` + `npm start`) connected to Supabase PostgreSQL. Render supplies `PORT`; do not hardcode it.
