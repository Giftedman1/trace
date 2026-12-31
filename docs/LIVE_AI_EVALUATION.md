# Reproduce the local-model evaluation

The published 60-case holdout checkpoint is frozen. Use the stored [live report](../evaluation/reports/LIVE_AI_EVALUATION.md) to inspect inference metrics and the [human comparison](HUMAN_EVALUATION.md) for the subsequent 20-case review. The commands below document how a separate experiment would be run. `npm run review:aggregate` reproduces the completed human-review comparison without inference.

Run these commands from the project directory after [local AI setup](LOCAL_AI_SETUP.md).

```powershell
npm run ai:check
npm run ai:smoke
npm run ai:pilot
npm run ai:evaluate
npm run ai:report
```

Smoke, pilot and holdout use distinct synthetic seeds and include 5, 12 and 60 cases respectively. The holdout rotates across discrepancy and legitimate-payment strata using category quotas and source attributes. Ground-truth labels never enter the inference payload.

System A uses deterministic rules. System C asks Ollama to select and rank evidence and recommendations with synthetic policies, then validates and renders the answer server-side. Both see the same case facts. Optional System B uses the same parser and validator with policy retrieval omitted. Include it with `npm run ai:evaluate -- --with-b`.

The evaluator writes completed arms and raw attempts per case. `npm run ai:evaluate:resume` resumes an incomplete holdout when model digest, runtime, settings, prompt version and fixture manifest match. It skips completed case/arm pairs. On Windows, the evaluator uses a bounded retry when replacing a checkpoint is temporarily blocked. Reporting selects the latest completed holdout, a partial holdout when applicable, or the 60-case rules baseline when there are no live cases.

See [measured results](../evaluation/reports/LIVE_AI_EVALUATION.md), [metric denominators](../evaluation/results/baseline-comparison.json) and [raw synthetic failures](../evaluation/results/validation-failures.json). Saved runs live in `evaluation/results/runs`. JSON parsing, semantic acceptance and delivered output are separate measures. Fallbacks do not count as model successes. Financial checks assess deterministic rendering of amounts and do not evaluate an unaided model's arithmetic.

End-to-end latency includes validation and retries. Native model timings provide loading and token throughput where available. System free RAM readings are checkpoint samples, while the native warm-up can report model memory and placement. Neither measures peak resident memory during generation. External inference charges are zero. Electricity and hardware costs are outside the experiment.

A separate [Windows observation](../evaluation/results/host-observation.json) captured per-process working-set peaks while the holdout ran. The CPU runner reported a peak working set of about 1.86 GiB. Ollama's model accounting separately reported about 1.09 GiB in RAM and zero allocated VRAM. These values use different measurement scopes.

The completed run evaluated Systems A and C. System B remains available through the optional command and was not run in this comparison. The captured benchmark artifacts include a 20-pair blinded workbook with no reviewer scores. The holdout compared constrained analytical assistance, and the rules baseline delivered the same rendered financial, citation and missing-evidence accuracy with much lower latency. Independent review is needed to measure whether model selection adds enough value to justify that latency.
