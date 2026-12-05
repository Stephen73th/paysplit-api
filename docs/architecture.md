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
  └── DojahAdapter / SmileIdAdapter / PersonaAdapter

PaymentProvider (port)
  └── PaystackAdapter / FlutterwaveAdapter
```

Core modules (ledger, splits, rules) never import provider SDKs.

## Security checklist

- [ ] JWT access + refresh tokens
- [ ] Password hashing (bcrypt, cost 12+)
- [ ] Rate limiting on auth endpoints
- [ ] Input validation (Zod) on every route
- [ ] Secrets only in env / secret manager
- [ ] Audit log for sensitive actions
- [ ] No PII in application logs
- [ ] Helmet + CORS properly configured
