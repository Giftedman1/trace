# Investigation summaries

The summary service receives a minimal set of verified financial facts, source types, case flags, and missing evidence. Where a programme is marked synthetic, a local index ranks synthetic policy sections by matches against the primary discrepancy and related flags. Evidence and policy text remain inspectable in the case workspace.

## Modes

| Mode | When used |
| --- | --- |
| Rule-based evidence summary | The default, and a recovery path after an unavailable or invalid provider response |
| Local AI · Ollama | The configured local model is installed and its structured response passes the application checks |
| Live AI analysis | An administrator explicitly configures the provider, credential and model, and the case belongs to an exclusively synthetic demo workspace |
| Local model analysis | An administrator explicitly configures an OpenAI-compatible local service |

The provider receives request-local evidence labels and a closed list of investigation choices. Its structured response selects the summary focus, observations, hypotheses, and verification steps. The service validates every choice, requires the reconciliation ledger and complete missing-evidence list, then renders the selected observations with the stored amounts and evidence references. An invalid response falls back to rule-based output. Investigators decide which checks to perform and how to resolve the case.

The evidence package excludes original source identifiers, beneficiary identifiers, and complaint free text. A complaint contributes only a request-local label, a candidate source type, and a recorded date. Local policy recommendations identify the document section that supports them.

The default demo needs no key. Configure `AI_ENABLED`, `AI_PROVIDER`, `OPENAI_API_KEY` and `OPENAI_MODEL` only when you intend to make live requests. Committing a manual import disables external AI for that demo workspace. Private workspaces can use the loopback provider or the offline summary. The optional official JavaScript SDK and compatible REST transport expose the same validation boundary.

The default Ollama timeout is 120 seconds per attempt, with at most one corrective or transient retry. Analysis results include the mode, timestamp, latency, prompt version and token counts when supplied by the provider. The cache key includes the evidence fingerprint, workspace, model digest and generation settings. Changed evidence, explicit regeneration and evaluation bypass reuse. See [local setup](LOCAL_AI_SETUP.md) and [evaluation](LIVE_AI_EVALUATION.md).

The provider's contribution is constrained to ranking and selection. This stabilises financial statements and citations while limiting open-ended explanation. Automatic checks verify structure and evidence membership. Specialist review remains necessary to assess whether ranked recommendations are useful. [OpenAI Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs)

## Priority and queue assumptions

The priority score weights absolute unverified exposure at 35%, age at 20%, operational urgency at 20%, evidence availability at 10%, and linked flags at 15%. The score caps exposure at ₦75,000 and case age at 90 days. Category urgency uses illustrative lookup values. Evidence availability is the share of approval, transaction, confirmation and complaint evidence types present. The engine exposes the contribution of each input. The weights describe review urgency and have no empirical validation.

For an equal per-case effort estimate, each case consumes one capacity slot. Capacity is calculated per investigator. The optimiser reserves up to 20% of slots, rounded up, for cases open at least 30 days. It fills the remaining slots by the highest combined utility from priority and exposure. The user supplies the common effort estimate, so the algorithm does not predict individual case duration.
