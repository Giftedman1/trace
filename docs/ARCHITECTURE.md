# Architecture

TRACE is a single-origin web application. The same Node.js process serves the built Next.js frontend and JSON API in local and container deployments. SQLite holds workspace-scoped data and operational history. Financial reconciliation works as a pure JavaScript function and can run without the API, a database or a browser.

```mermaid
flowchart LR
  W[Browser workspace] --> R[REST API]
  R --> I[Import validation]
  I --> S[(SQLite)]
  R --> E[Deterministic reconciliation]
  S --> E
  E --> S
  R --> Q[Priority scoring and queue optimising]
  R --> A[Case evidence and investigation guidance]
  A --> R
  G[Synthetic generator] --> H[Held-out evaluation]
  E --> H
  Q --> H
```

| Area | Location | Responsibility |
| --- | --- | --- |
| Web application | `frontend/` | Operational dashboard, data preparation, review and reporting |
| API and data access | `backend/` | Sessions, validation, transactions, exports and audit |
| Domain logic | `shared/` | Pure reconciliation and reproducible synthetic fixtures |
| Decision support | `intelligence/` | Evidence handling, policies, summaries, priority and queue selection |
| Research and operations | `scripts/`, `data/`, `tests/` | Dataset generation, held-out evaluation and verification |

The API uses one SQLite database and one process per instance. Local installations use a SQLite file by default. Render's public deployment uses in-memory SQLite, with separate anonymous workspaces for preloaded samples and uploaded files. The API handles upload parsing, validation, reconciliation, exports and audit history. Public sessions expire after an hour. Ending a demo deletes its workspace, and a process restart clears all public workspaces. [Deployment and limits](DEPLOYMENT.md#public-demo-on-render) · [File sandbox](PUBLIC_SANDBOX.md)

Long reconciliation runs are synchronous. A production workload could move those runs to a job queue after performance benchmarks and move durable application records to a relational service with versioned migrations and organisation-level access controls.

```mermaid
flowchart LR
  E[Reconciled case evidence] --> P[Bounded case facts and eligible fictional policy]
  P -->|Local installation| L[Loopback Ollama]
  P -->|Public demo| W[WebLLM worker on visitor device]
  M[Public static model assets] -->|Opt-in download| W
  L -->|Structured selections| V[TRACE API validation and deterministic rendering]
  W -->|Structured selections and case fingerprint| V
  V -->|Accepted| U[Investigator review]
  P --> B[Labelled rules guidance]
  V -->|Rejected| B
  B --> U
  U --> A[Case notes, decisions and audit]
```

Browser AI runs in a dedicated worker with WebGPU. The worker receives bounded facts and allowed options, and sends its structured selection to TRACE for validation against the current case. The browser displays the validated result for the current case view. Local Ollama requests go through the API's loopback adapter. Saved analyses include provider metadata in event payloads. Synthetic evaluation checkpoints are separate from operational audit records. [Browser AI and verification](BROWSER_AI.md) · [Local inference](LOCAL_AI_SETUP.md)
