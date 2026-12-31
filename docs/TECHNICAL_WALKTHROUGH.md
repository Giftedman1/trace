# Technical walkthrough

## Trace a payment from a file to a case

1. Start the local app and enter the synthetic environment. The API creates a scoped workspace and seeds the programme.
2. In Data Sources, select a file type and upload a CSV or supported workbook. Inspect the fetch in browser DevTools. The preview contains mapped and validated rows plus rejection reasons.
3. Commit the accepted rows. The repository checks the source keys and saves the batch in a database transaction.
4. Run reconciliation. Read `shared/reconcile.mjs` alongside a single approval and its transactions. The allocation branch establishes whether the transaction has a unique compatible reference. The payment calculation then takes only qualifying net successful transfers.
5. Open the case and compare gross approved, expected net, confirmed and signed difference. Look up the transaction and confirmation IDs in the Evidence section.
6. Generate a summary. With no provider configured it is built from verified facts and retrieved policy. Inspect the summary mode and policy citations.
7. Close the case with a resolution note. Compare the case status, event timeline, audit trail and dashboard exposure.

## Examples

An approved ₦25,000.00 payment with a ₦250.00 authorised deduction has an expected net of ₦24,750.00. A confirmed ₦24,750.00 payment has zero difference. The app stores these as 2,500,000, 25,000 and 2,475,000 kobo respectively.

A failed ₦25,000.00 attempt followed by a successful ₦25,000.00 retry contributes ₦25,000.00. Two distinct successful transfers without instalment authorisation can trigger a duplicate flag. The case has one financial difference, even when multiple flags are present.

An investigator with 53 minutes can review only one case at a 30-minute estimate. The optimiser calculates capacity for each investigator independently. It reserves a share of slots for aged cases where available and ranks the remaining cases using combined exposure and priority. FIFO, exposure-only and priority-only queues provide comparison baselines.

## Running and debugging

- Run `npm test` to isolate defects in business logic, persistence, import validation and AI response validation.
- Use `npm run test:browser` for the web workflow from demo sign-in through reporting.
- Use `npm run evaluate` to regenerate the synthetic held-out metrics. Compare by seed and input configuration.
- A 401 indicates that the browser needs a valid session. A 403 can indicate a restricted role or a different request origin.
- For an empty workspace, verify that both the approvals and the provider transactions were committed, then rerun reconciliation.
- If a spreadsheet produces no accepted rows, download the template, check the headers and inspect the rejected-record CSV.
- If the app returns a rule-based summary with live mode requested, check whether the service is enabled and whether the provider response passed validation.

## Interview prompts

For the local evaluation, start with the nominal five-case smoke cohort and read the first and final attempt independently. Follow the source references from the generated summary back to the case. The [AI interview preparation](AI_INTERVIEW_PREPARATION.md) includes 15 practice exercises.

| Question | Explanation |
| --- | --- |
| Why persist raw evidence and reconcile into another table? | A run is a reproducible interpretation of unchanged source rows. Review state and evidence can be traced across runs. |
| Why use integer kobo? | It gives exact addition and comparisons for fractional naira amounts. Monetary ceilings and safe-integer checks bound arithmetic. |
| Why rank fuzzy candidates without assigning them? | Context can indicate promising matches without providing enough proof for financial allocation. |
| What makes an LLM observation safe to display? | The system renders verified facts from validated references and applies strict output validation before rendering provider-selected content. |
| Why compare queue strategies under the same time constraint? | Capacity controls the workload, so exposure covered and case age can be evaluated without confounding staffing. |
| What evidence would support a real-world claim? | Authorised real datasets, independent investigator labels and outcome validation across programmes. |
