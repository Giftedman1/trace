import { closed, fetchResults, getRuns, listAudit, listCases } from './repository.mjs';
import { amountString } from './imports.mjs';

export function dateMatch(date, params) {
  const first = params.get('from') ?? params.get('startDate');
  const last = params.get('to') ?? params.get('endDate');
  const day = date?.slice(0, 10) ?? '';
  return (!first || day >= first) && (!last || day <= last);
}

export function slices(item, params) {
  return ['state', 'provider', 'cycle', 'programme'].every(key => {
    const wanted = params.get(key);
    return !wanted || wanted === 'all' || String(item[key] ?? '').split(',').map(value => value.trim()).includes(wanted);
  });
}

export function page(items, params) {
  const limit = Math.min(250, Math.max(1, Math.floor(Number(params.get('limit')) || 25)));
  const current = Math.min(100_000, Math.max(1, Math.floor(Number(params.get('page')) || 1)));
  return { items: items.slice((current - 1) * limit, current * limit), total: items.length, page: current, limit };
}

const sum = (items, get) => items.reduce((total, item) => total + get(item), 0);
const percent = (value, total) => total ? Math.round(10_000 * value / total) / 100 : 0;

function groups(items, key, summarize) {
  const values = Map.groupBy(items, item => key(item) || 'Unspecified');
  return [...values.entries()].map(([name, members]) => ({ name, ...summarize(members) }));
}

export function scopedTransactions(source, results, params) {
  const byTransaction = new Map();
  for (const result of results) for (const id of result.transaction_ids) byTransaction.set(id, result);
  const byBeneficiary = new Map(source.beneficiaries.map(beneficiary => [beneficiary.beneficiary_id, beneficiary]));
  return source.transactions.map(transaction => {
    const result = byTransaction.get(transaction.transaction_id);
    return {
      ...transaction, state: result?.state || byBeneficiary.get(transaction.beneficiary_id)?.state || '',
      cycle: result?.payment_cycle || transaction.payment_cycle || transaction.transaction_date.slice(0, 7),
      programme: result?.programme_id || transaction.programme_id || 'CSP-NG',
      caseId: result?.category !== 'MATCHED' ? result?.id ?? null : null,
    };
  }).filter(item => slices(item, params) && dateMatch(item.transaction_date, params));
}

export function filteredCases(items, params) {
  const query = (params.get('q') ?? '').trim().toLowerCase();
  const sort = (params.get('sort') ?? 'score').replace(/^-/, '');
  const direction = params.get('direction') === 'asc' || params.get('sortDirection') === 'asc' ? 1 : -1;
  const field = ['score','exposure','ageDays','approved','confirmed','difference','occurredAt','createdAt','id','state','category','status','assignee'].includes(sort) ? sort : 'score';
  const range = (wanted, compare) => wanted === null || !Number.isFinite(Number(wanted)) || compare(Number(wanted));
  return items.filter(item => slices(item, params) && dateMatch(item.occurredAt, params) &&
    ['category','priority','status','assignee'].every(key => !params.get(key) || params.get(key) === 'all' || item[key] === params.get(key)) &&
    range(params.get('minExposure'), value => item.exposure >= value) && range(params.get('maxExposure'), value => item.exposure <= value) &&
    (!query || [item.id, item.approvalId, item.beneficiaryId, item.category, item.state, item.provider, item.assignee, item.status, item.priority].some(value => String(value ?? '').toLowerCase().includes(query))))
    .sort((a, b) => direction * (typeof a[field] === 'number' ? a[field] - b[field] : String(a[field]).localeCompare(String(b[field]))) || a.id.localeCompare(b.id));
}

export function dashboard(db, user, source, params) {
  const results = fetchResults(db, user);
  const scopedResults = results.filter(row => slices({ state: row.state, provider: row.provider, cycle: row.payment_cycle, programme: row.programme_id }, params) && dateMatch(row.occurred_at, params));
  const approvalResults = scopedResults.filter(row => row.approval_id);
  // Include imported schedules before their first reconciliation. When a run exists,
  // use its snapshot for comparable approved and confirmed totals.
  const run = getRuns(db, user)[0];
  const beneficiaries = new Map(source.beneficiaries.map(row => [row.beneficiary_id, row.state]));
  const unrun = source.approvals.filter(row => slices({ state: beneficiaries.get(row.beneficiary_id), cycle: row.payment_cycle, programme: row.programme_id }, params) && dateMatch(row.approval_date, params));
  const approved = run ? sum(approvalResults, row => row.approved_minor) : sum(unrun, row => row.approved_amount_minor);
  const confirmed = sum(scopedResults, row => row.confirmed_minor);
  const matched = approvalResults.filter(row => row.category === 'MATCHED').length;
  const transactions = scopedTransactions(source, results, params);
  const history = filteredCases(listCases(db, user, { includeInactive: true, assignedOnly: false }), params);
  const cases = history.filter(item => item.active);
  const open = cases.filter(item => !closed.has(item.status));
  const historicalCases = new Set(history.map(item => item.id));
  const activity = listAudit(db, user);
  const recoveryByCase = new Map();
  const resolved = [];
  const caseEvents = db.prepare(`SELECT case_id, created_at, kind, payload FROM case_events
    WHERE workspace = ? AND kind IN ('recovery','status') ORDER BY created_at, rowid`).all(user.workspace);
  for (const event of caseEvents) {
    if (!historicalCases.has(event.case_id)) continue;
    const payload = JSON.parse(event.payload);
    if (event.kind === 'recovery') recoveryByCase.set(event.case_id, (recoveryByCase.get(event.case_id) ?? 0) + payload.amount);
    if (event.kind === 'status' && payload.status === 'Resolved') resolved.push({ date: event.created_at });
  }
  const exposure = sum(open, item => Math.max(0, item.exposure - (recoveryByCase.get(item.id) ?? 0)));
  const importRows = db.prepare('SELECT committed_at, payload FROM import_batches WHERE workspace = ? AND committed_at IS NOT NULL ORDER BY committed_at DESC').all(user.workspace);
  const rejected = sum(importRows, row => JSON.parse(row.payload).rejectedCount ?? 0);
  const quality = [];
  if (rejected) quality.push({ type: 'Rejected rows', count: rejected, message: `${rejected} source rows were rejected across committed imports.` });
  const unmatched = cases.filter(item => ['AMBIGUOUS_MATCH','IDENTIFIER_MISMATCH','UNAPPROVED_TRANSACTION'].includes(item.category)).length;
  if (unmatched) quality.push({ type: 'Reference review', count: unmatched, message: 'Review candidate links and unmatched payment references.' });
  if (!run || (importRows[0]?.committed_at ?? '') > run.createdAt) quality.push({ type: 'Reconciliation pending', count: 1, message: 'Run reconciliation to include the latest imported schedules in dashboard totals.' });
  const cycleTotals = groups(run ? scopedResults : unrun, row => row.payment_cycle, rows => ({ approved: sum(rows, row => row.approved_minor ?? row.approved_amount_minor), confirmed: sum(rows, row => row.confirmed_minor ?? 0) }));
  const providers = groups(approvalResults, row => row.provider, rows => {
    const count = rows.filter(row => row.category === 'MATCHED').length;
    return { total: rows.length, matched: count, rate: percent(count, rows.length) };
  });
  const charts = {
    timeline: cycleTotals.sort((first, second) => first.name.localeCompare(second.name)),
    category: groups(cases, row => row.category, rows => ({ count: rows.length })).sort((a, b) => b.count - a.count),
    region: groups(open, row => row.state, rows => ({ exposure: sum(rows, row => Math.max(0, row.exposure - (recoveryByCase.get(row.id) ?? 0))) })).sort((a, b) => b.exposure - a.exposure),
    provider: providers.sort((a, b) => b.total - a.total),
    priority: groups(open, row => row.priority, rows => ({ count: rows.length })),
    resolution: groups(resolved, row => row.date.slice(0, 7), rows => ({ count: rows.length })).sort((a, b) => a.name.localeCompare(b.name)),
    ageing: groups(open, row => row.ageDays < 8 ? '0–7 days' : row.ageDays < 31 ? '8–30 days' : row.ageDays < 91 ? '31–90 days' : '91+ days', rows => ({ count: rows.length })),
    workload: groups(open, row => row.assignee || 'Unassigned', rows => ({ count: rows.length, exposure: sum(rows, row => row.exposure) })),
  };
  const metrics = {
    approved, confirmed, beneficiaries: new Set((run ? approvalResults : unrun).map(row => row.beneficiary_id).filter(Boolean)).size,
    matched, processed: approvalResults.length, rate: percent(matched, approvalResults.length), open: open.length, exposure,
    recovered: sum([...recoveryByCase.values()], value => value), failed: transactions.filter(row => ['failed','rejected'].includes(row.transaction_status)).length,
    pending: transactions.filter(row => row.transaction_status === 'pending').length,
    falsePositives: cases.filter(row => row.status === 'False positive').length,
    resolved: cases.filter(row => row.status === 'Resolved').length, rejected,
  };
  const visible = user.role === 'investigator' ? open.filter(item => item.assignee === user.username) : user.role === 'viewer' ? [] : open;
  const matchingIds = new Set(cases.filter(item => user.role === 'administrator' || (user.role === 'investigator' && item.assignee === user.username)).map(item => item.id));
  const visibleActivity = user.role === 'viewer' ? [] : activity.filter(entry => entry.entity !== 'case' || matchingIds.has(entry.entityId)).slice(0, 10);
  return { metrics, charts, cases: visible.slice(0, 8), activity: visibleActivity, quality, lastImport: importRows[0]?.committed_at ?? null, lastRun: run ?? null };
}

export function reportRows(summary, context) {
  const { metrics, charts } = summary;
  const rows = [
    ['Trace reconciliation report'], ['Organisation', context.organisation], ['Programme', context.programme],
    ['Reporting period', context.period], ['Generated at (UTC)', context.generatedAt], ['Filters', context.filters], ['Data environment', context.sandbox ? 'Temporary file sandbox' : context.mixed ? 'Mixed demo and uploaded records' : context.synthetic ? 'Synthetic demonstration' : 'Private workspace'], [],
    ['Metric', 'Value'], ['Approved disbursement (NGN)', amountString(metrics.approved)], ['Confirmed disbursement (NGN)', amountString(metrics.confirmed)],
    ['Beneficiaries', metrics.beneficiaries], ['Matched approvals', metrics.matched], ['Reconciliation rate (%)', metrics.rate],
    ['Outstanding cases', metrics.open], ['Unresolved exposure (NGN)', amountString(metrics.exposure)], ['Verified recoveries (NGN)', amountString(metrics.recovered)],
    ['Failed transactions', metrics.failed], ['Pending transactions', metrics.pending], ['Resolved cases', metrics.resolved], ['False positives', metrics.falsePositives], ['Rejected source rows', metrics.rejected],
    [], ['Exposure represents unresolved differences. Verified recoveries are based on investigator records.'],
    [], ['Cycle', 'Approved (NGN)', 'Confirmed (NGN)'], ...charts.timeline.map(row => [row.name, amountString(row.approved), amountString(row.confirmed)]),
    [], ['Provider', 'Approval records', 'Matched', 'Match rate (%)'], ...charts.provider.map(row => [row.name, row.total, row.matched, row.rate]),
    [], ['Discrepancy category', 'Count'], ...charts.category.map(row => [row.name, row.count]),
    [], ['State', 'Unresolved exposure (NGN)'], ...charts.region.map(row => [row.name, amountString(row.exposure)]),
    [], ['Priority', 'Count'], ...charts.priority.map(row => [row.name, row.count]),
    [], ['Resolution month', 'Resolution events'], ...charts.resolution.map(row => [row.name, row.count]),
    [], ['Investigation age', 'Outstanding cases'], ...charts.ageing.map(row => [row.name, row.count]),
    [], ['Investigator', 'Outstanding cases', 'Gross exposure (NGN)'], ...charts.workload.map(row => [row.name, row.count, amountString(row.exposure)]),
    [], ['Data quality issue', 'Count', 'Details'], ...summary.quality.map(row => [row.type, row.count, row.message]),
  ];
  return rows;
}
