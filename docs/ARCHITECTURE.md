# Architecture

Trace is a single-origin web application. The browser uses JSON over HTTP to access a Node.js API. The same process serves the built frontend in local and container deployments. SQLite holds session-scoped data and operational history. Financial reconciliation works as a pure JavaScript function and can run without the API, a database, or a browser.

```mermaid
flowchart LR
  W[Browser workspace] --> R[REST API]
  R --> I[Import validation]
  I --> S[(SQLite)]
  R --> E[Deterministic reconciliation]
  S --> E
  E --> S
  R --> Q[Priority scoring and queue optimising]
  R --> A[Evidence and policy retrieval]
  A --> L[Structured optional AI]
  A --> F[Rule-based summary]
  L --> V[Output validation]
  V --> R
  F --> R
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

The API has one SQLite file and one process in the MVP topology. Long reconciliation runs are synchronous. A production workload can move those runs to a job queue after performance benchmarks and can move durable application records to a relational service with versioned migrations and organisation-level access controls.

```mermaid
flowchart LR
  F[Financial data] --> I[Input validation] --> R[Reconciliation]
  R --> E[Case evidence retrieval] --> P[Policy retrieval]
  P --> L[Loopback Ollama] --> V[Structured output validation]
  V --> U[Investigator review] --> A[Feedback and audit]
  V --> B[Labelled rules fallback] --> U
```

Event payloads store provider metadata without a destructive schema migration. Evaluation checkpoints are separate synthetic artifacts. The same-origin frontend never connects to the model server directly.
