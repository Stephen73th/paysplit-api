# PaySplit Architecture Notes

## High-level flow

1. User registers → verifies email
2. Completes KYC (NIN/BVN + liveness) via provider adapter
3. System provisions a dedicated virtual salary account (Paystack etc.)
4. User creates Wallets and Beneficiaries
5. User creates Split Rules (fixed / percentage + priority)
6. Salary arrives → provider webhook → Split Engine runs
7. Engine allocates according to rules → ledger entries + external transfers
8. User sees balances, history, receipts

## Money correctness

- All amounts stored and calculated as `BigInt` minor units (kobo).
- Double-entry: every movement creates a DEBIT and a matching CREDIT.
- Account balances are derived from the ledger (optional denormalized cache for speed).
- Split execution is idempotent via unique `(userId, cycleKey)`.

## Provider isolation

```
VerificationProvider (port)
  ├── DojahAdapter (written, pending live credentials and testing)
  ├── MockVerificationAdapter (implemented, active sandbox)
  └── SmileIdAdapter / PersonaAdapter (planned)

PaymentProvider (port)
  ├── PaystackAdapter (written, pending live credentials and testing)
  ├── MockPaymentAdapter (implemented, active sandbox)
  └── FlutterwaveAdapter (planned)
```

Core modules (ledger, splits, rules) never import provider SDKs.

Mock adapters are used only when `ALLOW_MOCK_PROVIDERS=true` (default outside production; must be set explicitly in production). Mock KYC approves without checking and mock payments move no money, so mock mode is for testing only.

## Security checklist

- [x] JWT access + refresh tokens
- [x] Password hashing (bcrypt)
- [x] Rate limiting on auth endpoints
- [x] Input validation (Zod) on every route
- [x] Secrets only in env / secret manager
- [x] Audit log for sensitive actions
- [ ] No PII in application logs (to be reviewed)
- [x] Helmet in place
- [ ] CORS restricted to known origins in production (currently defaults to `*`)
- [ ] Provider webhooks verified against live services (pending credentials)
