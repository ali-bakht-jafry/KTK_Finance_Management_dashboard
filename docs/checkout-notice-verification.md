# Future-dated checkout: original reproduction evidence

Verified on 2026-12-28 against source commit `24a84145cd7982487346148819cd61020cc0b788`.
This records the original investigation before the fix. For the implemented
behavior and current regression suite, see `resident-notice-security.md`.

## Finding and scope

**Confirmed in the current source:** `checkoutResident` accepts a future leaving
date and immediately changes the resident to `LEFT`, clears their bed's current
resident pointer, and closes their assignment using that future date. There is
no comparison between leaving date and today before these writes.

This is a premature-checkout defect **if the checkout form is used to record
advance notice while the resident is still staying**. The current form describes
an immediate checkout; the checkout function is not a scheduled notice feature.
No dedicated notice field/status/action was found in this checkout.

**Not confirmed:** that the reporting user actually used Checkout, that the
deployed app matches this source, or that the affected resident was physically
deleted. The configured database could not be reached during the preceding
investigation, so its resident records, audit history, and triggers were not
verified. This report is not production incident attribution.

## Reproduce without touching a database

From the project root, using the already installed dependencies:

```powershell
node --test tests/checkout-notice-investigation.test.mjs
```

Original investigation result: **11 tests passed, 0 failed**. The test file has
since been converted into regression tests for the fix; the command above now
verifies the corrected behavior rather than reproducing the original defect.

Those original assertions demonstrated the problematic behavior. The current
regression assertions require future checkout to be rejected and notice to
preserve occupancy, status, and dues.

The harness transpiles and executes the actual project TypeScript at runtime:

- `src/lib/actions/residents.ts`: checkout, update, and check-in actions.
- `src/lib/validation.ts`: real money parsing and Zod validation.
- `src/lib/permissions.ts` and `src/lib/audit.ts`.
- `src/lib/aggregates.ts` and `src/lib/dues.ts`: actual summary and dues logic.
- Residents and Rooms page functions: actual queries, filters, and React trees.

Only the persistence boundary, authenticated user, cache revalidation, and
presentation primitives/icons are substituted. Page trees are rendered with
React's static HTML renderer; this is not a browser or Next.js server test.
An in-memory Prisma-shaped adapter implements the exercised filters, grouped
sums, and updates; it does not import the real Prisma client or load `.env`.
Delete operations throw, so an unexpected delete would fail a test.

## Fixture and observed results

The clock is fixed at **28 Dec 2026, 12:00 Pakistan time**. The fake resident is
active, occupies Bed 1, owes Rs. 15,000 rent, has paid Rs. 5,000, and has
Rs. 10,000 security held. Submit Checkout with leaving date **28 Jan 2027**,
blank deduction/refund, and a notice note. No time advancement occurs.

| Observable | Before checkout | Immediately after future-dated checkout |
| --- | --- | --- |
| Resident status | `ACTIVE` | `LEFT` |
| Stored resident rows | 1 | 1: original ID retained |
| Bed occupant | Original resident ID | `null` |
| Bed availability on actual Rooms page | 1 booked | 0 booked; 1 bed available |
| Assignment end date | `null` | 28 Jan 2027 |
| Active resident count | 1 | 0 |
| Active-only dues rows | 1, owing Rs. 10,000 | 0 |
| Resident's own outstanding balance | Rs. 10,000 | Rs. 10,000 |
| Residents with explicit `status=ACTIVE` | Visible | Absent |
| Residents with `status=LEFT` | Absent | Visible |
| Default `/residents`, no status parameter | Visible | Still visible |
| Audit event | None | `resident.checked_out` |

**Important correction to a broad disappearance claim:** the default Residents
page labels its first tab "Active" but applies no status filter when no status
parameter is supplied. The test confirms the original resident remains on that
default page. Checkout alone does not explain disappearance from every list.

## Controls and additional consequences verified

1. Yesterday, today, and future leaving dates all cause immediate checkout.
2. Saving "Notice received" only through Edit resident notes leaves status,
   occupancy, assignment, and dues intact.
3. Unauthorized checkout makes no writes.
4. A second checkout attempt is rejected as already checked out; it does not
   delete the existing resident.
5. A future-dated checkout with a Rs. 5,000 refund immediately inserts that
   future-dated security transaction. The current all-date balance helper then
   reports Rs. 5,000 held.
6. Re-adding the same person through the real check-in action is accepted after
   future checkout: a second resident ID is created and the bed is reused before
   the original leaving date. This explains a possible duplicate-entry cycle,
   but does not establish that it occurred in production.

## Source evidence

- `src/lib/actions/residents.ts`, `checkoutResident`: date is parsed, then the
  assignment and bed are updated and status is set to `LEFT` unconditionally
  with respect to whether the date is in the future.
- `src/lib/dues.ts`, `getDuesList`: selects only `status: "ACTIVE"` residents.
- `src/lib/aggregates.ts`: active count filters on `ACTIVE`; occupancy uses the
  bed's `currentResidentId`; resident debt is computed independently of status.
- `src/app/(auth)/residents/page.tsx`: explicit `ACTIVE`/`LEFT` filtering, with
  no default status predicate.
- `src/components/residents/checkout-form.tsx`: submits immediately and navigates
  to `/residents?status=LEFT` on success. This client navigation was inspected
  in source, not exercised in the server-side mock suite.

To attribute the reported incident, obtain the affected resident ID/name, app
URL and deployed version, and the exact button used. Then compare the original
record and its `resident.checked_out` audit entry. A record absent even by ID
requires a separate database/deployment investigation.
