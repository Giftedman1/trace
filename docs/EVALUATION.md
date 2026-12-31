# Synthetic evaluation

The frozen benchmarks below cover deterministic reconciliation and automated checks. The [live model evaluation](LIVE_AI_EVALUATION.md) covers genuine local inference on 60 synthetic cases. The subsequent [blinded human evaluation](HUMAN_EVALUATION.md) covers an AI-assisted, human-reviewed comparison on 20 saved pairs, followed by unblinding and aggregation. Each uses distinct measures.

The experiments below are the original rules and reconciliation baseline. Genuine local model runs are reported separately in the [live evaluation guide](LIVE_AI_EVALUATION.md) and [measured local results](../evaluation/reports/LIVE_AI_EVALUATION.md).

The evaluation asks how exact reconciliation, approximate suggestions, grounded summaries and queue policies change results on a fixed synthetic holdout. Run `node scripts/evaluate.mjs` from the repository root to regenerate `data/evaluation/latest.json`. The fixed seed is `41087`, distinct from the demonstration seed `7406`. The sample includes 725 beneficiaries, six cycles, 4,350 approvals and 4,650 provider records. The configured anomaly probability is 11%. Timing varies by machine.

The evaluation projects ground truth out of the generation result before calling reconciliation. It joins labels to predictions afterward. Binary discrepancy evaluation marks any non-matched category as detected. Its 9,000 labeled units are approvals and provider transactions. Transaction-level predictions describe unallocated transactions, while linked records contribute to their approval outcome.

## Experiments A and B

| Measure | Exact reconciliation | Approximate suggestions enabled |
| --- | ---: | ---: |
| Binary detection precision | 100% | 100% |
| Binary detection recall | 100% | 100% |
| Binary detection F1 | 100% | 100% |
| True positives / true negatives | 584 / 8,416 | 584 / 8,416 |
| False positives / false negatives | 0 / 0 | 0 / 0 |
| Candidate recall, 104 intended links | 41.35% | 100% |
| Top-1 and top-3 candidate accuracy | 41.35% | 100% |
| Candidate lists with several options | 0% | 77.88% |
| Automatic matches requiring review | 0 | 0 |

Exact mode retains reference-only candidates. Approximate mode recovered the intended link for all 104 deliberately corrupted reference scenarios in the holdout. It also changed the primary classification for 61 transaction records from `UNAPPROVED_TRANSACTION` to the expected `AMBIGUOUS_MATCH`. See the JSON report for the full confusion matrix and per-category statistics. The exact mode already flagged those 61 as discrepancies, so the binary score is identical.

## Experiment C

**Live AI evaluation has not been run.** The script exercises 60 deterministic summaries with automatic checks. All 60 reproduced the two stored amounts, used references from the linked case, and listed the expected number of evidence gaps. These checks measure output consistency. They do not measure investigator judgement, identify unsupported prose through human review, or establish LLM performance. API cost was unavailable. The machine-specific latency figures are in the JSON report.

## Experiment D

Two investigators each have eight hours and a common estimated duration of 30 minutes per case. Each strategy selects 32 cases within the 960-minute budget. The optimised queue reserves seven slots for aged cases.

| Strategy | Unverified exposure reviewed | Average age at selection | Time utilisation |
| --- | ---: | ---: | ---: |
| Optimised queue | ₦1,300,000 | 133.9 days | 100% |
| First in, first out | ₦560,000 | 177.0 days | 100% |
| Highest exposure first | ₦1,600,000 | 106.7 days | 100% |
| Highest priority first | ₦1,345,000 | 133.8 days | 100% |

The optimised queue trades some exposure coverage for reserved capacity. Exposure measures the discrepancies included in review. The experiment does not measure actual recovery or time-to-resolution.

## Limits

The simulator uses prescribed anomalies and classes that overlap with the deterministic reconciliation logic. Holding out the seed changes which beneficiaries and cycles receive each anomaly while preserving the generator's patterns. The results do not establish accuracy under independent provider schemas, unknown anomalies, or field operations. Future evaluation needs authorised real-world data, independent labels from investigators, sensitivity analysis, and review of AI usefulness and unsupported claims.
