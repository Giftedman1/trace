import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const sourceKeys = {
  beneficiaries: 'beneficiary_id',
  approvals: 'approval_id',
  transactions: 'transaction_id',
  confirmations: 'confirmation_id',
  complaints: 'complaint_id',
};

// Scope every case, source identifier and foreign key to its workspace.
export function openStore(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY, synthetic INTEGER NOT NULL CHECK (synthetic IN (0, 1)),
      created_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      username TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('administrator', 'investigator', 'viewer')),
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS source_records (
      workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('beneficiaries', 'approvals', 'transactions', 'confirmations', 'complaints')),
      source_id TEXT NOT NULL, payload TEXT NOT NULL CHECK (json_valid(payload)),
      PRIMARY KEY (workspace, kind, source_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS import_batches (
      workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, id TEXT NOT NULL,
      kind TEXT NOT NULL, checksum TEXT NOT NULL, filename TEXT NOT NULL,
      created_at TEXT NOT NULL, committed_at TEXT, payload TEXT NOT NULL CHECK (json_valid(payload)),
      PRIMARY KEY (workspace, id)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS unique_committed_file ON import_batches(workspace, kind, checksum)
      WHERE committed_at IS NOT NULL;
    CREATE TABLE IF NOT EXISTS reconciliation_runs (
      workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, id TEXT NOT NULL,
      created_at TEXT NOT NULL, as_of TEXT NOT NULL, total INTEGER NOT NULL, matched INTEGER NOT NULL,
      PRIMARY KEY (workspace, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS reconciliation_run_time ON reconciliation_runs(workspace, created_at DESC);
    CREATE TABLE IF NOT EXISTS reconciliation_results (
      workspace TEXT NOT NULL, run_id TEXT NOT NULL, id TEXT NOT NULL,
      payload TEXT NOT NULL CHECK (json_valid(payload)),
      PRIMARY KEY (workspace, run_id, id),
      FOREIGN KEY (workspace, run_id) REFERENCES reconciliation_runs(workspace, id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS investigation_cases (
      workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, id TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Open','Under review','Awaiting evidence','Escalated','Resolved','False positive','Reopened')),
      assignee TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL CHECK (active IN (0,1)),
      payload TEXT NOT NULL CHECK (json_valid(payload)),
      PRIMARY KEY (workspace, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS case_queue ON investigation_cases(workspace, active, status, assignee);
    CREATE TABLE IF NOT EXISTS case_events (
      workspace TEXT NOT NULL, case_id TEXT NOT NULL, id TEXT NOT NULL, created_at TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('note','status','assign','evidence','recovery','analysis','feedback','link')),
      actor TEXT NOT NULL, payload TEXT NOT NULL CHECK (json_valid(payload)),
      PRIMARY KEY (workspace, case_id, id),
      FOREIGN KEY (workspace, case_id) REFERENCES investigation_cases(workspace, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS case_events_time ON case_events(workspace, case_id, created_at);
    CREATE TABLE IF NOT EXISTS reviewed_links (
      workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      transaction_id TEXT NOT NULL, approval_id TEXT NOT NULL,
      PRIMARY KEY (workspace, transaction_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS audit_logs (
      workspace TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE, id TEXT NOT NULL,
      timestamp TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL,
      entity_id TEXT NOT NULL, previous TEXT, next TEXT,
      PRIMARY KEY (workspace, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS audit_time ON audit_logs(workspace, timestamp DESC);
  `);
  return db;
}

export function atomic(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function saveSources(db, workspace, kind, records) {
  const insert = db.prepare('INSERT INTO source_records VALUES (?, ?, ?, ?)');
  for (const record of records) {
    insert.run(workspace, kind, record[sourceKeys[kind]], JSON.stringify(record));
  }
}

export function fetchSources(db, workspace) {
  const source = Object.fromEntries(Object.keys(sourceKeys).map(kind => [kind, []]));
  for (const { kind, payload } of db.prepare('SELECT kind, payload FROM source_records WHERE workspace = ?').iterate(workspace)) {
    source[kind].push(JSON.parse(payload));
  }
  return source;
}
