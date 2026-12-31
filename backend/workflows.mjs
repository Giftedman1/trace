import { randomUUID } from 'node:crypto';
import { appError, parseImport, csvText, getImportKind, sandboxRows } from './imports.mjs';
import { addEvent, audit, closed, getCase, now, statuses } from './repository.mjs';
import { atomic, fetchSources, saveSources, sourceKeys } from './store.mjs';
import { requireRole } from './security.mjs';

function previewView(id, createdAt, data, duplicate = false) {
  const { accepted, rejected, checksum, ...rest } = data;
  return { id, createdAt, ...rest, acceptedCount: accepted.length, rejectedCount: rejected.length, errors: rejected.slice(0, 20), duplicate };
}

export function createPreview(db, user, input) {
  const source = fetchSources(db, user.workspace);
  const replace = user.sandbox && input.replace === true;
  const kind = getImportKind(input.kind);
  if (replace) source[kind] = [];
  const parsed = { ...parseImport(input, source, { sandbox: user.sandbox }), replace };
  const id = randomUUID(), createdAt = now();
  const duplicate = Boolean(db.prepare('SELECT 1 FROM import_batches WHERE workspace = ? AND kind = ? AND checksum = ? AND committed_at IS NOT NULL')
    .get(user.workspace, parsed.kind, parsed.checksum));
  atomic(db, () => {
    if (user.sandbox) db.prepare('DELETE FROM import_batches WHERE workspace = ? AND committed_at IS NULL').run(user.workspace);
    db.prepare(`DELETE FROM import_batches WHERE workspace = ? AND committed_at IS NULL AND id NOT IN (
      SELECT id FROM import_batches WHERE workspace = ? AND committed_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT 4)`)
      .run(user.workspace, user.workspace);
    db.prepare('INSERT INTO import_batches VALUES (?, ?, ?, ?, ?, ?, NULL, ?)')
      .run(user.workspace, id, parsed.kind, parsed.checksum, parsed.filename, createdAt, JSON.stringify(parsed));
  });
  return previewView(id, createdAt, parsed, duplicate);
}

function clearSandboxSource(db, user, kind) {
  db.prepare('DELETE FROM source_records WHERE workspace = ? AND kind = ?').run(user.workspace, kind);
  db.prepare('DELETE FROM import_batches WHERE workspace = ? AND (kind = ? OR committed_at IS NULL)').run(user.workspace, kind);
  resetSandboxResults(db, user);
}

function resetSandboxResults(db, user) {
  for (const table of ['reviewed_links', 'case_events', 'investigation_cases', 'reconciliation_runs']) {
    db.prepare(`DELETE FROM ${table} WHERE workspace = ?`).run(user.workspace);
  }
  db.prepare("DELETE FROM audit_logs WHERE workspace = ? AND entity = 'case'").run(user.workspace);
}

export function deleteSandboxSource(db, user, kind) {
  return atomic(db, () => {
    clearSandboxSource(db, user, getImportKind(kind));
    audit(db, user, 'import.source_deleted', 'source', kind);
    return { success: true };
  });
}

function findImport(db, user, id) {
  const row = db.prepare('SELECT * FROM import_batches WHERE workspace = ? AND id = ?').get(user.workspace, id);
  if (!row) throw appError(404, 'Import batch was not found.');
  return row;
}

export function commitImport(db, user, id) {
  return atomic(db, () => {
    const row = findImport(db, user, id);
    const data = JSON.parse(row.payload);
    if (row.committed_at) return { id, kind: row.kind, committedAt: row.committed_at, ...data, alreadyCommitted: true, rejected: undefined };
    const previous = db.prepare('SELECT id FROM import_batches WHERE workspace = ? AND kind = ? AND checksum = ? AND committed_at IS NOT NULL')
      .get(user.workspace, row.kind, row.checksum);
    if (previous) throw appError(409, 'This exact file was already imported.');
    if (!data.accepted.length || data.missing.length) throw appError(422, 'Resolve the preview errors before importing records.');
    if (data.replace && data.rejected.length) throw appError(422, 'Correct all rejected rows before replacing a source.');
    const current = db.prepare('SELECT COUNT(*) AS tally FROM source_records WHERE workspace = ? AND kind = ?').get(user.workspace, row.kind).tally;
    const limit = user.sandbox ? sandboxRows : 200_000;
    if ((data.replace ? 0 : current) + data.accepted.length > limit) throw appError(422, `This workspace reached the ${limit} records per source limit.`);
    if (user.sandbox) {
      const changes = db.prepare("SELECT count(*) AS tally FROM audit_logs WHERE workspace = ? AND action = 'import.committed'").get(user.workspace).tally;
      if (changes >= 15) throw appError(429, 'This workspace reached its import limit. Start a fresh workspace.');
      if (data.replace) clearSandboxSource(db, user, row.kind);
      else resetSandboxResults(db, user);
    }
    const byId = db.prepare('SELECT 1 FROM source_records WHERE workspace = ? AND kind = ? AND source_id = ?');
    if (data.accepted.some(record => byId.get(user.workspace, row.kind, record[sourceKeys[row.kind]]))) {
      throw appError(409, 'New records overlap with this preview. Preview the file again before importing.');
    }
    saveSources(db, user.workspace, row.kind, data.accepted.map(record => ({ ...record, source_batch_id: id })));
    const committedAt = now();
    const summary = { total: data.total, acceptedCount: data.accepted.length, rejectedCount: data.rejected.length, rejected: data.rejected, columns: data.columns, warnings: data.warnings, synthetic: false };
    if (data.replace) db.prepare('INSERT INTO import_batches VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(user.workspace, id, row.kind, row.checksum, row.filename, row.created_at, committedAt, JSON.stringify(summary));
    else db.prepare('UPDATE import_batches SET committed_at = ?, payload = ? WHERE workspace = ? AND id = ?')
      .run(committedAt, JSON.stringify(summary), user.workspace, id);
    audit(db, user, 'import.committed', 'import', id, null, { kind: row.kind, acceptedCount: summary.acceptedCount, rejectedCount: summary.rejectedCount });
    return { id, kind: row.kind, committedAt, ...summary, rejected: undefined };
  });
}

export function rejectedRecords(db, user, id) {
  const batch = JSON.parse(findImport(db, user, id).payload);
  return csvText([['file_row', 'validation_error', ...(batch.columns ?? [])], ...(batch.rejected ?? []).map(row => [row.row, row.error, ...row.cells])]);
}

export function importHistory(db, user) {
  return db.prepare(`SELECT id, kind, filename, created_at AS createdAt, committed_at AS committedAt, payload
    FROM import_batches WHERE workspace = ? ORDER BY created_at DESC, rowid DESC LIMIT 100`).all(user.workspace)
    .map(({ payload, ...row }) => {
      const summary = JSON.parse(payload);
      return { ...row, synthetic: summary.synthetic ?? false, total: summary.total, acceptedCount: summary.acceptedCount ?? summary.accepted?.length ?? 0, rejectedCount: summary.rejectedCount ?? summary.rejected?.length ?? 0 };
    });
}

export function changeCase(db, user, id, input, eligibleAssignees) {
  return atomic(db, () => {
    const item = getCase(db, user, id);
    const kind = input.action;
    const body = typeof input.body === 'string' ? input.body.trim() : '';
    if (body.length > 3_000) throw appError(422, 'Use at most 3,000 characters.');
    let previous = null;
    let next;
    let auditValue;
    let status = item.status, assignee = item.assignee;
    switch (kind) {
      case 'note':
      case 'evidence':
        if (!body) throw appError(422, 'Enter a note describing the review action.');
        next = { body };
        if (kind === 'evidence' && !closed.has(status)) {
          previous = { status };
          status = 'Awaiting evidence';
          if (status !== item.status) addEvent(db, user, id, 'status', { previous: item.status, status, body: 'Internal evidence request recorded.' });
        }
        auditValue = { status, noteLength: body.length };
        break;
      case 'assign':
        requireRole(user, 'administrator');
        if (typeof input.assignee !== 'string' || (input.assignee && !eligibleAssignees.includes(input.assignee))) throw appError(422, 'Select an eligible investigator.');
        previous = { assignee };
        assignee = input.assignee;
        next = { assignee, previous: item.assignee };
        break;
      case 'status':
        if (!statuses.includes(input.status) || input.status === status) throw appError(422, 'Select a different valid status.');
        if (closed.has(status) !== (input.status === 'Reopened')) throw appError(422, 'Closed cases must be reopened before they can move to another status.');
        if ((closed.has(input.status) || input.status === 'Reopened') && (body.length < 12 || body.split(/\s+/).length < 3)) {
          throw appError(422, 'Enter a resolution or reopening note of at least three words and 12 characters.');
        }
        previous = { status };
        status = input.status;
        next = { status, previous: item.status, body };
        auditValue = { status, noteLength: body.length };
        break;
      case 'recovery': {
        const already = item.recoveries.reduce((total, recovery) => total + recovery.amount, 0);
        if (!Number.isSafeInteger(input.amount) || input.amount <= 0 || input.amount > item.exposure - already || body.length < 12) {
          throw appError(422, 'Enter a positive verified recovery in kobo, within the case exposure, and an evidence note.');
        }
        next = { amount: input.amount, body };
        auditValue = { amount: input.amount, noteLength: body.length };
        break;
      }
      case 'feedback': {
        const analysis = input.analysisId ? item.analyses.find(value => value.id === input.analysisId) : item.analyses.at(-1);
        const note = typeof input.note === 'string' ? input.note.trim() : '';
        if (!analysis || !['helpful', 'partially_helpful', 'incorrect', 'unsupported_claim', 'missing_evidence', 'unhelpful'].includes(body) ||
            note.length > 3000) throw appError(422, 'Select a feedback category for an existing analysis and enter an optional note up to 3,000 characters.');
        next = { analysisId: analysis.id, body, note };
        auditValue = { analysisId: analysis.id, category: body, noteLength: note.length };
        break;
      }
      case 'link': {
        requireRole(user, 'administrator', 'investigator');
        const candidate = item.candidates.find(value => value.approval_id === input.approvalId);
        if (!candidate || item.transactionIds.length !== 1 || body.length < 12) throw appError(422, 'Select a suggested approval and enter an evidence note.');
        const transactionId = item.transactionIds[0];
        const existing = db.prepare('SELECT approval_id FROM reviewed_links WHERE workspace = ? AND transaction_id = ?').get(user.workspace, transactionId);
        if (existing) throw appError(409, 'This transaction was already reviewed and linked.');
        db.prepare('INSERT INTO reviewed_links VALUES (?, ?, ?)').run(user.workspace, transactionId, input.approvalId);
        next = { symbol: 'manual link', approvalId: input.approvalId, transactionId, body };
        auditValue = { approvalId: input.approvalId, transactionId, noteLength: body.length };
        break;
      }
      default: throw appError(400, 'Choose a supported case action.');
    }
    const timestamp = now();
    db.prepare('UPDATE investigation_cases SET status = ?, assignee = ?, updated_at = ? WHERE workspace = ? AND id = ?')
      .run(status, assignee, timestamp, user.workspace, id);
    const eventId = addEvent(db, user, id, kind, next, timestamp);
    audit(db, user, `case.${kind}`, 'case', id, previous, { ...(auditValue ?? next), eventId }, timestamp);
    // Moving an assigned case to another user is administrator-only.
    return getCase(db, user, id);
  });
}
