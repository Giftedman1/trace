const operations = [
  ['get', '/health', 'Check application and database availability', false],
  ['get', '/api/meta', 'Read session and programme metadata. Set requireSession=1 to require an existing session.', false, null, ['requireSession']],
  ['post', '/api/auth/demo', 'Open a private synthetic demonstration session', false],
  ['post', '/api/auth/login', 'Sign in with a configured account', false, ['username', 'password']],
  ['post', '/api/auth/logout', 'End the current browser session', false],
  ['get', '/api/dashboard', 'Get filtered metrics, charts and case highlights', true, null, ['programme','cycle','state','provider','from','to']],
  ['get', '/api/programmes', 'List available programmes'],
  ['get', '/api/beneficiaries', 'List anonymised beneficiary records (administrator)', true, null, ['page','limit','q','state']],
  ['get', '/api/transactions', 'Search and filter transaction records (administrator)', true, null, ['page','limit','q','cycle','state','provider','status','from','to']],
  ['get', '/api/cases', 'Search the investigation queue', true, null, ['page','limit','q','cycle','state','provider','from','to','category','priority','status','assignee','minExposure','maxExposure','sort','direction']],
  ['get', '/api/cases/{id}', 'Get case, evidence and review history'],
  ['post', '/api/cases/{id}/actions', 'Record a case transition, assignment, note, evidence request, recovery, reviewed link or analysis feedback', true, ['action']],
  ['post', '/api/cases/{id}/analysis', 'Generate a grounded investigation assessment'],
  ['get', '/api/ai/status', 'Check the configured model and local provider health'],
  ['get', '/api/evaluation/live', 'Read recorded local AI evaluation metrics and synthetic examples'],
  ['get', '/api/cases/{id}/export', 'Download a print-ready investigation report'],
  ['get', '/api/imports', 'Read import history (administrator)'],
  ['post', '/api/imports/preview', 'Validate an uploaded base64 CSV or XLSX file (administrator)', true, ['kind','filename','content']],
  ['get', '/api/imports/{id}/rejected', 'Download rejected import records (administrator)'],
  ['post', '/api/imports/{id}/commit', 'Commit the validated records from a preview (administrator)'],
  ['get', '/api/templates/{kind}', 'Download a source template', true, null, ['format']],
  ['get', '/api/reconciliation', 'Read reconciliation run history'],
  ['post', '/api/reconciliation/run', 'Reconcile current sources and update the case queue (administrator)'],
  ['post', '/api/optimization', 'Compare queues for an investigation budget', true, ['hours','investigators','durationMinutes']],
  ['get', '/api/reports', 'Export a filtered reconciliation report', true, null, ['format','cycle','state','provider','from','to']],
  ['get', '/api/evaluation', 'Read the held-out synthetic evaluation report'],
  ['get', '/api/audit', 'Read the workspace audit log (administrator)', true, null, ['page','limit','user','action','entity','from','to','q']],
  ['get', '/api/policies', 'Read the synthetic demonstration policy library'],
];

export function escapeHtml(value) {
  const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, character => escapes[character]);
}

export function markup(title, content) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>body{font:15px/1.6 system-ui;color:#172b27;padding:2rem;max-width:74rem;margin:auto}h1{color:#103b32}table{border-collapse:collapse;width:100%;margin:1.5rem 0}td,th{padding:.6rem .8rem;border-bottom:1px solid #dae7e1;text-align:left;vertical-align:top}th{background:#eaf2ed}code{color:#08523c}a{color:#08775b}@media print{body{padding:0}tr{break-inside:avoid}}</style><main><h1>${escapeHtml(title)}</h1>${content}</main></html>`;
}

export function apiDocs() {
  const rows = operations.map(([method, path, purpose]) => `<tr><td>${method.toUpperCase()}</td><td><code>${escapeHtml(path)}</code></td><td>${escapeHtml(purpose)}</td></tr>`).join('');
  return markup('Trace API reference', '<p>API money fields use integer kobo. CSV templates use decimal Naira. Authentication uses an HTTP-only session cookie.</p><p><a href="/api/openapi.json">OpenAPI definition</a></p><table><thead><tr><th>Method</th><th>Endpoint</th><th>Purpose</th></tr></thead><tbody>' + rows + '</tbody></table>');
}

export function openApi() {
  const paths = {};
  for (const [method, path, summary, authenticated = true, fields, query = []] of operations) {
    const pathParams = [...path.matchAll(/\{(\w+)\}/g)].map(match => ({ name: match[1], in: 'path', required: true, schema: { type: 'string' } }));
    (paths[path] ??= {})[method] = {
      summary, security: authenticated ? [{ session: [] }] : [],
      parameters: [...pathParams, ...query.map(name => ({ name, in: 'query', schema: { type: 'string' } }))],
      ...(fields ? { requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: fields } } } } } : {}),
      responses: { 200: { description: 'Successful response' }, 201: { description: 'Record created' }, 400: { description: 'Malformed query or request body' }, 401: { description: 'Valid session required' }, 403: { description: 'Forbidden action' }, 404: { description: 'Record not found' }, 409: { description: 'Conflict with existing records' }, 422: { description: 'Validation error' } },
    };
  }
  return { openapi: '3.1.0', info: { title: 'Trace API', version: '1.0.0', description: 'Money is in integer Nigerian kobo unless explicitly noted.' }, paths, components: { securitySchemes: { session: { type: 'apiKey', in: 'cookie', name: 'trace_session' } } } };
}
