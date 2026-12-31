# User guide

## Explore the synthetic programme

Open Trace and enter the demo. Overview shows stored programme metrics and recent activity. Select a payment cycle, region or provider to focus the operational view. The programme and records are fictional.

Open Investigations to inspect an unresolved difference. The details show gross approved, net expected, net confirmed, the signed difference and matching evidence. The category gives the main review reason. Flags can add related issues.

## Import and reconcile

In Data Sources, select the record type and download its CSV or XLSX template. Drop in a file, set column mappings if needed and review rejected rows before committing. Import in dependency order. Start with beneficiaries, then approvals and transactions, followed by optional confirmations and complaints. The MVP uses NGN and the `CSP-NG` programme identifier.

Use the supplemental [beneficiaries](../data/templates/demo-beneficiaries.csv), [approvals](../data/templates/demo-approvals.csv) and [transactions](../data/templates/demo-transactions.csv) CSVs in a seeded demo. These IDs are separate from the preloaded seed. After committing all three, run Reconciliation and search the case queue for `TRAIN-APPROVAL`. The exercise adds one ₦5,000.25 underpayment and one ₦30,000.00 missing payment.

The quick and full generated files in `data/synthetic` share IDs with the synthetic seed. Use those files in a newly configured private workspace. Keep `ground_truth.csv` separate for evaluation.

## Investigate and report

1. Open a case, review the source rows and generate an investigation summary.
2. Verify relevant policies and candidate links. The priority score expresses review urgency.
3. Add a note, request evidence, escalate, or record an independently verified recovery.
4. Close a case with a meaningful resolution note. Reopen it when further evidence is needed.
5. Open Reports to export the filtered results in CSV, XLSX, or print-ready HTML.
6. Use Audit Log to review imports, reconciliation runs and case actions.

In AI Evaluation, compare the exact and approximate runs, inspect automatic summary checks and compare review queue strategies. Summary mode labels distinguish rule-based output from configured model output.
