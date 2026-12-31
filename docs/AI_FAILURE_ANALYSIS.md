# Investigation analysis failures

Trace distinguishes transport failure, malformed JSON, unsupported model selections and missing human review. A retry can provide a concise correction instruction. The next failure produces a labelled rule-based summary and preserves the attempt metadata. Only synthetic benchmark files retain raw model output.

See [recorded failures](../evaluation/reports/ERROR_ANALYSIS.md) and [synthetic raw attempts](../evaluation/results/validation-failures.json). Test fixtures exercise recovery paths and do not establish model behaviour.

The v1 development pilot accepted all 12 outputs structurally. Three cases with retrieved policies, including underpayment, pending settlement and possible duplicate, returned only generic verification steps. The pending-settlement output also omitted a linked provider transaction. Prompt v2 asks the model to rank applicable policies and cite a linked transaction when available. Validation now requires at least one linked transaction citation and at least one offered policy selection when those inputs exist.

On the same 12 development cases, v2 accepted seven first attempts and all 12 final attempts. Five cases required a retry, compared with zero under v1's looser criteria. Accepted median latency was 12.66 seconds under v2 and 9.43 seconds under v1. The v2 failures included a duplicate ledger key and selection of the ledger alone when provider records were available. The stricter output improved evidence coverage in this development sample and increased latency. These figures do not show an improvement in investigator usefulness.

In the 60-case v2 holdout, 22 first responses parsed as JSON but failed validation. Seventeen omitted a linked provider transaction, three omitted offered policy guidance, and two failed the selection constraints. All 22 passed after one retry. The 82 raw responses contained 191 selected evidence keys, all of which existed in their case catalogues. That check measures key membership. It does not measure whether the raw model would produce unsupported text under a less constrained schema.

The holdout checkpoint was interrupted by a Windows file replacement error after 15 completed cases. A bounded retry was added and the run resumed from its saved case and model identity. The final results contain 60 unique cases.

1. Check whether model discovery confirms a local, explicitly tagged model.
2. Check response duration, timeouts, output length, and the provider error.
3. Compare raw synthetic output with the schema and verified case evidence.
4. Change one prompt or configuration choice on the development cohort. Preserve both results and freeze the settings before the holdout.
5. Collect human feedback for valid responses that remain unhelpful.
