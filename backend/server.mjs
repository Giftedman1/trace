import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { analyze, browserInvestigationInput, optimize, policies, providerStatus, renderBrowserInvestigation } from '../intelligence/index.mjs';
import { openStore, atomic, fetchSources } from './store.mjs';
import { amountString, appError, csvText, getImportKind, importKinds, maxUpload, normalizeTransactionStatus, sandboxUpload } from './imports.mjs';
import { writeWorkbook } from './workbook.mjs';
import { addEvent, audit, closed, createWorkspace, demoInvestigators, fetchResults, getCase, getRuns, hasManualImports, listAudit, listCases, now, removeDemoWorkspace, runReconciliation, statuses } from './repository.mjs';
import { dashboard, dateMatch, filteredCases, page, reportRows, scopedTransactions } from './dashboard.mjs';
import { clearSession, loadAccounts, readSession, requireRole, setSession, verifyOrigin, verifyPassword } from './security.mjs';
import { changeCase, commitImport, createPreview, deleteSandboxSource, importHistory, rejectedRecords } from './workflows.mjs';
import { apiDocs, escapeHtml, markup, openApi } from './api-docs.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const maxBody = Math.ceil(maxUpload / 3) * 4 + 64 * 1024;
const contentTypes = { '.css': 'text/css', '.js': 'text/javascript', '.html': 'text/html', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain', '.csv': 'text/csv; charset=utf-8', '.xlsx': xlsxMime, '.zip': 'application/zip', '.md': 'text/plain; charset=utf-8' };
const allowedEvidenceRoles = ['administrator', 'investigator'];
const keyPattern = /^TRC-[AT]-(?:[a-zA-Z0-9_.-]|%[\dA-F]{2}){1,80}$/;
const datePattern = /^20\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const publicDemoLifetimeMs = 60 * 60 * 1000;
const publicDemoWorkspaceLimit = 32;
const sandboxWorkspaceLimit = 12;
const publicDemoRunLimit = 6;

function send(res, status, mime, content) {
  res.statusCode = status;
  res.setHeader('Content-Type', mime.startsWith('text/') || mime === 'application/json' ? `${mime}; charset=utf-8` : mime);
  res.end(content);
}

const json = (res, status, value) => send(res, status, 'application/json', JSON.stringify(value));

function download(res, name, mime, content) {
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  return send(res, 200, mime, content);
}

function exportRows(res, filename, title, rows, format) {
  if (format === 'csv') return download(res, `${filename}.csv`, 'text/csv', csvText(rows));
  if (format === 'xlsx') return download(res, `${filename}.xlsx`, xlsxMime, writeWorkbook(rows));
  if (format !== 'html') throw appError(400, 'Report format must be csv, xlsx or html.');
  const table = rows.slice(1).map(row => row.length ? `<tr>${row.map(value => `<td>${escapeHtml(value)}</td>`).join('')}</tr>` : '<tr aria-hidden="true"><td>&nbsp;</td></tr>').join('');
  return send(res, 200, 'text/html', markup(title, `<table><tbody>${table}</tbody></table>`));
}

async function body(req, max = 30_000) {
  const length = Number(req.headers['content-length'] ?? 0);
  if (!Number.isFinite(length) || length > max) throw appError(413, 'Request exceeds the upload size limit.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw appError(413, 'Request exceeds the upload size limit.');
    chunks.push(chunk);
  }
  if (!size) return {};
  if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) throw appError(415, 'Use application/json for the request body.');
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch { throw appError(400, 'Request body must be a JSON object.'); }
}

function filters(params) {
  return [...params.entries()].filter(([key]) => key !== 'format').map(([key, value]) => `${key}=${value}`).join(', ') || 'All records';
}

function matchesSearch(query, values) {
  return !query || values.some(value => String(value ?? '').toLowerCase().includes(query));
}

function serveStatic(request, response, pathname, directory) {
  if (!['GET', 'HEAD'].includes(request.method)) throw appError(405, 'Method not allowed.');
  if (!directory) return send(response, 200, 'text/html', markup('Trace backend', '<p>The Trace service is running. Build the frontend to open the application.</p><p><a href="/api/docs">API reference</a></p>'));
  const decoded = decodeURIComponent(pathname);
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').some(part => part.startsWith('.'))) throw appError(404, 'Page was not found.');
  const candidate = resolve(directory, `.${decoded}`);
  if (candidate !== directory && !candidate.startsWith(`${directory}${sep}`)) throw appError(404, 'Page was not found.');
  const path = [candidate, resolve(candidate, 'index.html'), `${candidate}.html`]
    .find(value => existsSync(value) && statSync(value).isFile());
  if (!path) throw appError(404, 'Page was not found.');
  response.setHeader('Content-Type', contentTypes[extname(path)] ?? 'application/octet-stream');
  if (/^\/samples\/[a-z0-9.-]+\.(?:csv|xlsx|zip|md)$/.test(pathname)) {
    response.setHeader('Content-Disposition', `attachment; filename="${pathname.split('/').at(-1)}"`);
  }
  response.setHeader('Content-Length', statSync(path).size);
  response.setHeader('Cache-Control', pathname.startsWith('/_next/static/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  if (request.method === 'HEAD') return response.end();
  const stream = createReadStream(path);
  stream.on('error', () => response.destroy());
  return stream.pipe(response);
}

export function createTraceServer(options = {}) {
  const demoEnabled = options.demoEnabled ?? process.env.TRACE_DEMO !== 'false';
  const publicDemo = options.publicDemo ?? process.env.TRACE_PUBLIC_DEMO === 'true';
  const db = openStore(publicDemo ? ':memory:' : options.database ?? (process.env.TRACE_DB?.trim() || resolve(root, 'data/runtime/trace.sqlite')));
  const aiEnv = publicDemo ? { AI_ENABLED: 'false', AI_PROVIDER: 'ollama' } : options.aiEnv ?? process.env;
  const seedSize = options.demoSize ?? Math.max(10, Math.min(10_000, Number(process.env.TRACE_DEMO_SIZE) || 420));
  const accounts = publicDemo ? [] : options.accounts ?? loadAccounts(process.env.TRACE_ACCOUNTS);
  const secureCookie = options.secureCookie ?? process.env.TRACE_SECURE_COOKIE === 'true';
  const trustedOrigin = (options.trustedOrigin ?? process.env.TRACE_ORIGIN)?.trim() ||
    (publicDemo ? process.env.RENDER_EXTERNAL_URL?.trim() || undefined : undefined);
  const configuredDirectory = options.frontendDir ?? process.env.TRACE_FRONTEND_DIR;
  const frontendDirectory = configuredDirectory ? resolve(configuredDirectory) : ['frontend/out', 'frontend/public'].map(name => resolve(root, name)).find(path => existsSync(resolve(path, 'index.html')));
  const privateOrganisation = options.organisation ?? process.env.TRACE_ORGANISATION ?? 'Trace Workspace';
  const evaluations = resolve(root, 'data/evaluation/latest.json');
  const liveEvaluationPath = resolve(root, 'evaluation/results/baseline-comparison.json');
  const generateAssessment = options.analyze ?? analyze;
  const rateLimits = new Map();
  let pendingUploads = 0;

  function sweepDemoWorkspaces() {
    const expired = db.prepare(`SELECT id FROM workspaces WHERE synthetic = 1 AND NOT EXISTS
      (SELECT 1 FROM sessions WHERE workspace = workspaces.id AND expires_at > ?)`).all(Date.now());
    for (const entry of expired) removeDemoWorkspace(db, entry.id);
  }
  const sweep = publicDemo ? setInterval(sweepDemoWorkspaces, 60_000).unref() : null;

  function limit(scope, route, maximum) {
    const time = Date.now();
    if (rateLimits.size > 1_000) for (const [key, value] of rateLimits) if (value.until < time) rateLimits.delete(key);
    const key = `${route}:${scope}`;
    const previous = rateLimits.get(key);
    if (!previous || previous.until < time) rateLimits.set(key, { count: 1, until: time + 60_000 });
    else if (++previous.count > maximum) throw appError(429, 'Too many attempts. Try again in one minute.');
  }

  function startDemo(req, res, sandbox = false, previous = null) {
    if (!demoEnabled) throw appError(403, 'Demonstration access is disabled.');
    limit(req.socket.remoteAddress, 'demo', 12);
    if (publicDemo) {
      sweepDemoWorkspaces();
      const count = db.prepare('SELECT count(*) AS count FROM workspaces WHERE synthetic = 1').get().count;
      if (!previous && count >= publicDemoWorkspaceLimit) {
        throw appError(503, 'The demonstration is at capacity. Try again later.');
      }
      if (sandbox && !previous?.sandbox && db.prepare("SELECT count(*) AS count FROM workspaces WHERE synthetic = 1 AND id LIKE 'sandbox-%'").get().count >= sandboxWorkspaceLimit) {
        throw appError(503, 'The file sandbox is at capacity. Try again later.');
      }
    }
    const demo = { workspace: `${sandbox ? 'sandbox-' : ''}${randomUUID()}`, username: 'Demo reviewer', role: 'administrator', demo: true, sandbox };
    createWorkspace(db, demo, seedSize);
    const session = setSession(db, res, demo, secureCookie, publicDemo ? publicDemoLifetimeMs : undefined);
    if (previous) removeDemoWorkspace(db, previous.workspace);
    return session;
  }

  const organisation = user => user.demo ? 'Trace Demonstration Organisation' : privateOrganisation;
  const programme = user => ({ id: 'CSP-NG', name: user.demo ? 'Community Support Programme' : (process.env.TRACE_PROGRAMME ?? 'Disbursement Programme') });
  const users = user => user.demo ? demoInvestigators : accounts.filter(account => account.role === 'investigator').map(account => account.username);

  async function dispatch(req, res) {
    const url = new URL(req.url, 'http://trace.local');
    const { pathname, searchParams: params } = url;
    const route = `${req.method} ${pathname}`;
    if (route === 'GET /health' || route === 'GET /api/health') {
      db.prepare('SELECT 1').get();
      return json(res, 200, { status: 'ok', database: 'sqlite' });
    }
    if (route === 'GET /api/docs' || route === 'GET /docs') return send(res, 200, 'text/html', apiDocs());
    if (route === 'GET /api/openapi.json' || route === 'GET /openapi.json') return json(res, 200, openApi());
    if (!pathname.startsWith('/api/')) return serveStatic(req, res, pathname, frontendDirectory);
    res.setHeader('Cache-Control', 'private, no-store');
    verifyOrigin(req, trustedOrigin);
    let user = readSession(db, req);
    if (publicDemo && user && !user.demo) user = null;
    if (route === 'POST /api/auth/demo') {
      const input = await body(req);
      if (input.mode && !['sample', 'sandbox'].includes(input.mode)) throw appError(422, 'Choose a supported demo mode.');
      if (input.mode === 'sandbox' && !publicDemo) throw appError(403, 'The public sandbox is unavailable here.');
      user = readSession(db, req);
      if (user && !user.demo) throw appError(409, 'Sign out before switching to the demonstration workspace.');
      const sandbox = input.mode === 'sandbox';
      if (!user || (input.mode && Boolean(user.sandbox) !== sandbox)) user = startDemo(req, res, sandbox, user);
      return json(res, 200, { user: { username: user.username, role: user.role }, demo: true });
    }
    if (route === 'POST /api/auth/login') {
      if (publicDemo) throw appError(403, 'Private sign-in is disabled in the public demonstration.');
      limit(req.socket.remoteAddress, 'login', 8);
      const input = await body(req);
      const account = typeof input.username === 'string' ? accounts.find(entry => entry.username === input.username) : undefined;
      if (!verifyPassword(input.password, account?.passwordHash)) throw appError(401, 'The username or password is invalid.');
      clearSession(db, res, user, secureCookie);
      user = { workspace: 'private', username: account.username, role: account.role, demo: false };
      createWorkspace(db, user, seedSize);
      setSession(db, res, user, secureCookie);
      return json(res, 200, { user: { username: user.username, role: user.role }, demo: false });
    }
    if (route === 'POST /api/auth/logout') {
      if (publicDemo && user) removeDemoWorkspace(db, user.workspace);
      clearSession(db, res, user, secureCookie);
      return json(res, 200, { success: true });
    }
    if (!user && route === 'GET /api/meta') {
      if (params.get('requireSession') === '1' || !demoEnabled || publicDemo) return json(res, 401, { error: 'Sign in or enter the demonstration environment.', demoEnabled, publicDemo });
      user = startDemo(req, res);
    }
    if (!user) throw appError(401, 'Sign in or enter the demonstration environment.');
    const query = (params.get('q') ?? '').trim().toLowerCase();

    switch (route) {
      case 'GET /api/meta': {
        const source = fetchSources(db, user.workspace);
        return json(res, 200, {
          organisation: organisation(user), programme: programme(user),
          cycles: [...new Set(source.approvals.map(row => row.payment_cycle))].sort(),
          states: [...new Set(source.beneficiaries.map(row => row.state))].sort(),
          providers: [...new Set(source.transactions.map(row => row.provider))].sort(),
          users: users(user), user: { username: user.username, role: user.role }, statuses,
          demo: user.demo, demoEnabled, publicDemo, sandbox: user.sandbox, mixed: user.demo && !user.sandbox && hasManualImports(db, user),
        });
      }
      case 'GET /api/programmes': return json(res, 200, { items: [programme(user)] });
      case 'GET /api/dashboard': return json(res, 200, dashboard(db, user, fetchSources(db, user.workspace), params));
      case 'GET /api/cases':
        requireRole(user, ...allowedEvidenceRoles);
        return json(res, 200, page(filteredCases(listCases(db, user), params), params));
      case 'GET /api/beneficiaries': {
        requireRole(user, 'administrator');
        const rows = fetchSources(db, user.workspace).beneficiaries.filter(row => (!params.get('state') || row.state === params.get('state')) && matchesSearch(query, [row.beneficiary_id, row.state, row.lga]));
        return json(res, 200, page(rows, params));
      }
      case 'GET /api/transactions': {
        requireRole(user, 'administrator');
        const status = normalizeTransactionStatus(params.get('status'));
        const rows = scopedTransactions(fetchSources(db, user.workspace), fetchResults(db, user), params)
          .filter(row => (!status || normalizeTransactionStatus(row.transaction_status) === status) &&
            matchesSearch(query, [row.transaction_id, row.beneficiary_id, row.approval_reference, row.payment_reference, row.provider]))
          .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date) || a.transaction_id.localeCompare(b.transaction_id));
        return json(res, 200, page(rows, params));
      }
      case 'GET /api/reconciliation': return json(res, 200, { items: getRuns(db, user) });
      case 'POST /api/reconciliation/run': {
        requireRole(user, 'administrator');
        if (publicDemo) limit(user.workspace, 'reconciliation', 4);
        const input = await body(req);
        if (input.asOf && (!datePattern.test(input.asOf) || Number.isNaN(Date.parse(input.asOf)) || new Date(input.asOf).toISOString().slice(0, 10) !== input.asOf)) throw appError(422, 'Enter a valid YYYY-MM-DD reconciliation date.');
        if (publicDemo && db.prepare("SELECT count(*) AS count FROM audit_logs WHERE workspace = ? AND action = 'reconciliation.completed'").get(user.workspace).count >= publicDemoRunLimit) {
          throw appError(429, 'This demonstration workspace has reached its reconciliation run limit. End the demo and enter again for a fresh workspace.');
        }
        return json(res, 201, atomic(db, () => {
          const run = runReconciliation(db, user, { asOf: input.asOf || undefined });
          if (publicDemo) db.prepare('DELETE FROM reconciliation_results WHERE workspace = ? AND run_id <> ?').run(user.workspace, run.id);
          return run;
        }));
      }
      case 'GET /api/imports':
        requireRole(user, 'administrator');
        return json(res, 200, { items: importHistory(db, user) });
      case 'POST /api/imports/preview':
        requireRole(user, 'administrator');
        if (!publicDemo) return json(res, 201, createPreview(db, user, await body(req, maxBody)));
        if (!user.sandbox) throw appError(403, 'Start a file sandbox to upload records.');
        limit(user.workspace, 'imports', 12);
        if (pendingUploads >= 3) throw appError(429, 'The demo is processing several uploads. Try again shortly.');
        pendingUploads++;
        try {
          const input = await body(req, Math.ceil(sandboxUpload / 3) * 4 + 32_768);
          if (!readSession(db, req)) throw appError(401, 'The file sandbox has ended.');
          return json(res, 201, createPreview(db, user, input));
        } finally { pendingUploads--; }
      case 'GET /api/audit': {
        requireRole(user, 'administrator');
        const entries = listAudit(db, user).filter(row => dateMatch(row.timestamp, params) &&
          ['user','action','entity'].every(key => !params.get(key) || row[key] === params.get(key)) && matchesSearch(query, [row.action, row.actor, row.entity, row.entityId]));
        return json(res, 200, page(entries, params));
      }
      case 'POST /api/optimization':
      case 'POST /api/optimisation': {
        requireRole(user, ...allowedEvidenceRoles);
        const input = await body(req);
        const queue = filteredCases(listCases(db, user), params).filter(item => !closed.has(item.status));
        try { return json(res, 200, optimize(queue, input)); }
        catch (error) { if (error instanceof RangeError || error instanceof TypeError) throw appError(422, error.message); throw error; }
      }
      case 'GET /api/reports': {
        const summary = dashboard(db, user, fetchSources(db, user.workspace), params);
        const period = params.get('cycle') || (params.has('from') || params.has('to') ? `${params.get('from') ?? 'Start'} to ${params.get('to') ?? 'Latest'}` : 'All periods');
        const rows = reportRows(summary, { organisation: organisation(user), programme: programme(user).name, period, generatedAt: now(), filters: filters(params), sandbox: user.sandbox, synthetic: user.demo, mixed: user.demo && hasManualImports(db, user) });
        return exportRows(res, 'trace-reconciliation-report', 'Trace reconciliation report', rows, params.get('format') || 'html');
      }
      case 'GET /api/policies': return json(res, 200, { items: user.demo ? policies : [] });
      case 'GET /api/ai/status': {
        const last = db.prepare(`SELECT created_at FROM case_events WHERE workspace = ? AND kind = 'analysis'
          AND json_extract(payload, '$.analysis.mode') = 'Local model analysis' ORDER BY created_at DESC LIMIT 1`).get(user.workspace);
        const evaluation = existsSync(liveEvaluationPath) ? JSON.parse(readFileSync(liveEvaluationPath, 'utf8')) : null;
        return json(res, 200, { ...await providerStatus(aiEnv), checkedAt: now(), lastSuccess: last?.created_at ?? null,
          evaluationStatus: evaluation?.status ?? 'not_run' });
      }
      case 'GET /api/evaluation/live': {
        return json(res, 200, existsSync(liveEvaluationPath) ? JSON.parse(readFileSync(liveEvaluationPath, 'utf8')) : { status: 'not_run' });
      }
      case 'GET /api/evaluation': {
        const path = [evaluations, resolve(root, 'data/evaluation/report.json'), resolve(root, 'data/evaluation/evaluation-report.json')].find(existsSync);
        return json(res, 200, path ? JSON.parse(readFileSync(path, 'utf8')) : { available: false, message: 'The synthetic evaluation has not been run.', liveMessage: 'Live AI evaluation has not been run.' });
      }
      default: break;
    }
    const template = pathname.match(/^\/api\/templates\/([a-z_]+)$/);
    if (template && req.method === 'GET') {
      const kind = getImportKind(template[1]);
      const rows = [importKinds[kind].fields];
      return exportRows(res, `trace-${kind}-template`, 'Trace source import template', rows, params.get('format') || 'csv');
    }
    const batchPath = pathname.match(/^\/api\/imports\/([\w-]+)\/(commit|rejected)$/);
    const deletePath = pathname.match(/^\/api\/imports\/source\/([a-z_]+)\/delete$/);
    if (deletePath && req.method === 'POST') {
      if (!publicDemo || !user.sandbox) throw appError(403, 'Source deletion is available in the file sandbox.');
      limit(user.workspace, 'imports', 12);
      return json(res, 200, deleteSandboxSource(db, user, deletePath[1]));
    }
    if (batchPath) {
      requireRole(user, 'administrator');
      const [, id, action] = batchPath;
      if (req.method === 'POST' && action === 'commit') {
        if (publicDemo && !user.sandbox) throw appError(403, 'Start a file sandbox to import records.');
        if (publicDemo) limit(user.workspace, 'imports', 12);
        return json(res, 201, commitImport(db, user, id));
      }
      if (req.method === 'GET' && action === 'rejected') return download(res, 'trace-rejected-records.csv', 'text/csv', rejectedRecords(db, user, id));
    }
    const casePath = pathname.match(/^\/api\/cases\/([^/]+)(?:\/(actions|analysis|browser-analysis|export))?$/);
    if (casePath) {
      requireRole(user, ...allowedEvidenceRoles);
      const [, encoded, action] = casePath;
      const id = decodeURIComponent(encoded);
      if (!keyPattern.test(id)) throw appError(404, 'Investigation case was not found.');
      if (req.method === 'GET' && !action) return json(res, 200, getCase(db, user, id));
      if (publicDemo && action === 'browser-analysis') {
        if (req.method === 'GET') return json(res, 200, browserInvestigationInput(getCase(db, user, id)));
        if (req.method === 'POST') {
          limit(user.workspace, 'analysis', 30);
          const { fingerprint, selection } = await body(req, 8192);
          const item = getCase(db, user, id);
          if (fingerprint !== item.evidenceFingerprint) throw appError(409, 'The case evidence changed. Request another investigation.');
          try { return json(res, 200, { analysis: renderBrowserInvestigation(item, selection) }); }
          catch { throw appError(422, 'The model selection did not pass evidence validation.'); }
        }
      }
      if (req.method === 'POST' && action === 'actions') {
        if (publicDemo) limit(user.workspace, 'actions', 30);
        return json(res, 200, changeCase(db, user, id, await body(req), users(user)));
      }
      if (req.method === 'POST' && action === 'analysis') {
        const input = await body(req);
        if (input.regenerate !== undefined && typeof input.regenerate !== 'boolean') throw appError(422, 'regenerate must be boolean.');
        const item = getCase(db, user, id);
        limit(publicDemo ? user.workspace : req.socket.remoteAddress, 'analysis', 30);
        const controller = new AbortController();
        const cancel = () => controller.abort();
        res.once('close', cancel);
        let assessment;
        try {
          assessment = await generateAssessment(item, {
            regenerate: input.regenerate === true, cacheScope: user.workspace, signal: controller.signal, env: aiEnv,
            allowExternal: !publicDemo && item.synthetic && !hasManualImports(db, user), bypassCache: publicDemo,
          });
        } finally { res.removeListener('close', cancel); }
        if (controller.signal.aborted) return;
        const analysisId = atomic(db, () => {
          const current = getCase(db, user, id);
          if (current.evidenceFingerprint !== item.evidenceFingerprint) {
            throw appError(409, 'Evidence changed during generation. Generate an analysis for the current case.');
          }
          const eventId = addEvent(db, user, id, 'analysis', { analysis: assessment });
          audit(db, user, 'case.analysis', 'case', id, null, { mode: assessment.mode, model: assessment.model, eventId });
          return eventId;
        });
        return json(res, 201, { analysis: { id: analysisId, ...assessment } });
      }
      if (req.method === 'GET' && action === 'export') {
        const item = getCase(db, user, id);
        const rows = [
          [`Trace investigation ${item.id}`], ['Organisation', organisation(user)], ['Programme', programme(user).name], ['Generated at (UTC)', now()],
          ['Data provenance', item.provenance], ['Case', item.id], ['Category', item.category], ['Case status', item.status], ['Priority', item.priority],
          ['Approval record', item.approvalId], ['Approved (NGN)', amountString(item.approved)], ['Confirmed (NGN)', amountString(item.confirmed)], ['Difference (NGN)', amountString(item.difference)], ['Gross exposure (NGN)', amountString(item.exposure)],
          [], ['Transaction', 'Provider', 'Status', 'Amount (NGN)', 'Transaction date'],
          ...item.transactions.map(row => [row.transaction_id, row.provider, row.transaction_status, amountString(row.transaction_amount_minor), row.transaction_date]),
          [], ['Evidence references', 'Type'], ...item.confirmationIds.map(value => [value, 'Confirmation']), ...item.complaintIds.map(value => [value, 'Complaint']),
          [], ['Timeline timestamp', 'Action', 'Actor', 'Note'], ...item.history.map(event => [event.createdAt, event.kind, event.actor, event.body]),
        ];
        return exportRows(res, `trace-${item.id.replace(/[^\w-]/g, '-')}`, `Trace investigation ${item.id}`, rows, params.get('format') || 'html');
      }
    }
    throw appError(404, 'API endpoint was not found.');
  }

  const server = createServer({ requestTimeout: 30_000, headersTimeout: 15_000 }, (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    const scriptPolicy = publicDemo && req.url.startsWith('/_next/static/') && req.url.split('?')[0].endsWith('.js');
    res.setHeader('Content-Security-Policy', scriptPolicy
      ? "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://huggingface.co https://*.hf.co https://raw.githubusercontent.com; worker-src 'self';"
      : "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    dispatch(req, res).catch(error => {
      if (res.headersSent || res.destroyed) return;
      const status = error.status || (error instanceof URIError ? 400 : 500);
      if (status === 500) process.stderr.write(`Trace API error (${error.name})\n`);
      json(res, status, { error: status === 500 ? 'Trace could not complete this request.' : error.message });
    });
  });
  server.once('close', () => { if (sweep) clearInterval(sweep); db.close(); });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8000);
  const host = process.env.TRACE_HOST || '127.0.0.1';
  createTraceServer().listen(port, host, () => process.stdout.write(`Trace is listening on http://${host}:${port}\n`));
}
