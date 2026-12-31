# Trace

**Every payment accounted for.**

Trace is a payment reconciliation and investigation decision-support system for humanitarian financial assistance. It helps programme finance teams, nonprofit operations staff and auditors compare approved disbursements with payment-provider records, identify exceptions, and document evidence and decisions. The demonstration uses a fictional cash assistance programme in Nigeria.

![Trace overview with reconciliation metrics and charts](docs/screenshots/overview.png)

Field operations can receive approvals, transfer batches, confirmations and complaints in separate files. A missing or ambiguous record may reflect a retry, a reversed transfer, an authorised instalment or incomplete evidence. Trace calculates and prioritises those differences while preserving the records needed for an investigator to decide what happened.

## Evaluation at a glance

| Evidence | Result |
| --- | --- |
| Synthetic reconciliation | Both exact and approximate modes had binary F1 of 1.00. Candidate recall rose from 41.35% to 100% across 104 tagged links. |
| Frozen local-model holdout | 38/60 responses passed first-pass validation, and all 60 passed after at most one retry. Median latency was 9.76 s and P95 was 24.39 s. |
| Blinded AI-assisted, human-reviewed comparison | Rules scored **502/700 (71.71%)**. Local Qwen with retrieval and validation scored **512/700 (73.14%)**. |
| Separate blinded preference selections | Rules received 6/20 (30%). The Qwen system received 14/20 (70%), including 8 of the 12 cases with equal numerical totals. |

The 20-case review used synthetic records. The Qwen system scored higher on accuracy, clarity, uncertainty and usefulness. Rules scored higher on actionability and completeness, and relevance tied. These are descriptive system-level findings. The experiment does not isolate the effect of the model or establish statistical superiority or field impact. [Human review methodology and full results](docs/HUMAN_EVALUATION.md)

## Run locally

Install Node.js 22.14 or later, then run from the project root.

```sh
npm ci --prefix frontend
npm run build
npm start
```

Open [Trace](http://localhost:8000/) and select **Enter demo**. The demo opens an isolated workspace with 420 synthetic beneficiaries, six payment cycles and a completed reconciliation run. Use the [API reference](http://localhost:8000/api/docs), [OpenAPI definition](http://localhost:8000/api/openapi.json) or [health check](http://localhost:8000/health) when developing.

For containers, use `docker compose up --build`. See [deployment](docs/DEPLOYMENT.md) for SQLite persistence and Render configuration. The application runs without a paid account or AI credentials.

## Demonstrate the workflow

1. Use **Overview** to check approved and net confirmed disbursement, reconciliation rate, unresolved exposure and open cases.
2. In **Data Sources**, upload and commit the training [beneficiaries](data/templates/demo-beneficiaries.csv), [approvals](data/templates/demo-approvals.csv) and [provider transactions](data/templates/demo-transactions.csv), in that order. Review accepted and rejected rows before committing.
3. Run **Reconciliation**, then search **Investigations** for `TRAIN-APPROVAL`. The new cases demonstrate a ₦5,000.25 underpayment and a ₦30,000.00 missing payment.
4. Inspect the approval and provider evidence. Generate a summary, record an investigation note and resolve a case with a reason. Check the updated dashboard and audit entries.
5. Compare staffing options under **Workload planner**. Export CSV, XLSX or print-ready HTML from **Reports**.

More detail is in the [user guide](docs/USER_GUIDE.md). View the [investigation screenshot](docs/screenshots/investigation.png) and [mobile overview](docs/screenshots/mobile.png).

## Architecture

Next.js App Router, React, TypeScript, Tailwind CSS, Recharts and Lucide power the responsive workspace. A Node 22 REST service serves the static export and executes the API on the same origin. SQLite stores validated sources, sessions, run snapshots, cases, actions and audit events. The reconciliation and scoring engines can run independently from the browser and database.

```mermaid
flowchart LR
    F[CSV and XLSX sources] --> V[Validate and import]
    V --> D[(SQLite)]
    D --> R[Deterministic reconciliation in kobo]
    R --> E[Case evidence and policy guidance]
    E --> L[Loopback Ollama or rules]
    L --> C[Validate selections and render verified facts]
    C --> H[Investigator review and audit]
```

Reconciliation allocates uniquely compatible payments, excludes duplicate exports from counted totals, and handles authorised fees, retries, instalments and reversals. Approximate links are suggestions for human confirmation. Outstanding exposure, confirmed payments and verified recoveries are tracked separately.

The assistant sends bounded, redacted case facts and relevant fictional policy sections to Ollama. The model selects evidence and verification steps. Trace validates those selections and renders amounts from stored facts. Investigators can inspect citations, record feedback and determine the outcome. A rejected or unavailable model response falls back to a labelled rule-based summary.

Local inference was explored to avoid usage-based API charges and keep inference data on the operator's machine. It can work offline once installed. The measured Windows CPU worker reached about 1.86 GiB peak working set, and local inference took longer than the rules path. [Local setup](docs/LOCAL_AI_SETUP.md)

![Genuine local model analysis for a synthetic investigation](docs/screenshots/local-ai/assistant-live.png)

| Area | Reference |
| --- | --- |
| Data flow and service boundaries | [Architecture](docs/ARCHITECTURE.md) |
| Workspace scope, relations and constraints | [Database and ER diagram](docs/DATABASE.md) |
| Matching, net payments, retries and exposure | [Reconciliation engine](docs/RECONCILIATION_ENGINE.md) |
| Policy citations, structured outputs and fallback | [AI engine](docs/AI_ENGINE.md) |
| Experiments and methodology | [Evaluation](docs/EVALUATION.md) |
| Authentication and deployment boundaries | [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md) |
| Debugging, trade-offs and interview topics | [Technical walkthrough](docs/TECHNICAL_WALKTHROUGH.md) · [Decision log](docs/DECISION_LOG.md) |

## Reproduce saved results

```sh
npm run data:quick
npm run data:full
npm run review:aggregate
```

The data commands regenerate fictional source data, including the full 10,000-beneficiary, 60,000-approval fixture. The review command aggregates the published blinded-position scores and verified key without model inference. The archived holdout remains frozen. [Artifact manifest](evaluation/manifest.json)

The original held-out synthetic report used seed 41087 and evaluated 9,000 approval and transaction decisions. Exact and approximate modes both had detection F1 of 1.00 at the binary discrepancy level. Top-three intended candidate recall rose from 41.35% to 100.00% across 104 tagged links. All 60 sampled deterministic summaries passed automated amount, reference and missing-evidence checks. The separate local benchmark records the current live inference status. [Local model results](evaluation/reports/LIVE_AI_EVALUATION.md)

Within a 16-hour capacity, the optimised strategy selected 32 cases covering ₦1.30 million of provisional exposure, compared with ₦0.56 million under FIFO, ₦1.60 million under highest exposure first and ₦1.345 million under highest priority first. The optimiser also reserved time for older cases. These are synthetic results and do not measure recovery. See the [generated benchmark report](data/evaluation/latest.json).

## Configuration and tests

For credential-free model inference, use the [local AI setup](docs/LOCAL_AI_SETUP.md) to run a loopback Ollama server. Trace checks the installed model and offers labelled rule-based fallback. The [local evaluation guide](docs/LIVE_AI_EVALUATION.md) covers smoke, pilot, a 60-case holdout, resume and report generation. [Current measured results](evaluation/reports/LIVE_AI_EVALUATION.md)

The frozen live run passed 31/31 missing-evidence checks for accepted outputs and found 0 invalid selections among 191 raw evidence references. These checks measure structured grounding and deterministic rendering. [Measured live results](evaluation/reports/LIVE_AI_EVALUATION.md)

Copy `.env.example` to `.env` if the defaults need changing. Key settings include `TRACE_DB`, `TRACE_DEMO`, `TRACE_DEMO_SIZE`, `TRACE_ACCOUNTS`, `TRACE_ORIGIN` and `TRACE_SECURE_COOKIE`. AI settings include `AI_ENABLED`, `AI_PROVIDER`, `OPENAI_API_KEY` and `OPENAI_MODEL`. For a local provider use `AI_LOCAL_BASE_URL` and `AI_LOCAL_MODEL`. See the environment template and [AI engine notes](docs/AI_ENGINE.md) for the provider conditions.

```sh
npm ci
npm test
npm run build
npm run test:browser
```

The test suite covers accounting edge cases, imports, exports, access controls, audit actions, evidence validation and scheduling capacity. The browser script uses an in-memory API workspace, packaged frontend and Playwright. It can use installed Microsoft Edge on Windows or Chromium provisioned through Playwright.

Release verification covers dependency installation from the lockfiles, 37 automated tests, TypeScript and syntax checks, a production export, desktop and mobile workflows, and a genuine local browser generation. Docker and Linux installation were unavailable on the verification host. [Release checks](docs/RELEASE_VERIFICATION.md)

## Scope and roadmap

The MVP supports one NGN programme per instance and uses SQLite. Private-workspace policy administration, multi-organisation support and managed identity remain future work. A promising hybrid would preserve deterministic safeguards and the rules system's actionability and completeness while using local inference selectively to rank and explain evidence. Field validation on authorised data and an independent reviewer study remain open. [Deployment and demonstration modes](docs/DEPLOYMENT.md)

The project was built with AI-assisted development from the supplied product brief and prototype. The programme, participants, providers and policies in the demonstration are fictional. No deployment, customer relationship or field performance is claimed.
