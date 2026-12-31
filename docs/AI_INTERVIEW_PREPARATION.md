# Trace AI interview preparation

## Questions to be ready to explain

1. **What is a language model?** It predicts tokens from context. Trace uses the prediction process to rank case evidence and next steps.
2. **What is local inference?** The weights and computation run on a machine the operator controls. The Trace API sends a request to loopback.
3. **What does Ollama do?** It loads a model, runs its inference engine, and exposes tags, model metadata, generation and timing APIs.
4. **Why Qwen2.5 1.5B?** It has an Apache 2.0 licence and a quantised artefact that suits the initial RAM budget. The comparison evaluates the exact installed digest.
5. **What is quantisation?** Lower-precision representation of model weights reduces storage and memory. It can change inference quality.
6. **What is context length?** The maximum token window for a request. Trace bounds it through configuration and limits linked evidence sent.
7. **What is structured output?** Ollama receives a JSON Schema. Trace then parses and checks every permitted field independently.
8. **What is evidence grounding?** The response can select only keys present in the case's evidence catalogue and policy set.
9. **What is retrieval-augmented generation?** A request includes relevant source material retrieved at run time. Trace ranks fictional policy sections using discrepancy categories and flags.
10. **How does reconciliation differ from inference?** The reconciliation engine determines the mismatch from source records. Inference ranks observations and verification options for a human.
11. **Why keep financial arithmetic deterministic?** Integer kobo comparisons are exact and reproducible. A probabilistic token prediction is unnecessary for those calculations.
12. **What is a hallucination?** An unsupported output may sound plausible. Trace rejects invented evidence selections and unsupported output fields.
13. **What makes a claim valid?** The validator checks the selected key and renders the referenced structured source values. Merely mentioning an existing ID is insufficient.
14. **What happens when evidence is missing?** Trace derives gap keys from linked record types and requires the model to include every one.
15. **Why require human review?** Financial decisions need source verification and suitability judgment, including information omitted from the model packet.
16. **What is approximate record matching?** The engine can suggest plausible links from available identifiers and provider context. A human confirms the proposed allocation.
17. **How do precision, recall and F1 differ?** Precision asks how many flagged cases were correct. Recall asks how many expected issues were flagged. F1 is their harmonic mean.
18. **What is candidate recall?** How often the intended approval is present in the set of suggested links. It is not an automatic resolution rate.
19. **First-pass versus final validation?** First-pass uses attempt one. Final validation includes the last attempt after any retry. Fallback is separately counted.
20. **Why hold out cases?** Tuning on the same fixtures overstates generalisation. Trace uses distinct seeds for development and its final cohort.
21. **What remains unmeasured?** Real-world transfer, unaided model arithmetic, reviewer usefulness, and effects on operational or humanitarian outcomes.
22. **How would this scale?** Separate inference workers from HTTP, enforce workspace quotas, add observable queues, and test a production datastore and identity provider.
23. **How is beneficiary data minimised?** Trace sends bounded structured facts and request-local keys, omitting names, source identifiers and complaint prose.
24. **How would you improve the model?** Change one prompt, retrieval option or model on a frozen development set, compare raw failures and time, then hold out new cases.
25. **What changes in production?** Run managed identity, tighten retention and isolation, review operating cost, and require independent case-level verification.

## Exercises

1. Add an inference status field to the API and display it in Settings.
2. Add a reconciliation flag for a distinct source condition.
3. Write a unit test for a reversed transfer.
4. Capture the outgoing request in the localhost fixture server.
5. Add a prompt revision and rerun smoke cases.
6. Inspect one rejected synthetic output.
7. Calculate first-attempt JSON validity from an artificial ledger of attempts.
8. Add a synthetic policy clause and a retrieval test.
9. Compare two anonymous examples with the rubric.
10. Debug a configured port that has no server.
11. Change a transaction date and inspect the cache behaviour.
12. Add an unknown evidence key to a mocked model response.
13. Interrupt a test evaluation and inspect its checkpoint.
14. Reopen SQLite and check an analysis feedback note.
15. Inspect the publicly hosted demo setting without enabling remote inference.

## Solution notes

1. Start at the AI status route and the provider status type.
2. Add a targeted fixture before changing the engine; check amount invariants.
3. Assert both the payment result and the final integer difference.
4. Inspect the redacted input and schema fields in the transport test.
5. Change the version with the prompt, then use smoke or pilot before a holdout.
6. Join a failure to its expected evidence summary and read the raw attempt.
7. Divide cases with parsed first responses by all attempted cases, including timeouts.
8. Update the policy catalogue and verify it appears only for matching synthetic categories.
9. Assign independent scores before reading the separate blinding key.
10. Check the configured loopback URL, service process and selected model tag.
11. A changed evidence fingerprint should force a new generation.
12. The validator should reject it and preserve its first-attempt diagnostic.
13. Resume should skip stored case/arm pairs and reject a changed model or prompt.
14. Find the feedback event linked to its analysis ID.
15. Public demonstration should use a fresh synthetic workspace, disable uploads and keep Ollama off the public network.
