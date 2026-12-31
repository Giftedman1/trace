# Demonstrate Trace's AI features

1. Open [Trace](http://localhost:8000/), enter the synthetic demo and select **Settings → Test Connection**.
2. Open an underpayment, pending-settlement or ambiguous-reference case. Review the verified amounts and linked evidence.
3. Select **Generate summary** in **AI Investigation Assistant**. Check the local model badge, timestamp and duration, then inspect cited evidence and policy text.
4. Save a correction or feedback note. It is linked to the stored analysis ID and audited.
5. Open AI Evaluation for measured results and clearly dated historical examples. A missing or partial run is labelled accordingly.
6. To demonstrate fallback, start Trace with `AI_ENABLED=false` and generate a rule-based summary. The case workflow stays usable.

Use `npm run ai:smoke` for five reproducible local examples. The [user guide](USER_GUIDE.md) covers the optional CSV import exercise.
