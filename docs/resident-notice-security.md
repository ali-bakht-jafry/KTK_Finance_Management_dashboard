# Resident notices, security deposits, and collection visibility

## Notice and checkout

Use **Mark notice** on an active resident's profile to record an expected leaving
date. It keeps their status `ACTIVE`, preserves their bed assignment and financial
history, and leaves them included in occupancy, charges, and dues. A dated
**On notice** label appears on their profile, resident card, and bed card.
Use **Edit notice** to change the date or cancel the notice. Passing the expected
date does not automatically check out the resident.

Use **Complete checkout** only for an actual departure. Dates later than today
in Pakistan, impossible calendar dates, and dates preceding joining or the current
bed assignment are rejected server-side. Today's and valid past departures still
work. An atomic `ACTIVE` to `LEFT` update prevents repeated checkout requests from
settling security twice. Existing LEFT records are not automatically restored.

No database migration is needed. While `status=ACTIVE`, the existing nullable
`Resident.leavingDate` stores the expected date of departure. While `status=LEFT`,
it stores the actual checkout date. Notice events are recorded in AuditLog.
Consumers of this field must check status before interpreting it as an actual
departure. The default Residents tab now correctly filters to ACTIVE, including
residents on notice; departed residents remain accessible under Left.

## Security received

Security received is always visible as an input when booking a bed. Existing
residents have **Add security** on their profile, available to resident managers
and finance users. Enter only the additional security received; the form displays
the previous total and refundable balance. Every amount is recorded as a DEPOSIT
in the existing SecurityTransaction ledger, separately from operating income.

The overview shows total security received and refundable security. The Security
tab shows received, refunded, deducted and held amounts, with transaction history.
Deposits can be recorded for an existing departed resident to capture previously
omitted security, without reactivating them or assigning a bed.

The form retains a request UUID for retries of the same submission. The server
uses it as the unique transaction ID, verifies the replayed payload and actor,
and creates the deposit and audit entry in one transaction. A retry does not add
another deposit. A changed payload needs a new request. The unique ID protects
against simultaneous retries at the database boundary; mocks test sequential
replays and conflict handling, not real PostgreSQL concurrency.

## Dashboard collection

The fourth dashboard card hides its amount by default. Its keyboard-accessible
eye button reveals or hides the amount and exposes its pressed state and action
to assistive technology. A fresh mount starts hidden. This is display privacy;
the authenticated browser still receives the value.

## Verification

```powershell
npm.cmd test
npm.cmd run lint
node node_modules/typescript/bin/tsc --noEmit --incremental false
npm.cmd run build
```

34 mock regression tests pass. They execute real TypeScript actions and helpers,
real Zod validation, and Residents/Rooms page queries and React trees against an
in-memory Prisma-shaped adapter. The collection component tests invoke its real
click handler through a minimal hook adapter. They do not access `.env`, use live
records, or run a browser/Next.js server. Lint has zero errors and the pre-existing
receipt `<img>` warning. TypeScript and the production build pass.

Coverage includes notice update/cancellation, retention of occupancy and dues
after the expected date, no duplicate bed booking, future checkout prevention,
valid actual checkout and security settlement, date validation and Pakistan
midnight, authorization, security accumulation and replay protection, rollback
when the security audit write fails, and default/revealed/hidden collection states.
