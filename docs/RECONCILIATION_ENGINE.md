# Reconciliation engine

Each active payment approval defines a gross amount, currency, cycle and optional explicitly authorised deduction. The expected net amount is gross approval minus the deduction. The engine accepts integer kobo values and checks that financial aggregates are safe integers.

1. Build indexes for active approval IDs, approved corrected references and normalised beneficiary identifiers.
2. Allocate transactions carrying a unique compatible approval reference, or a previously approved human allocation. Compatibility includes currency and any explicit cycle and beneficiary identifier.
3. Keep duplicate source copies available as evidence and count a verified provider payment once. Quarantine conflicting rows that share a provider payment reference.
4. Exclude failed and pending rows from the successful sum. Fully matching reversal rows cancel their linked successful transaction. A valid replacement can restore the expected net amount.
5. Calculate the signed difference as expected net minus net confirmed. Positive values show a shortfall and negative values show an excess. Use its absolute value once per approval case.
6. Surface unallocated transactions and rank candidate approvals using identifier similarity, date, cycle and amount. Currency must agree before a candidate can be used. Allocation requires explicit review.
7. Attach source confirmations and complaints by transaction ID. An open non-receipt complaint can flag an otherwise matched provider record.

Provisional exposure includes the portion of an approval shortfall that remains unallocated. The engine discounts an ambiguous transaction's exposure by the available shortfall on its leading candidate, at most once per unit of shortfall. This reporting adjustment leaves both evidence records unallocated. A potential payment against an already fully funded approval can still contribute exposure. The leading candidate is an estimation assumption until a human reviews the link.

The engine distinguishes the category displayed first from related flags. A pending settlement can also be delayed with a single exposure value. A reference such as `TRC-A-APR-01-000001` stays stable across runs so investigation actions can be preserved.

## Assumptions

- The payment provider success record is the basis for operational confirmed amounts. Independent payment confirmations and complaints are supporting evidence.
- Provider references are unique within a provider for a successful transfer. Shared references require investigation if their underlying records conflict.
- The default settlement allowance is seven days from approval. Use the approval-specific allowance where supplied.
- A reconciliation ageing reference date sets the clock for pending settlement and case ageing. Date and cycle report filters select records by source date. The MVP does not reconstruct historical bank balances.
- Approval-level provider grouping uses the first qualifying linked payment's provider. The transaction explorer shows the provider recorded on each individual transfer.
- Unallocated transactions appear in the month of their observed transaction date. Their stated payment cycle remains in the source evidence for comparison.
- Full linked reversals are supported. Partial reversals, chargebacks and exchange-rate conversions require a separate ledger design.
- An unresolved difference, a duplicate flag or a priority score does not establish loss. Verified recoveries are recorded separately as investigation events.
