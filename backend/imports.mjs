import { createHash } from 'node:crypto';
import { parse as parseCsv } from 'csv-parse/sync';
import { sourceKeys } from './store.mjs';
import { readWorkbook } from './workbook.mjs';

export const importKinds = {
  beneficiaries: { required: ['beneficiary_id', 'state'], fields: ['beneficiary_id', 'synthetic_display_name', 'state', 'lga', 'registration_date', 'programme_id', 'eligibility_status'] },
  approvals: { required: ['approval_id', 'beneficiary_id', 'payment_cycle', 'approved_amount', 'approval_date', 'currency'], fields: ['approval_id', 'beneficiary_id', 'programme_id', 'payment_cycle', 'approved_amount', 'approval_date', 'currency', 'approval_status', 'authorized_deduction', 'installments_allowed', 'authorized_wait_days', 'corrected_reference'] },
  transactions: { required: ['transaction_id', 'provider', 'transaction_amount', 'transaction_date', 'transaction_status', 'currency'], fields: ['transaction_id', 'approval_reference', 'beneficiary_id', 'programme_id', 'provider', 'transaction_amount', 'transaction_date', 'transaction_status', 'settlement_date', 'payment_reference', 'currency', 'payment_cycle', 'reverses_transaction_id'] },
  confirmations: { required: ['confirmation_id', 'transaction_id', 'confirmation_date'], fields: ['confirmation_id', 'transaction_id', 'confirmation_date', 'confirmation_status', 'confirmation_reference', 'beneficiary_id', 'confirmed_amount', 'currency'] },
  complaints: { required: ['complaint_id', 'beneficiary_id', 'complaint_date', 'complaint_text', 'complaint_category'], fields: ['complaint_id', 'beneficiary_id', 'related_transaction_id', 'complaint_date', 'complaint_text', 'complaint_category', 'resolution_status'] },
};

export const maxUpload = 12 * 1024 * 1024;
export const sandboxUpload = 2 * 1024 * 1024;
export const sandboxRows = 1000;
export const maxRows = 70_000;
const idFormat = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,79}$/;
const cycles = /^20\d\d-(0[1-9]|1[0-2])$/;
const dates = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function appError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function minorUnits(value, { allowZero = false } = {}) {
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(String(value))) throw new Error('Use a positive amount with up to two decimal places.');
  const [whole, fractional = ''] = String(value).split('.');
  const minor = Number(whole) * 100 + Number(fractional.padEnd(2, '0'));
  if (minor > 10_000_000_000 || (!allowZero && minor === 0)) throw new Error('Amount is outside the supported range.');
  return minor;
}

export function amountString(minor) {
  const absolute = Math.abs(minor);
  return `${minor < 0 ? '-' : ''}${Math.floor(absolute / 100)}.${String(absolute % 100).padStart(2, '0')}`;
}

export function readCsv(buffer, rowLimit = maxRows, columnLimit = 75) {
  const source = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  if (source.includes('\u0000')) throw new Error('CSV must be UTF-8 text.');
  const rows = [];
  let row = [], cell = '', quoted = false, closed = false, line = 1, sourceRow = 1;
  const endCell = () => {
    if (row.length >= columnLimit) throw new Error(`Files can have at most ${columnLimit} columns.`);
    row.push(cell);
    cell = '';
    closed = false;
  };
  const endRow = () => {
    endCell();
    if (row.some(value => value.trim())) {
      Object.defineProperty(row, 'sourceRow', { value: sourceRow });
      rows.push(row);
    }
    if (rows.length > rowLimit + 1) throw new Error(`Files can have at most ${rowLimit} data rows.`);
    row = [];
  };
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"') {
        if (source[index + 1] === '"') { cell += '"'; index += 1; }
        else { quoted = false; closed = true; }
      } else {
        cell += character;
        if (character === '\n' || (character === '\r' && source[index + 1] !== '\n')) line += 1;
      }
    } else if (character === ',') endCell();
    else if (character === '\r' || character === '\n') {
      endRow();
      if (character === '\r' && source[index + 1] === '\n') index += 1;
      line += 1;
      sourceRow = line;
    } else if (character === '"' && !cell && !closed) quoted = true;
    else if (character === '"' || closed) throw new Error('CSV contains an incorrectly quoted field.');
    else cell += character;
    if (cell.length > 10_000) throw new Error('A field exceeds the 10,000 character limit.');
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field.');
  if (row.length || cell || closed) endRow();
  return rows;
}

function readSandboxCsv(buffer, rowLimit, columnLimit) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  if (text.includes('\u0000')) throw new Error('CSV must be UTF-8 text.');
  let dataRows = 0;
  let previousLine = 0;
  return parseCsv(text, {
    bom: true, info: true, relax_column_count: true, max_record_size: 40_000, skip_empty_lines: true,
    on_record({ record, info }) {
      const row = previousLine + 1;
      previousLine = info.lines;
      if (!record.some(value => value.trim())) return null;
      if (++dataRows > rowLimit + 1) throw new Error(`Files can have at most ${rowLimit} data rows.`);
      if (record.length > columnLimit || record.some(value => value.length > 10_000)) throw new Error(`Use at most ${columnLimit} columns and 10,000 characters per field.`);
      return Object.defineProperty(record, 'sourceRow', { value: row });
    },
  });
}

function normalizeKind(kind) {
  return ({ approved_payments: 'approvals', provider_transactions: 'transactions', payment_confirmations: 'confirmations' })[kind] ?? kind;
}

export function getImportKind(kind) {
  const key = normalizeKind(kind);
  if (!Object.hasOwn(importKinds, key)) throw appError(400, 'Choose a supported data source type.');
  return key;
}

export function normalizeTransactionStatus(value) {
  const status = String(value ?? '').trim().toLowerCase();
  const alternatives = { success: 'successful', settled: 'successful', completed: 'successful', paid: 'successful', rejected: 'failed' };
  return Object.hasOwn(alternatives, status) ? alternatives[status] : status;
}

function normalizeDate(value, spreadsheet) {
  if (spreadsheet && /^\d{5}$/.test(value)) {
    return new Date(Date.UTC(1899, 11, 30) + Number(value) * 86_400_000).toISOString().slice(0, 10);
  }
  return value;
}

function validateRecord(record, kind, spreadsheet, directAmounts) {
  for (const field of importKinds[kind].required) {
    if (!record[field]) throw new Error(`${field} is required.`);
  }
  for (const [field, value] of Object.entries(record)) {
    if (!value) continue;
    if ((field.endsWith('_id') || field.endsWith('_reference')) && !idFormat.test(value)) {
      throw new Error(`${field} must be a valid identifier.`);
    }
    if (field.endsWith('_date')) {
      const date = normalizeDate(value, spreadsheet);
      if (!dates.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
        throw new Error(`${field} must be a valid YYYY-MM-DD date.`);
      }
      record[field] = date;
    }
    if (value.length > (field === 'complaint_text' ? 2_000 : 160)) throw new Error(`${field} is too long.`);
  }
  if (record.payment_cycle && !cycles.test(record.payment_cycle)) throw new Error('payment_cycle must be YYYY-MM.');
  if (record.currency && record.currency.toUpperCase() !== 'NGN') throw new Error('currency must be NGN.');
  if (record.currency) record.currency = 'NGN';
  if (kind === 'beneficiaries' || kind === 'approvals' || kind === 'transactions') record.programme_id ||= 'CSP-NG';
  if (record.programme_id && record.programme_id !== 'CSP-NG') throw new Error('programme_id must be CSP-NG for this workspace.');
  if (kind === 'approvals') {
    record.approval_status = (record.approval_status || 'approved').toLowerCase();
    if (record.approval_status !== 'approved') throw new Error('Only approved payment schedules belong in this file.');
  }
  if (kind === 'transactions') {
    record.transaction_status = normalizeTransactionStatus(record.transaction_status);
    if (!['successful', 'failed', 'pending', 'reversed', 'reversal'].includes(record.transaction_status)) {
      throw new Error('transaction_status must be successful, failed, pending, reversed or reversal.');
    }
    if (record.transaction_status === 'reversal' && !record.reverses_transaction_id) throw new Error('A reversal must reference its original transaction.');
    if (record.settlement_date && record.settlement_date < record.transaction_date) throw new Error('settlement_date precedes transaction_date.');
  }
  for (const field of ['approved_amount', 'transaction_amount', 'confirmed_amount', 'authorized_deduction']) {
    if (!record[field]) continue;
    if (directAmounts.has(field)) {
      if (!/^\d{1,11}$/.test(record[field]) || Number(record[field]) > 10_000_000_000 || (!Number(record[field]) && field !== 'authorized_deduction')) {
        throw new Error(`${field}_minor must contain valid integer kobo.`);
      }
      record[`${field}_minor`] = Number(record[field]);
    } else record[`${field}_minor`] = minorUnits(record[field], { allowZero: field === 'authorized_deduction' });
    delete record[field];
  }
  if (record.authorized_deduction_minor > record.approved_amount_minor) throw new Error('Authorised deduction exceeds the approval.');
  if (record.installments_allowed) {
    if (!/^(yes|no|true|false|1|0)$/i.test(record.installments_allowed)) throw new Error('installments_allowed requires yes or no.');
    record.installments_allowed = /^(yes|true|1)$/i.test(record.installments_allowed);
  }
  if (record.authorized_wait_days) {
    if (!/^\d{1,2}$/.test(record.authorized_wait_days)) throw new Error('authorized_wait_days requires 0–99 days.');
    record.authorized_wait_days = Number(record.authorized_wait_days);
  }
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== ''));
}

function detectType(values) {
  const nonempty = values.filter(Boolean);
  if (!nonempty.length) return 'empty';
  if (nonempty.every(value => dates.test(value))) return 'date';
  if (nonempty.every(value => /^[+-]?\d+(\.\d+)?$/.test(value))) return 'number';
  if (nonempty.every(value => /^(true|false|yes|no)$/i.test(value))) return 'boolean';
  return 'text';
}

export function parseImport(input, source, { sandbox = false } = {}) {
  const kind = getImportKind(input.kind);
  const filename = String(input.filename ?? '').split(/[\\/]/).at(-1).replace(/[\x00-\x1f\x7f]/g, '_').slice(0, 180);
  const uploadLimit = sandbox ? sandboxUpload : maxUpload;
  const rowLimit = sandbox ? sandboxRows : maxRows;
  const columnLimit = sandbox ? 40 : 75;
  const sizeMessage = `Upload a CSV or XLSX file no larger than ${uploadLimit / 1024 ** 2} MB.`;
  if (!/\.(csv|xlsx)$/i.test(filename) || typeof input.content !== 'string' || input.content.length > Math.ceil(uploadLimit / 3) * 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(input.content)) {
    throw appError(400, sizeMessage);
  }
  const buffer = Buffer.from(input.content, 'base64');
  if (!buffer.length || buffer.length > uploadLimit) throw appError(400, sizeMessage);
  const spreadsheet = /\.xlsx$/i.test(filename);
  let table;
  try { table = spreadsheet ? readWorkbook(buffer, rowLimit + 1, { sandbox, columnLimit }) : sandbox ? readSandboxCsv(buffer, rowLimit, columnLimit) : readCsv(buffer); }
  catch (error) {
    const message = sandbox && typeof error.code === 'string' ? 'Check the UTF-8 encoding, delimiters, quotation marks and row lengths.' : error.message;
    throw appError(422, `Unable to read ${spreadsheet ? 'XLSX' : 'CSV'}: ${message}`);
  }
  const [heading = [], ...records] = table;
  const columns = Array.from(heading, value => String(value ?? '').trim());
  const canonicalHeaders = columns.map(name => name.toLowerCase().replace(/[ -]/g, '_'));
  if (!columns.length || columns.some(value => !value) || new Set(canonicalHeaders).size !== columns.length) {
    throw appError(422, 'The first row must contain unique, nonempty column names.');
  }
  const spec = importKinds[kind];
  const mapping = Object.create(null);
  const indices = Object.create(null);
  const directAmounts = new Set();
  for (const field of spec.fields) {
    const requested = Object.hasOwn(input.mapping ?? {}, field) ? input.mapping[field] : undefined;
    const acceptsMinor = field.endsWith('_amount') || field === 'authorized_deduction';
    const index = requested === '' ? -1 : requested !== undefined ? columns.indexOf(requested) :
      canonicalHeaders.indexOf(field) >= 0 ? canonicalHeaders.indexOf(field) :
      acceptsMinor ? canonicalHeaders.indexOf(`${field}_minor`) : -1;
    if (index < 0) continue;
    mapping[field] = columns[index];
    indices[field] = index;
    if (canonicalHeaders[index] === `${field}_minor`) directAmounts.add(field);
  }
  const missing = spec.required.filter(field => !(field in indices));
  const used = Object.values(indices);
  if (new Set(used).size !== used.length) missing.push('Choose a different source column for each mapped field.');
  const key = sourceKeys[kind];
  const seen = new Set(source[kind].map(record => record[key]));
  const beneficiaries = new Set(source.beneficiaries.map(record => record.beneficiary_id));
  const transactions = new Set(source.transactions.map(record => record.transaction_id));
  const approvalCycles = new Map(source.approvals.map(record => [record.approval_id, record.payment_cycle]));
  const accepted = [];
  const rejected = [];
  let unrecognisedBeneficiaries = 0;
  let inconsistentCycles = 0;
  if (!missing.length) for (const [index, row] of records.entries()) {
    const record = Object.fromEntries(Object.entries(indices).map(([field, position]) => [field, String(row[position] ?? '').trim()]));
    try {
      if (row.length > columns.length) throw new Error('Row contains more cells than the header.');
      validateRecord(record, kind, spreadsheet, directAmounts);
      if (seen.has(record[key])) throw new Error(`${key} already exists in the file or workspace.`);
      if (kind === 'approvals' || kind === 'complaints') {
        if (!beneficiaries.has(record.beneficiary_id)) throw new Error('Import the referenced beneficiary first.');
      }
      if (kind === 'confirmations' && !transactions.has(record.transaction_id)) throw new Error('Import the referenced transaction first.');
      if (kind === 'complaints' && record.related_transaction_id && !transactions.has(record.related_transaction_id)) throw new Error('The complaint references an unknown transaction.');
      if (kind === 'transactions') {
        if (record.beneficiary_id && !beneficiaries.has(record.beneficiary_id)) unrecognisedBeneficiaries += 1;
        const approvalCycle = approvalCycles.get(record.approval_reference);
        if (record.payment_cycle && approvalCycle && record.payment_cycle !== approvalCycle) inconsistentCycles += 1;
      }
      seen.add(record[key]);
      accepted.push({ ...Object.fromEntries(Object.entries(record).filter(([, value]) => value !== '')), source_row: row.sourceRow ?? index + 2 });
    } catch (error) { rejected.push({ row: row.sourceRow ?? index + 2, error: error.message, cells: row }); }
  }
  return {
    kind, filename, checksum: createHash('sha256').update(buffer).digest('hex'), columns, mapping,
    required: spec.required, fields: spec.fields, missing, total: records.length, accepted, rejected,
    warnings: [
      unrecognisedBeneficiaries && `${unrecognisedBeneficiaries} transactions have unrecognised beneficiary IDs and will remain available for reconciliation review.`,
      inconsistentCycles && `${inconsistentCycles} transactions have payment cycles that disagree with their referenced approvals. The discrepancy will be reviewed during reconciliation.`,
    ].filter(Boolean),
    rows: records.slice(0, 8), types: Object.fromEntries(columns.map((name, index) => [name, detectType(records.slice(0, 25).map(row => row[index]))])),
  };
}

export function csvText(rows) {
  return rows.map(row => row.map(item => {
    const value = String(item ?? '');
    // Preserve decimal negatives as numeric cells while neutralizing untrusted text.
    const safe = typeof item !== 'number' && /^[\s\u0000-\u001f]*[=+@\-＝＋－＠\t\r\n]/.test(value) && !/^-\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  }).join(',')).join('\r\n') + '\r\n';
}
