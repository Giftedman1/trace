# Expected sample results

Import beneficiaries, approvals and transactions in that order. For the 24-beneficiary pack, then import confirmations and complaints. Run reconciliation as of 2026-07-01. Files are fictional and separate from the frozen evaluation.

## Five-payment walkthrough

| Record | Classification | Approved (NGN) | Confirmed (NGN) | Difference (NGN) |
| --- | --- | ---: | ---: | ---: | ---: |
| SAMPLE-A1 | MATCHED | 50000.00 | 50000.00 | 0.00 |
| SAMPLE-A2 | UNDERPAYMENT | 50000.00 | 35000.00 | 15000.00 |
| SAMPLE-A3 | FAILED_PAYMENT | 50000.00 | 0.00 | 50000.00 |
| SAMPLE-A4 | MATCHED | 50000.00 | 50000.00 | 0.00 |
| SAMPLE-A5 | POSSIBLE_DUPLICATE | 50000.00 | 100000.00 | -50000.00 |

Approved ₦250,000, confirmed ₦235,000, net shortfall ₦15,000 and gross absolute differences ₦115,000 (₦15,000 + ₦50,000 + ₦50,000). Musa has two distinct settled references. The excess is not treated as a repeated export.

Change the amount of SAMPLE-T2A from 35000 to 45000 in provider-transactions.xlsx. Select Replace all records of this source type, preview, confirm and rerun. The Fatima case (SAMPLE-A2) changes from ₦15,000 to ₦5,000.

## Full sample cases

| Record | Classification | Approved (NGN) | Confirmed (NGN) | Difference (NGN) |
| --- | --- | ---: | ---: | ---: | ---: |
| SAMPLE-A2 | UNDERPAYMENT | 50000.00 | 35000.00 | 15000.00 |
| SAMPLE-A3 | FAILED_PAYMENT | 50000.00 | 0.00 | 50000.00 |
| SAMPLE-A5 | POSSIBLE_DUPLICATE | 50000.00 | 100000.00 | -50000.00 |
| SAMPLE-A6 | MISSING_PAYMENT | 50000.00 | 0.00 | 50000.00 |
| SAMPLE-A7 | OVERPAYMENT | 50000.00 | 60000.00 | -10000.00 |
| SAMPLE-A8 | PENDING_PAYMENT | 50000.00 | 0.00 | 50000.00 |
| SAMPLE-A9 | REVERSED_PAYMENT | 50000.00 | 0.00 | 50000.00 |
| SAMPLE-A10 | DELAYED_SETTLEMENT | 50000.00 | 50000.00 | 0.00 |
| SAMPLE-A11 | COMPLAINT_CONFLICT | 50000.00 | 50000.00 | 0.00 |
| SAMPLE-A14 | MISSING_PAYMENT | 50000.00 | 0.00 | 50000.00 |
| SAMPLE-T14A | AMBIGUOUS_MATCH | 0.00 | 50000.00 | -50000.00 |
| SAMPLE-T24A | AMBIGUOUS_MATCH | 0.00 | 25000.00 | -25000.00 |

The two author­ised instalments in SAMPLE-A12 and the completed retry in SAMPLE-A13 reconcile exactly.
