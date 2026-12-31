# Test your own files

Open the [TRACE public demo](https://trace-reconciliation.onrender.com/) and choose **Test with your own files**. The file sandbox starts empty. **Explore sample data** still opens the separate 420-beneficiary example. End your current demo before opening the other one.

## Download and reconcile

- [Full sample ZIP](https://trace-reconciliation.onrender.com/samples/trace-sample-data.zip) contains the 24-beneficiary data, CSV and XLSX formats, and the five-payment exercise.
- [Five-payment ZIP](https://trace-reconciliation.onrender.com/samples/trace-five-payments.zip) is the quickest way to reproduce a specific underpayment.
- [Data dictionary](../frontend/public/samples/data-dictionary.md) covers required columns, identifiers, payment statuses, dates and units. [Expected results](../frontend/public/samples/expected-results.md) lists the classifications computed by TRACE.

1. In **Data Sources**, import beneficiaries, approved payments, and provider transactions in that order. For each file, select the source type, drop or browse to the file, preview, map any unfamiliar headers, revalidate and confirm. If present, import confirmations and complaints last.
2. Use UTF-8 CSV or a single-sheet XLSX with values and a header row. Format date text as `YYYY-MM-DD` and cycle text as `YYYY-MM`. Amount columns use decimal NGN, with up to two fractional digits. A mapped amount header with `_minor` uses integer kobo.
3. Open **Reconciliation** and run against the imported records. In the five-payment exercise, TRACE records ₦250,000 approved and ₦235,000 confirmed. The ₦15,000 net shortfall is distinct from ₦115,000 in gross absolute discrepancies. The two genuinely separate settled references on Musa's approval create a possible-duplicate case with ₦50,000 excess.
4. In Excel, change transaction `SAMPLE-T2A` from `35000` to `45000`. Select **Provider transactions**, enable **Replace all records of this source type**, preview and confirm the replacement. Run reconciliation again. Case `TRC-A-SAMPLE-A2` now shows a ₦5,000 underpayment.
5. Open the case, inspect the source evidence, generate guidance, record a fictional investigation note and export the report. Select **User profile → End demo and discard changes** to remove the temporary workspace.

When preview reports missing mappings, open **Column mapping**, choose your header for each required field, and revalidate. Correct rejected rows in your source before attempting a replacement. The sandbox keeps up to 1,000 records per source and accepts files up to 2 MB, with up to 40 columns and 8 MB expanded workbook content. It rejects formula cells, macros and external workbook relationships. It expects the TRACE schema or explicit column mappings. General bank statements may require reformatting.

An import, replacement or source deletion clears the workspace's reconciliation results, case notes and decisions. Export before changing sources. The source types are independent. If you change beneficiary or transaction identifiers, review any approvals or supporting files that refer to those identifiers before reconciling again.

## Privacy and retention

Use synthetic or anonymised test data only. Do not upload real beneficiary information, bank account details or confidential financial records. Uploads go over HTTPS to TRACE for validation and reconciliation. The public service uses in-memory SQLite and keeps parsed records in a cookie-scoped workspace for up to one hour. It keeps one pending preview per sandbox, deletes a workspace when you end it and sweeps abandoned expired workspaces each minute. Process restarts clear public workspaces. File uploads are not sent to model providers or analytics services.

The service is capacity-limited. If a workspace or upload limit is reached, wait briefly or try again later. See [deployment](DEPLOYMENT.md#public-demo-on-render) for Render Free behaviour.
