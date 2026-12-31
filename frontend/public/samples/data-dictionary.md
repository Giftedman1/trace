# Sample data dictionary

Use UTF-8 CSV or a one-sheet XLSX with a header row. Dates are YYYY-MM-DD. Amounts are plain NGN decimals, without symbols or thousands separators. An exact amount header with `_minor` appended instead expects integer kobo. Identifiers start with a letter or digit, use up to 80 characters, and allow letters, digits, period, underscore, colon, slash and hyphen. Keep source IDs unique per file type.

Provider statuses are `successful`, `failed`, `pending`, `reversed` and `reversal`. Common aliases include `success`, `settled`, `completed` and `paid` for `successful`, and `rejected` for `failed`. `reversal` requires the original transaction ID.

## beneficiaries

| Column | Required | Meaning | Type | Example |
| --- | --- | --- | --- | --- |
| beneficiary_id | Yes | Fictional person identifier | identifier | SAMPLE-B2 |
| synthetic_display_name | No | Fictional display name | text | Fatima |
| state | Yes | Nigerian state | text | Kwara |
| lga | No | Local government area | text | Ilorin West |
| registration_date | No | Registration date | date | 2026-06-01 |
| programme_id | No | Programme code | identifier | CSP-NG |
| eligibility_status | No | Eligibility label | text | eligible |

## approvals

| Column | Required | Meaning | Type | Example |
| --- | --- | --- | --- | --- |
| approval_id | Yes | Unique approval key | identifier | SAMPLE-A2 |
| beneficiary_id | Yes | Fictional person identifier | identifier | SAMPLE-B2 |
| programme_id | No | Programme code | identifier | CSP-NG |
| payment_cycle | Yes | Approval period | YYYY-MM | 2026-06 |
| approved_amount | Yes | Authorised amount in naira | decimal | 50000.00 |
| approval_date | Yes | Approval date | date | 2026-06-01 |
| currency | Yes | Currency code | text | NGN |
| approval_status | No | Approval state | text | approved |
| authorized_deduction | No | Approved deduction in naira | decimal | 0.00 |
| installments_allowed | No | Allow instalments | yes/no | yes |
| authorized_wait_days | No | Settlement threshold in days | integer | 7 |
| corrected_reference | No | Corrected payment key | identifier | SAMPLE-A14 |

## transactions

| Column | Required | Meaning | Type | Example |
| --- | --- | --- | --- | --- |
| transaction_id | Yes | Unique provider row key | identifier | SAMPLE-T2A |
| approval_reference | No | Approval key supplied by provider | identifier | SAMPLE-A2 |
| beneficiary_id | No | Fictional person identifier | identifier | SAMPLE-B2 |
| programme_id | No | Programme code | identifier | CSP-NG |
| provider | Yes | Fictional provider label | text | Fictional RiverPay |
| transaction_amount | Yes | Provider amount in naira | decimal | 35000.00 |
| transaction_date | Yes | Provider transaction date | date | 2026-06-04 |
| transaction_status | Yes | Provider status | text | successful |
| settlement_date | No | Observed settlement date | date | 2026-06-05 |
| payment_reference | No | Separate provider payment reference | identifier | DEMO-REF2A |
| currency | Yes | Currency code | text | NGN |
| payment_cycle | No | Approval period | YYYY-MM | 2026-06 |
| reverses_transaction_id | No | Original transaction required for a reversal | identifier | SAMPLE-T9A |

## confirmations

| Column | Required | Meaning | Type | Example |
| --- | --- | --- | --- | --- |
| confirmation_id | Yes | Unique confirmation key | identifier | SAMPLE-C1 |
| transaction_id | Yes | Unique provider row key | identifier | SAMPLE-T2A |
| confirmation_date | Yes | Provider confirmation date | date | 2026-06-05 |
| confirmation_status | No | Provider confirmation label | text | confirmed |
| confirmation_reference | No | Provider confirmation reference | identifier | SAMPLE-REF-C1 |
| beneficiary_id | No | Fictional person identifier | identifier | SAMPLE-B2 |
| confirmed_amount | No | Provider-confirmed amount in naira | decimal | 50000.00 |
| currency | No | Currency code | text | NGN |

## complaints

| Column | Required | Meaning | Type | Example |
| --- | --- | --- | --- | --- |
| complaint_id | Yes | Unique fictional complaint key | identifier | SAMPLE-K1 |
| beneficiary_id | Yes | Fictional person identifier | identifier | SAMPLE-B2 |
| related_transaction_id | No | Existing related transaction key | identifier | SAMPLE-T11A |
| complaint_date | Yes | Complaint date | date | 2026-06-08 |
| complaint_text | Yes | Fictional complaint description | text | Participant reported no payment. |
| complaint_category | Yes | Complaint label | text | non_receipt |
| resolution_status | No | Complaint resolution label | text | open |
