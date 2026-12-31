# Release verification

Release preparation preserved the evaluated reconciliation, prompt, retrieval, rendering and validation code. Changes cover presentation, packaging, score aggregation and documentation. The historical inference and review artifacts were read without running a new evaluation.

| Command or check | Result |
| --- | --- |
| `npm ci` and `npm ci --prefix frontend` | Passed in a fresh Windows copy using existing npm caches and the lockfiles. |
| `npm test` | 37 passed, 0 failed. Covers import, reconciliation, roles, persistence, audit, evidence validation, retries and queue capacity. |
| `npm run lint` | JavaScript syntax checks passed. |
| `npm --prefix frontend run check` | TypeScript check passed. |
| `npm run build` | Production static export passed in the clean install. |
| Clean startup | Fresh SQLite, live HTTP frontend, demo entry and rule-only configuration verified. |
| `npm run test:browser -- --screenshots --ai-screenshots` | Desktop at 1440 px and mobile at 390 px passed. Covers CSV import, reconciliation, case evidence, feedback, resolution, updated totals, export, audit and evaluation. |
| Unavailable provider smoke test | A closed loopback endpoint produced the explicit unavailable-provider message and a rule-based summary. |
| `npm run ai:check` and `npm run test:live-browser -- --screenshots` | Verified Ollama 0.40.26 and the installed Qwen2.5 model digest. A fresh synthetic demonstration case passed live validation in 21.1 s. This smoke result is separate from the frozen holdout. |
| `npm run review:aggregate` | Scores, preferences and tie counts matched the independently verified completed workbook. |

The host ran Windows 11 x64 and Node.js 22.23.3. The release uses Node 22.14 or later. Docker and Linux were unavailable locally. The Dockerfile and CI workflow are provided for those environments. The application has a synthetic public-demo configuration with private sign-in, uploads and live inference disabled. No hosted application was commissioned.

Public files exclude local databases, credentials, build outputs, model weights, the original completed reviewer workbook and raw comments. The [manifest](../evaluation/manifest.json) identifies the frozen artifacts, public score export and the private source checksum. The separately named unblinded workbook, PDF and ZIP were unavailable in the searched local folders. The completed scoring workbook and original key were sufficient to verify and reproduce the comparison.
