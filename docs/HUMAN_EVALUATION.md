# Blinded investigation review

The completed review used 20 synthetic cases from the frozen 60-case holdout. Each case presented two anonymised responses in an order assigned by a pseudo-random draw using seed 63890. The AI-assisted, human-reviewed process produced 280 criterion scores, 20 separate preference selections and 20 reviewer comments. This was a descriptive portfolio evaluation with no independent expert panel or multiple-reviewer agreement measurement.

System A used deterministic rules and no model inference. System C used Qwen2.5 1.5B Q4_K_M on local Ollama 0.40.26 with prompt `trace-investigation-ollama-v2`, policy retrieval, structured selection and validation. Both arms rendered financial statements from the same verified case values. The comparison covers the complete systems, including retrieval, validation and presentation.

| Criterion | A · Rules | C · Local Qwen |
| --- | ---: | ---: |
| Accuracy | 62% | 68% |
| Clarity | 76% | 77% |
| Relevance | 77% | 77% |
| Actionability | 81% | 76% |
| Uncertainty | 62% | 68% |
| Completeness | 82% | 80% |
| Usefulness | 62% | 66% |
| Overall | 502/700 (71.71%) | 512/700 (73.14%) |
| Preferred response | 6/20 (30%) | 14/20 (70%) |

A criterion has 100 possible points per system (20 cases × 5 points). The overall percentage divides the sum across seven criteria by 700. Comparing the sum of the seven ratings within each case, A scored higher in 2 cases, C in 6 cases and 12 tied. C was preferred in 8 of those 12 ties. The preference selections measure a separate judgement from numerical accuracy or the total score.

C scored higher for accuracy, clarity, uncertainty and usefulness. A scored higher for actionability and completeness, and relevance tied. The overall difference was 10 of 700 points. The synthetic sample and review design do not establish statistical superiority or production impact. A future hybrid could keep deterministic accounting, evidence coverage and practical next steps while giving a local model a limited role in ranking and explanation.

## Verification and reproduction

The completed scored workbook matched the original workbook on all case IDs, categories, financial facts and 40 response cells. The original key, its CSV export, the saved holdout checkpoint and the seeded position logic agreed on all 20 assignments. In the completed workbook, preference labels “Response A” and “Response B” refer to the first and second blinded columns. They are separate from the unblinded system codes.

```sh
npm run review:aggregate
```

The command verifies the mapping and stored responses and computes the results from the [scores in blinded order](../evaluation/human-review/scores.csv). Run it with `-- --workbook <path>` to check the published scores against the approved source workbook. Raw workbook metadata and reviewer comments are kept outside the public release. The public data preserves every numerical score and preference plus one comment-presence flag per case. Aggregation performs no inference and does not overwrite the frozen evaluation. [Artifact manifest](../evaluation/manifest.json)
