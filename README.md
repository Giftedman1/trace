# TRACE

**AI-assisted payment reconciliation and financial investigation for humanitarian programmes**

TRACE helps programme finance teams reconcile approved assistance with payment-provider records, investigate discrepancies and document decisions. It combines deterministic reconciliation, local language model inference, policy retrieval and human oversight in one workspace.

[![Verification](https://github.com/Giftedman1/trace/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/Giftedman1/trace/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/Giftedman1/trace)](https://github.com/Giftedman1/trace/releases/latest)
[![Local inference with Ollama](https://img.shields.io/badge/local%20inference-Ollama-236851)](docs/LOCAL_AI_SETUP.md)

[Live Demo](https://trace-reconciliation.onrender.com/) · [Walkthrough](#try-a-payment-investigation) · [Watch Demo](#watch-demo) · [Architecture](#architecture) · [Evaluation](#evaluation-results) · [Documentation](#documentation) · [Getting Started](#getting-started)

[Download Sample Data](https://trace-reconciliation.onrender.com/samples/trace-sample-data.zip) · [Test Your Own Files](docs/PUBLIC_SANDBOX.md) · [AI Investigation Guide](docs/BROWSER_AI.md)

## Try a payment investigation

TRACE uses synthetic data to demonstrate realistic humanitarian payment reconciliation and investigation workflows without exposing sensitive beneficiary information. [Open TRACE](https://trace-reconciliation.onrender.com/) and choose **Explore sample data** to browse 420 synthetic beneficiaries across six payment cycles. The free host may take about a minute to wake after inactivity.

To see how a spreadsheet edit changes a reconciliation, [download the five-payment exercise](https://trace-reconciliation.onrender.com/samples/trace-five-payments.zip) and choose **Test with your own files** to start an empty workspace.

1. In **Data Sources**, preview and confirm the beneficiary, approved-payment and provider-transaction files in that order. Use either CSV or XLSX.
2. Select **Run reconciliation**, then open `TRC-A-SAMPLE-A2` in **Investigations**. Fatima's record shows ₦50,000 approved and ₦35,000 confirmed, leaving a ₦15,000 shortfall.
3. Change `transaction_amount` for `SAMPLE-T2A` from `35000` to `45000`. Preview the edited file with **Replace all records of this source type** selected, confirm the replacement and rerun. The shortfall drops to **₦5,000**. Source changes clear prior case work in the file sandbox, so export any notes or decisions you need before replacing a source.
4. Inspect the provider evidence, generate a rules summary or try browser AI on a compatible device, then record a fictional note and check **Audit Log** or export the case.

Use synthetic or anonymised test data. Uploads travel over HTTPS to an isolated, in-memory server workspace. Sessions expire after one hour. Choose **End demo and discard changes** to delete the workspace sooner. [Sandbox guide](docs/PUBLIC_SANDBOX.md) · [Hosted behaviour and limits](docs/DEPLOYMENT.md#public-demo-on-render)

## Watch demo

[![TRACE product demonstration showing the synthetic financial overview](docs/media/trace-demo-thumbnail.png)](https://github.com/Giftedman1/trace/releases/download/v1.0.2/trace-demo.mp4)

[Download the captioned 2:52 product demo (MP4)](https://github.com/Giftedman1/trace/releases/download/v1.0.2/trace-demo.mp4). The recording shows live inference through local Ollama. [Transcript and recording steps](docs/PRODUCT_DEMO.md)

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

<details>
<summary>See the reconciliation, investigation and reporting screens</summary>

![Reconciliation history and exception counts](docs/screenshots/reconciliation.png)

A reconciliation rerun refreshes matches and exceptions. Stable case references retain their review history when the underlying source batches have not changed.

![Filterable investigation queue](docs/screenshots/investigation-queue.png)

The queue brings category, priority, exposure and review status together.

![Investigation with verified payment amounts and linked evidence](docs/screenshots/investigation.png)

A reviewer can open the approval and provider records behind a financial difference.

![Recorded investigator feedback](docs/screenshots/human-review.png)

Feedback on a saved assessment links to its analysis record. Browser AI results are temporary, so record verified findings in a case note if you want them in the audit trail.

![Reports and export controls](docs/screenshots/reporting.png)

Report filters and export controls support a documented handoff.

</details>

## Applied AI

TRACE constructs a bounded set of case facts and verification options. It omits beneficiary names, original record identifiers, free-text complaints and investigator notes from the model input. The model ranks allowed evidence and recommendations in structured JSON. TRACE validates the selections against the current case, requires missing-evidence disclosure and human review, and renders monetary facts from the reconciled records. Eligible sample cases can include fictional programme policy. Uploaded sandbox cases use their own evidence and generic verification steps.

| Mode | Where it runs |
| --- | --- |
| **Browser AI** | The public demo runs `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` on the visitor's device through WebLLM 0.2.84 in a Web Worker. **Generate AI investigation** prompts for the roughly 880 MB first download. It needs WebGPU with `shader-f16`. The asset hosts serve static model files, and only structured selections return to the TRACE API for validation. [Browser requirements, caching and test results](docs/BROWSER_AI.md) |
| **Local Ollama** | The optional local installation runs **Qwen2.5 1.5B Q4_K_M** through a loopback Ollama service. TRACE labels cached local results. [AI engine](docs/AI_ENGINE.md) · [Local setup](docs/LOCAL_AI_SETUP.md) |
| **Rules and recorded examples** | **Generate rules summary** remains available when inference is unavailable or its output fails validation. **AI Evaluation** shows labelled examples saved from the Ollama holdout. |

![A live local Ollama response in the investigation workspace](docs/screenshots/local-ai/assistant-live.png)

On-device inference avoids usage-based inference charges and lets users control where processing runs. Local Ollama supports offline use after installation. The measured Ollama worker reached about **1.86 GiB** peak working set on Windows CPU. Both runtimes have hardware and latency constraints.

## Architecture

```mermaid
flowchart LR
    Browser["Next.js workspace"] -->|CSV or XLSX upload| API["Same-origin Node.js API"]
    API --> Import["Validate and import"] --> DB[("SQLite workspace")]
    DB --> Match["Deterministic reconciliation in kobo"]
    Match --> Cases["Exceptions and case evidence"]
    Cases --> Input["Bounded facts and eligible policy"]
    Input -->|Public demo| WebGPU["Browser worker with WebLLM and WebGPU"]
    Input -->|Local installation| Ollama["Loopback Ollama"]
    WebGPU -->|Structured selections| Verify["TRACE validates and renders"]
    Ollama -->|Structured selections| Verify
    Input --> Rules["Rule-based summary"]
    Verify -->|Accepted| Review["Human review"]
    Verify -->|Rejected| Rules
    Rules --> Review
    Review --> Audit["Case actions and audit history"]
    Audit --> DB
```

The hosted Next.js frontend and API share an origin on Render. SQLite is in memory for public sessions and file-backed by default in local installations. Browser inference runs on the visitor's device. Uploaded files are processed by the TRACE API.

### Engineering decisions

- **Integer kobo** keeps amounts exact and reproducible. Current workflows use NGN.
- **Exact and approximate matching** separate confident source links from suggestions that require review. Ambiguity can still create additional investigation work.
- **Policy retrieval and bounded output** keep guidance connected to the case. The selectable schema reduces unsupported claims while limiting how freely the model can explain unusual cases.
- **Deterministic fallback** lets investigators continue when inference is unavailable. Audit and review history follow the workspace's retention policy. SQLite suits the current single-instance design.
- **Human authority** keeps notes, evidence requests, resolutions and payment interpretations with the investigator. TRACE distinguishes provisional exposure from verified recoveries.

[Architecture and data flow](docs/ARCHITECTURE.md) · [Reconciliation rules](docs/RECONCILIATION_ENGINE.md) · [Database](docs/DATABASE.md)

## Evaluation results

The model results below describe the frozen Ollama systems. The browser path has a [separate functional verification](docs/BROWSER_AI.md#verification) on edited XLSX data, with distinct download, initialization and generation conditions.

### 1. Reconciliation on synthetic records

Exact and approximate modes both achieved **binary F1 of 1.00** on the tested simulator holdout. Candidate recall rose from **41.35% to 100%** across **104 tagged links**. F1 measures discrepancy detection on those constructed cases. Candidate recall measures how often the intended approval appeared among suggestions. [Reconciliation methodology](docs/EVALUATION.md)

### 2. Frozen Ollama holdout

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

The **AI-assisted, human-reviewed** comparison evaluated **40 saved responses** for **20 synthetic cases**, with **280 criterion ratings** and **20 separate preference selections**. The Qwen arm included retrieval and validation, so the study compares the two configured systems.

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

Investigators remain responsible for interpreting evidence, confirming recoveries and recording decisions. Use only synthetic or anonymised records in the public sandbox. [Security considerations](docs/SECURITY.md) · [AI limitations](docs/AI_LIMITATIONS.md)

## Technology stack

| Layer | Implementation |
| --- | --- |
| Frontend | Next.js App Router, React, TypeScript, Tailwind CSS, Recharts, Lucide |
| Backend | Node.js 22, same-origin HTTP API, CSV and XLSX validation and exports, `csv-parse` and SheetJS in the file sandbox |
| Database | SQLite via `node:sqlite`, in memory for the public demo |
| Reconciliation | Deterministic JavaScript rules, exact identifiers and reviewable approximate suggestions |
| Browser AI | WebLLM, WebGPU and Web Workers with Qwen2.5 1.5B Instruct MLC |
| Local AI | Native Ollama loopback adapter, Qwen2.5 1.5B Q4_K_M, synthetic policy retrieval and schema validation |
| Testing and CI | Node test runner, TypeScript, Playwright, GitHub Actions |
| Deployment | Local Node or Docker Compose, plus the public Render Free Docker service |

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
