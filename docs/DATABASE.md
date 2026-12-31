# Database

The application uses SQLite in WAL mode and enables foreign-key enforcement. Workspace identifiers appear in the keys for all workspace-owned data so identical case IDs and transaction IDs can exist in separate demo sessions.

```mermaid
erDiagram
  WORKSPACES ||--o{ SESSIONS : owns
  WORKSPACES ||--o{ SOURCE_RECORDS : owns
  WORKSPACES ||--o{ IMPORT_BATCHES : owns
  WORKSPACES ||--o{ RECONCILIATION_RUNS : executes
  RECONCILIATION_RUNS ||--o{ RECONCILIATION_RESULTS : records
  WORKSPACES ||--o{ INVESTIGATION_CASES : tracks
  INVESTIGATION_CASES ||--o{ CASE_EVENTS : records
  WORKSPACES ||--o{ REVIEWED_LINKS : authorises
  WORKSPACES ||--o{ AUDIT_LOGS : records
```

| Relation | Contents |
| --- | --- |
| `workspaces`, `sessions` | Scope, demo indicator and expiring server-side sessions |
| `source_records` | Validated approval, beneficiary, transaction, confirmation and complaint records keyed by kind and source ID |
| `import_batches` | Preview outcomes, source checksum and commit timestamp |
| `reconciliation_runs`, `reconciliation_results` | Run metadata, signed differences and supporting references |
| `investigation_cases`, `case_events` | Review state, assignment, notes, status changes, recoveries and analysis history |
| `reviewed_links` | Explicit investigator-confirmed allocations |
| `audit_logs` | Action, actor, timestamp, entity and change information |

The primary key forbids a second record with the same workspace, source kind and identifier. A unique partial index prevents reuse of a committed file checksum in the same workspace and source kind. Write operations that need to change multiple records use a transaction. Validated financial fields are integer kobo within source and result payloads.

Source records and some results use SQLite JSON payloads. Cross-kind source relationships are validated by the import and reconciliation services. A schema for distinct production tables, database-enforced money checks, PostgreSQL support and versioned migrations remain future work.
