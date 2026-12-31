# Verified project claims

## Implemented capabilities

- Trace reconciles records with deterministic matching and integer kobo. It presents approximate references for human review.
- Trace stores sources, case evidence, analyses and feedback in SQLite. A fingerprint identifies the evidence snapshot for an analysis.
- The Ollama adapter checks loopback and installed model identity, sends a JSON schema, then validates selected facts and recommendations before rendering. Fallbacks have their own label.
- The checkpointed evaluation records raw synthetic attempts and compares accepted local results with a rules baseline.

## Verified evaluations

- The original synthetic reconciliation report measured binary discrepancy F1 of 1.00 and an increase in candidate recall from 41.35% to 100% on 104 tagged links. Those metrics describe reconciliation and approximate matching.
- The local holdout compared rules with genuine Qwen2.5 1.5B Q4_K_M inference on 60 synthetic cases. Ollama ran on CPU. Local inference produced 82 raw responses, with 38 of 60 accepted first pass and all 60 accepted after at most one retry. The median was 9.76 seconds and the P95 was 24.385 seconds. Accepted financial amounts were rendered from verified records. [Local model evaluation report](../evaluation/reports/LIVE_AI_EVALUATION.md)
- The AI-assisted, human-reviewed comparison covered 20 blinded synthetic cases. After unblinding, rules scored 502/700 and the Qwen system scored 512/700. Recorded preference selections were 6/20 and 14/20 respectively. The results describe the two configured systems and do not establish statistical superiority or independent expert validation. [Human evaluation](HUMAN_EVALUATION.md)

## Contributions and limitations

The requester supplied the product brief and initial HTML prototype. OpenAI Codex assisted implementation, documentation and test execution. Review the matching rules, evidence pipeline, output validator and failure metrics before presenting the project. Attribute individual contributions accurately. Field performance, adoption, commercial use and real financial impact remain unverified.
