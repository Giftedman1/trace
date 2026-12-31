import { randomUUID } from 'node:crypto';
import { reconcile } from '../shared/reconcile.mjs';
import { generateDataset } from '../shared/synthetic.mjs';
import { evidenceFingerprint, prioritize } from '../intelligence/index.mjs';
import { atomic, fetchSources, saveSources, sourceKeys } from './store.mjs';
import { appError } from './imports.mjs';

export const statuses = ['Open','Under review','Awaiting evidence','Escalated','Resolved','False positive','Reopened'];
export const closed = new Set(['Resolved', 'False positive']);
export const demoInvestigators = ['Ada Review', 'Ibrahim Review', 'Tomi Review'];
export const now = () => new Date().toISOString();
const day = 86_400_000;

export function hasManualImports(db, user) {
  return Boolean(db.prepare(`SELECT 1 FROM import_batches
    WHERE workspace = ? AND committed_at IS NOT NULL AND id NOT LIKE 'synthetic-%' LIMIT 1`).get(user.workspace));
}

export function audit(db, user, action, entity, id, previous = null, next = null, timestamp = now()) {
  db.prepare('INSERT INTO audit_logs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    user.workspace, randomUUID(), timestamp, user.username, action, entity, id, JSON.stringify(previous), JSON.stringify(next),
  );
}

export function addEvent(db, user, caseId, kind, payload, timestamp = now()) {
  const id = randomUUID();
  db.prepare('INSERT INTO case_events VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    user.workspace, caseId, id, timestamp, kind, user.username, JSON.stringify(payload),
  );
  return id;
}

export function runReconciliation(db, user, { source = fetchSources(db, user.workspace), asOf } = {}) {
  const timestamp = now();
  const effectiveDate = asOf ?? (user.demo ? [
    '2026-07-01',
    ...source.transactions.flatMap(row => [row.transaction_date, row.settlement_date]).filter(Boolean),
    ...source.approvals.map(row => row.approval_date).filter(Boolean),
  ].sort().at(-1) : timestamp.slice(0, 10));
  const reviewedLinks = Object.fromEntries(db.prepare('SELECT transaction_id, approval_id FROM reviewed_links WHERE workspace = ?').all(user.workspace)
    .map(row => [row.transaction_id, row.approval_id]));
  const { approvals, transactions, beneficiaries, confirmations, complaints } = source;
  const reconciliation = reconcile({ approvals, transactions, beneficiaries, confirmations, complaints, asOf: effectiveDate, reviewedLinks });
  const id = randomUUID();
  const matched = reconciliation.results.length - reconciliation.cases.length;
  db.prepare('INSERT INTO reconciliation_runs VALUES (?, ?, ?, ?, ?, ?)').run(user.workspace, id, timestamp, effectiveDate, reconciliation.results.length, matched);
  const insertResult = db.prepare('INSERT INTO reconciliation_results VALUES (?, ?, ?, ?)');
  for (const result of reconciliation.results) insertResult.run(user.workspace, id, result.id, JSON.stringify(result));
  db.prepare('UPDATE investigation_cases SET active = 0 WHERE workspace = ? AND active = 1').run(user.workspace);
  const upsert = db.prepare(`INSERT INTO investigation_cases VALUES (?, ?, ?, ?, 'Open', '', 1, ?)
    ON CONFLICT (workspace, id) DO UPDATE SET payload = excluded.payload, active = 1, updated_at = excluded.updated_at`);
  for (const result of reconciliation.cases) {
    const existed = db.prepare('SELECT 1 FROM investigation_cases WHERE workspace = ? AND id = ?').get(user.workspace, result.id);
    upsert.run(user.workspace, result.id, timestamp, timestamp, JSON.stringify(result));
    if (!existed) audit(db, user, 'case.created', 'case', result.id, null, { category: result.category }, timestamp);
  }
  audit(db, user, 'reconciliation.completed', 'reconciliation', id, null, { matched, caseCount: reconciliation.cases.length }, timestamp);
  return { id, createdAt: timestamp, asOf: effectiveDate, total: reconciliation.results.length, matched, caseCount: reconciliation.cases.length };
}

export function createWorkspace(db, user, size) {
  return atomic(db, () => {
    const stamp = now();
    const inserted = db.prepare('INSERT OR IGNORE INTO workspaces VALUES (?, ?, ?)').run(user.workspace, Number(user.demo), stamp);
    if (!inserted.changes || !user.demo || user.sandbox) return;
    const data = generateDataset({ size });
    for (const kind of Object.keys(sourceKeys)) {
      const batch = `synthetic-${kind}`;
      saveSources(db, user.workspace, kind, data[kind].map(row => ({ ...row, synthetic: true, source_batch_id: batch })));
      db.prepare('INSERT INTO import_batches VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
        user.workspace, batch, kind, batch, `${kind}.csv`, stamp, stamp, JSON.stringify({ total: data[kind].length, acceptedCount: data[kind].length, rejectedCount: 0, synthetic: true }),
      );
      audit(db, user, 'import.committed', 'import', batch, null, { acceptedCount: data[kind].length, synthetic: true }, stamp);
    }
    runReconciliation(db, user, { source: data });
    const lookup = db.prepare('SELECT payload FROM investigation_cases WHERE workspace = ? AND id = ?');
    for (const item of data.historical_investigations ?? []) {
      const row = lookup.get(user.workspace, item.case_id);
      if (!row || !closed.has(item.status)) continue;
      const source = JSON.parse(row.payload);
      const recordedAt = `${item.resolved_at.slice(0, 10)}T12:00:00.000Z`;
      const createdAt = `${source.occurred_at}T12:00:00.000Z`;
      db.prepare('UPDATE investigation_cases SET status = ?, created_at = ?, updated_at = ? WHERE workspace = ? AND id = ?')
        .run(item.status, createdAt, recordedAt, user.workspace, item.case_id);
      addEvent(db, user, item.case_id, 'status', { status: item.status, previous: 'Open', body: item.note }, recordedAt);
      audit(db, user, 'case.status', 'case', item.case_id, { status: 'Open' }, { status: item.status, synthetic: true }, recordedAt);
      if (item.recovered_minor > 0) {
        const amount = Math.min(item.recovered_minor, source.exposure_minor);
        if (amount) {
          addEvent(db, user, item.case_id, 'recovery', { amount, body: item.note }, recordedAt);
          audit(db, user, 'case.recovery', 'case', item.case_id, null, { amount, synthetic: true }, recordedAt);
        }
      }
    }
  });
}

export function removeDemoWorkspace(db, workspace) {
  // Older databases do not cascade from investigation_cases to case_events.
  atomic(db, () => {
    db.prepare('DELETE FROM case_events WHERE workspace = ? AND EXISTS (SELECT 1 FROM workspaces WHERE id = ? AND synthetic = 1)').run(workspace, workspace);
    db.prepare('DELETE FROM workspaces WHERE id = ? AND synthetic = 1').run(workspace);
  });
}

function rawRecords(db, user, kind, ids) {
  const fetch = db.prepare('SELECT payload FROM source_records WHERE workspace = ? AND kind = ? AND source_id = ?');
  return ids.filter(Boolean).flatMap(id => {
    const row = fetch.get(user.workspace, kind, id);
    return row ? [JSON.parse(row.payload)] : [];
  });
}

export function caseView(row, user, referenceDate = now(), workspaceMixed = false) {
  const record = JSON.parse(row.payload);
  const age = Math.max(0, Math.floor((Date.parse(referenceDate) - Date.parse(record.occurred_at)) / day)) || 0;
  const priority = prioritize({ ...record, ageDays: age, estimatedMinutes: 30 }, { asOf: referenceDate });
  return {
    id: row.id, programme: record.programme_id, programmeId: record.programme_id,
    approvalId: record.approval_id, beneficiaryId: record.beneficiary_id,
    state: record.state, provider: record.provider, cycle: record.payment_cycle,
    category: record.category, flags: record.flags, approved: record.approved_minor,
    confirmed: record.confirmed_minor, expected: record.expected_minor,
    difference: record.difference_minor, exposure: record.exposure_minor,
    transactionIds: record.transaction_ids, confirmationIds: record.confirmation_ids, complaintIds: record.complaint_ids,
    candidates: record.candidates, occurredAt: record.occurred_at, status: row.status,
    active: Boolean(row.active), assignee: row.assignee, ageDays: age,
    createdAt: row.created_at, updatedAt: row.updated_at, synthetic: user.demo && !user.sandbox && !workspaceMixed,
    hasAnalysis: Boolean(row.has_analysis), ...priority,
  };
}

export function getCase(db, user, id) {
  const row = db.prepare('SELECT * FROM investigation_cases WHERE workspace = ? AND id = ?').get(user.workspace, id);
  if (!row || (user.role === 'investigator' && row.assignee !== user.username)) throw appError(404, 'Investigation case was not found.');
  const reference = user.demo ? getRuns(db, user)[0]?.asOf ?? now() : now();
  const item = caseView(row, user, reference);
  const events = db.prepare('SELECT * FROM case_events WHERE workspace = ? AND case_id = ? ORDER BY created_at, rowid').all(user.workspace, id)
    .map(event => ({ id: event.id, kind: event.kind, actor: event.actor, createdAt: event.created_at, ...JSON.parse(event.payload) }));
  const approval = rawRecords(db, user, 'approvals', [item.approvalId])[0] ?? null;
  const beneficiary = rawRecords(db, user, 'beneficiaries', [item.beneficiaryId])[0] ?? null;
  const transactions = rawRecords(db, user, 'transactions', item.transactionIds);
  const confirmations = rawRecords(db, user, 'confirmations', item.confirmationIds);
  const complaints = rawRecords(db, user, 'complaints', item.complaintIds);
  const evidence = [approval, beneficiary, ...transactions, ...confirmations, ...complaints].filter(Boolean);
  const seeded = record => record.synthetic === true && (!record.source_batch_id || record.source_batch_id.startsWith('synthetic-'));
  const hasSynthetic = user.demo && evidence.some(seeded);
  const hasImported = evidence.some(record => record.source_batch_id && !record.source_batch_id.startsWith('synthetic-'));
  const synthetic = hasSynthetic && evidence.every(seeded);
  const provenance = synthetic ? 'synthetic' : hasSynthetic && hasImported ? 'mixed' : hasImported ? 'imported' : 'unknown';
  const record = {
    ...item, approval, transactions, confirmations, complaints,
    synthetic, provenance,
    hasAnalysis: events.some(event => event.kind === 'analysis'),
    notes: events.filter(event => event.kind === 'note' || event.kind === 'evidence'),
    history: events.filter(event => ['status','assign','link','recovery','evidence','note'].includes(event.kind)),
    recoveries: events.filter(event => event.kind === 'recovery'),
  };
  record.evidenceFingerprint = evidenceFingerprint(record);
  record.analyses = events.filter(event => event.kind === 'analysis').map(event => ({
    id: event.id, ...event.analysis, stale: !event.analysis.evidenceFingerprint ||
      event.analysis.evidenceFingerprint !== record.evidenceFingerprint,
  }));
  record.analysisFeedback = events.filter(event => event.kind === 'feedback')
    .map(({ id, analysisId, body, note, actor, createdAt }) => ({ id, analysisId, category: body, note, actor, createdAt }));
  return record;
}

export function getRuns(db, user) {
  return db.prepare('SELECT id, created_at AS createdAt, as_of AS asOf, total, matched, total - matched AS caseCount FROM reconciliation_runs WHERE workspace = ? ORDER BY created_at DESC, rowid DESC LIMIT 100').all(user.workspace);
}

export function listCases(db, user, { includeInactive = false, assignedOnly = true } = {}) {
  const only = user.role === 'investigator' && assignedOnly;
  const reference = user.demo ? getRuns(db, user)[0]?.asOf ?? now() : now();
  const workspaceMixed = user.demo && hasManualImports(db, user);
  return db.prepare(`SELECT c.*, EXISTS (SELECT 1 FROM case_events e WHERE e.workspace = c.workspace AND e.case_id = c.id AND e.kind = 'analysis') AS has_analysis
    FROM investigation_cases c WHERE workspace = ? AND (? OR active = 1) AND (? OR assignee = ?)`).all(user.workspace, Number(includeInactive), Number(!only), user.username)
    .map(row => caseView(row, user, reference, workspaceMixed));
}

export function fetchResults(db, user) {
  const run = getRuns(db, user)[0];
  if (!run) return [];
  return db.prepare('SELECT payload FROM reconciliation_results WHERE workspace = ? AND run_id = ?').all(user.workspace, run.id).map(row => JSON.parse(row.payload));
}

export function listAudit(db, user) {
  return db.prepare('SELECT id, timestamp, actor, action, entity, entity_id AS entityId, previous, next FROM audit_logs WHERE workspace = ? ORDER BY timestamp DESC, rowid DESC').all(user.workspace)
    .map(row => ({ ...row, user: row.actor, previous: JSON.parse(row.previous), newValue: JSON.parse(row.next) }));
}
