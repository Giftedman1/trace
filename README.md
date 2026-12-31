# TRACE

**AI-assisted payment reconciliation and financial investigation for humanitarian programmes**

TRACE helps programme finance teams reconcile approved assistance with payment-provider records, investigate discrepancies and document decisions. It combines deterministic reconciliation, local language model inference, policy retrieval and human oversight in one workspace.

[![Verification](https://github.com/Giftedman1/trace/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/Giftedman1/trace/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/Giftedman1/trace)](https://github.com/Giftedman1/trace/releases/latest)
[![Local inference with Ollama](https://img.shields.io/badge/local%20inference-Ollama-236851)](docs/LOCAL_AI_SETUP.md)

[Live Demo](https://trace-reconciliation.onrender.com/) · [Watch Demo](#watch-demo) · [Architecture](#architecture) · [Evaluation](#evaluation-results) · [Documentation](#documentation) · [Getting Started](#getting-started)

[Download Sample Data](https://trace-reconciliation.onrender.com/samples/trace-sample-data.zip) · [Test Your Own Files](docs/PUBLIC_SANDBOX.md) · [AI Investigation Guide](docs/BROWSER_AI.md)

## Watch demo

[![TRACE product demonstration showing the synthetic financial overview](docs/media/trace-demo-thumbnail.png)](https://github.com/Giftedman1/trace/releases/download/v1.0.2/trace-demo.mp4)

[Watch the three-minute product demonstration](https://github.com/Giftedman1/trace/releases/download/v1.0.2/trace-demo.mp4). This captioned MP4 is a GitHub Release download. [Transcript and recording steps](docs/PRODUCT_DEMO.md)

## The problem

Approvals, settlements and complaints can arrive in separate spreadsheets. A missing row can represent an unpaid beneficiary or an incomplete export. A repeated transfer reference might be a duplicated row, while two separate transactions could be an authorised instalment or a successful retry after failure. Reversals add another check before a payment can be counted.

A provider success flag can coexist with a later reversal or a beneficiary complaint. Matching totals can also conceal individual shortages and overpayments that offset each other. Programme teams need case-level evidence before they estimate outstanding exposure or decide what action to take.

## What TRACE does

| Capability | Operational use |
| --- | --- |
| Ingestion and validation | Preview and map CSV or XLSX fields, inspect warnings and rejections, and confirm batch imports. Duplicate source records are checked. |
| Reconciliation | Calculate expected and confirmed amounts in integer kobo. Handle supported retries, reversals, fees, duplicate exports and authorised instalments. |
| Exceptions and matching | Flag missing, short, excess, pending and ambiguous payments. Suggest approximate approval links for human review. |
| Investigation workspace | Prioritise cases by exposure, age and other factors. Inspect linked approvals, transactions, confirmations and complaints. |
| Local AI assistance | Rank case observations and verification options using the available policy sections. Validate selections before rendering the summary. |
| Review and audit | Assign cases, record notes or recoveries, change status and retain a history of actions. |
| Reporting and workload | Compare queue strategies for available reviewer hours and export filtered reports to CSV, XLSX or print-ready HTML. |

### Demonstration environment

TRACE uses synthetic data to demonstrate realistic humanitarian payment reconciliation and investigation workflows without exposing sensitive beneficiary information.

The demo includes **420 synthetic beneficiaries across six payment cycles**. Separate evaluations used **60 live local-model cases** and **20 blinded synthetic cases**, with **40 reviewed responses and 280 criterion ratings** in the latter.

Open the [live demo](https://trace-reconciliation.onrender.com/) and select **Explore sample data** for the preloaded programme or **Test with your own files** for an empty CSV/XLSX sandbox. Case-specific rules are always available. On a supported WebGPU device, you can opt into fresh browser-local Qwen inference. The first visit after inactivity may take about a minute. [Hosted behaviour and restrictions](docs/DEPLOYMENT.md#public-demo-on-render)

### Walk through an investigation

Start with **Overview**, navigate to **Data Sources** to preview a batch, and run **Reconciliation**. Use **Investigations** to select an exception and compare the recorded difference with the original evidence. Record the next action, then check **Audit Log** or export a report.

<details>
<summary>See the reconciliation, investigation and reporting screens</summary>

![Reconciliation history and exception counts](docs/screenshots/reconciliation.png)

A reconciliation run refreshes matches and exceptions while preserving case review history.

![Filterable investigation queue](docs/screenshots/investigation-queue.png)

The queue brings category, priority, exposure and review status together.

![Investigation with verified payment amounts and linked evidence](docs/screenshots/investigation.png)

A reviewer can open the approval and provider records behind a financial difference.

![Recorded investigator feedback](docs/screenshots/human-review.png)

Feedback on an assessment is linked to its analysis record. The audit log captures review actions.

![Reports and export controls](docs/screenshots/reporting.png)

Report filters and export controls support a documented handoff.

</details>

## Applied AI

TRACE sends a bounded set of case facts and relevant fictional policy sections to **Qwen2.5 1.5B Q4_K_M** through loopback Ollama. The request omits beneficiary names, original record identifiers, free-text complaints and investigator notes. The model selects and ranks allowed evidence and recommendations in structured JSON. Server checks require valid references, missing-evidence disclosure and human review. The ledger supplies the displayed amounts and other verified facts.

![A genuine Qwen response in the investigation workspace](docs/screenshots/local-ai/assistant-live.png)

The model can help a reviewer decide what to verify next. The deterministic engine owns reconciliation, and the reviewer owns the decision. An unavailable model or rejected response produces a labelled rules summary. Cached and historical analyses are identified separately.

Local inference was explored to avoid external usage charges, control where inference runs, and support offline operation after installation. The Windows CPU run used about **1.86 GiB** peak worker working set and had **9.76 s** median accepted response latency. Small models still require memory, electricity, tooling and operating safeguards. [AI engine](docs/AI_ENGINE.md) · [Local setup](docs/LOCAL_AI_SETUP.md)

## Architecture

```mermaid
flowchart LR
    Files["CSV and XLSX sources"] --> Import["Validate and import"]
    Browser["Next.js workspace"] --> API["Node.js API"]
    API --> Import
    Import --> DB[("SQLite")]
    DB --> Match["Deterministic reconciliation"]
    Match --> Cases["Exceptions and case evidence"]
    Cases --> Policy["Relevant programme policies"]
    Policy --> Ollama["Local Ollama inference"]
    Ollama --> Verify["Validate selections"]
    Verify -->|Accepted| Review["Investigator review"]
    Cases --> Rules["Rule-based summary"]
    Verify -->|Rejected or unavailable| Rules
    Rules --> Review
    Review --> Audit["Case actions and audit history"]
    Audit --> DB
    API --> Review
```

### Engineering decisions

- **Integer kobo** keeps amounts exact and reproducible. Current workflows use NGN.
- **Exact and approximate matching** separate confident source links from suggestions that require review. Ambiguity can still create additional investigation work.
- **Policy retrieval and bounded output** keep guidance connected to the case. The selectable schema reduces unsupported claims while limiting how freely the model can explain unusual cases.
- **Fallback and persistent review history** let investigators continue when inference fails. SQLite keeps the demo easy to start and suits a single-instance design.
- **Human authority** keeps notes, evidence requests, resolutions and payment interpretations with the investigator. TRACE distinguishes provisional exposure from verified recoveries.

[Architecture and data flow](docs/ARCHITECTURE.md) · [Reconciliation rules](docs/RECONCILIATION_ENGINE.md) · [Database](docs/DATABASE.md)

## Evaluation results

### 1. Reconciliation on synthetic records

Exact and approximate modes both achieved **binary F1 of 1.00** on the tested simulator holdout. Candidate recall rose from **41.35% to 100%** across **104 tagged links**. F1 measures discrepancy detection on those constructed cases. Candidate recall measures how often the intended approval appeared among suggestions. [Reconciliation methodology](docs/EVALUATION.md)

### 2. Frozen live-model holdout

| Measure | Result |
| --- | ---: |
| Cases | 60 |
| Accepted on first attempt | 38/60 |
| Accepted after at most one retry | 60/60 |
| Retries | 22 |
| Evidence gaps identified in accepted outputs | 31/31 |
| Invalid evidence references in raw attempts | 0/191 |
| Median / P95 accepted latency | 9.76 s / 24.39 s |
| External inference charges | $0 |

Acceptance means the output passed TRACE's structured selection and evidence checks. The deterministic renderer supplied the amounts. Investigative accuracy in the field remains unmeasured. [Frozen report and reproduction guide](docs/LIVE_AI_EVALUATION.md)

### 3. Blinded investigation comparison

The **AI-assisted, human-reviewed** comparison evaluated two saved responses per case for **20 synthetic cases**. The Qwen arm included retrieval and validation, so the study compares the two configured systems.

| Criterion | Deterministic baseline | Local Qwen system |
| --- | ---: | ---: |
| Accuracy | 62% | 68% |
| Clarity | 76% | 77% |
| Relevance | 77% | 77% |
| Actionability | 81% | 76% |
| Uncertainty | 62% | 68% |
| Completeness | 82% | 80% |
| Usefulness | 62% | 66% |
| **Overall** | **502/700 (71.71%)** | **512/700 (73.14%)** |
| **Separate preference selection** | **6/20 (30%)** | **14/20 (70%)** |

Local Qwen scored higher in 6 cases, rules in 2, and 12 case totals tied. Qwen was preferred in 8 of the 12 ties. Qwen scored higher on accuracy, clarity, uncertainty and usefulness, while rules scored higher on actionability and completeness. A future hybrid could preserve the baseline's procedural coverage while selectively using model ranking. This descriptive sample does not establish statistical superiority or humanitarian impact. [Human review methodology and score definitions](docs/HUMAN_EVALUATION.md)

## Responsible use

TRACE minimises model inputs, checks evidence and policy references, renders verified facts deterministically, and records investigator decisions. These controls support traceability without removing the need for data governance, access control or independent verification. Use the fictional demonstration data for the public workflow. [Security considerations](docs/SECURITY.md) · [AI limitations](docs/AI_LIMITATIONS.md)

## Technology stack

| Layer | Implementation |
| --- | --- |
| Frontend | Next.js App Router, React, TypeScript, Tailwind CSS, Recharts, Lucide |
| Backend | Node.js 22, same-origin HTTP API, CSV and XLSX validation and exports |
| Database | SQLite via `node:sqlite` |
| Reconciliation | Deterministic JavaScript rules, exact identifiers and reviewable approximate suggestions |
| AI | Native Ollama loopback adapter, Qwen2.5 1.5B Q4_K_M, synthetic policy retrieval and schema validation |
| Testing and CI | Node test runner, TypeScript, Playwright, GitHub Actions |
| Deployment | Local Node process or Docker Compose, with an optional synthetic-only public demo configuration |

## Getting started

Install **Node.js 22.14 or later** and npm.

```sh
git clone https://github.com/Giftedman1/trace.git
cd trace
npm ci
npm ci --prefix frontend
npm run build
npm start
```

Open [localhost:8000](http://localhost:8000/) and select **Enter demo**. The local API reference is at [localhost:8000/api/docs](http://localhost:8000/api/docs). Defaults start a loopback instance with a synthetic demo and rule-based summaries. To change settings, copy `.env.example` to `.env`.

For Docker, run `docker compose up --build`. The provided Compose service binds the demo to loopback. Docker packaging is documented separately from the verified local Node and Linux CI paths. [Deployment guide](docs/DEPLOYMENT.md)

For optional local AI, install Ollama, serve it on `127.0.0.1:11434` with `OLLAMA_NO_CLOUD=1`, and run `ollama pull qwen2.5:1.5b`. Set `AI_ENABLED=true`, `AI_PROVIDER=ollama`, `AI_MODEL=qwen2.5:1.5b` and `AI_ALLOW_CLOUD=false` in `.env`, then run `npm run ai:check` and restart TRACE. [Platform-specific setup](docs/LOCAL_AI_SETUP.md)

### Testing and reproducibility

```sh
npm test
npm run lint
npm --prefix frontend run check
npm exec -- playwright-core install chromium
npm run test:browser
npm run review:aggregate
```

The browser suite exercises import, reconciliation, evidence inspection, feedback, review actions, reporting and the audit log. The aggregation command verifies the saved case mapping and reproduces the public human-review scores without inference. Use the [artifact manifest](evaluation/manifest.json) to inspect the frozen evaluation. New model runs are separate experiments. The public release excludes the original private scored workbook and raw reviewer comments.

## Documentation

| Topic | Guides |
| --- | --- |
| Operating TRACE | [User guide](docs/USER_GUIDE.md) · [File sandbox](docs/PUBLIC_SANDBOX.md) · [Browser AI](docs/BROWSER_AI.md) · [Product demo](docs/PRODUCT_DEMO.md) |
| Implementation | [Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [Reconciliation](docs/RECONCILIATION_ENGINE.md) · [Technical walkthrough](docs/TECHNICAL_WALKTHROUGH.md) · [Decision log](docs/DECISION_LOG.md) |
| Local AI | [Setup](docs/LOCAL_AI_SETUP.md) · [AI engine](docs/AI_ENGINE.md) · [Failure analysis](docs/AI_FAILURE_ANALYSIS.md) · [Limitations](docs/AI_LIMITATIONS.md) |
| Evaluation | [Reconciliation experiments](docs/EVALUATION.md) · [Live model](docs/LIVE_AI_EVALUATION.md) · [Blinded review](docs/HUMAN_EVALUATION.md) · [Verified claims](docs/VERIFIED_PROJECT_CLAIMS.md) |
| Release and deployment | [Release verification](docs/RELEASE_VERIFICATION.md) · [Deployment](docs/DEPLOYMENT.md) · [Security](docs/SECURITY.md) |

## Limitations and roadmap

TRACE currently supports one programme per instance, NGN payments and SQLite. Local inference has hardware and latency constraints. The blinded review used a small synthetic sample with limited independent reviewer validation. Future work includes multi-organisation support, managed identity, improvements to evidence and review workflows, independent evaluation on fresh holdout cases, and field validation.
