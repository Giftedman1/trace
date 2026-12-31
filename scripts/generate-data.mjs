import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { generateDataset } from '../shared/synthetic.mjs';

const { values } = parseArgs({
  options: {
    size: { type: 'string', default: '420' },
    cycles: { type: 'string', default: '6' },
    seed: { type: 'string', default: '7406' },
    'anomaly-rate': { type: 'string', default: '0.075' },
    out: { type: 'string', default: 'data/synthetic/quick' },
  },
});
const options = {
  size: Number(values.size), cycles: Number(values.cycles),
  seed: Number(values.seed), anomalyRate: Number(values['anomaly-rate']),
};
const destination = resolve(values.out);
const records = generateDataset(options);
const headers = {
  'beneficiaries.csv': ['beneficiary_id', 'synthetic_display_name', 'state', 'lga', 'registration_date', 'programme_id', 'eligibility_status'],
  'approved_payments.csv': [
    'approval_id', 'beneficiary_id', 'programme_id', 'payment_cycle', 'approved_amount', 'approval_date',
    'currency', 'approval_status', 'authorized_deduction', 'installments_allowed', 'authorized_wait_days', 'corrected_reference',
  ],
  'provider_transactions.csv': [
    'transaction_id', 'approval_reference', 'beneficiary_id', 'provider', 'transaction_amount', 'transaction_date',
    'transaction_status', 'settlement_date', 'payment_reference', 'currency', 'programme_id', 'payment_cycle', 'reverses_transaction_id',
  ],
  'payment_confirmations.csv': [
    'confirmation_id', 'transaction_id', 'beneficiary_id', 'confirmation_date', 'confirmed_amount', 'confirmation_status', 'confirmation_reference',
  ],
  'complaints.csv': [
    'complaint_id', 'beneficiary_id', 'related_transaction_id', 'complaint_date',
    'complaint_text', 'complaint_category', 'resolution_status',
  ],
  'ground_truth.csv': ['entity_type', 'entity_id', 'category', 'related_approval_id', 'scenario'],
  'historical_investigations.csv': ['case_id', 'approval_id', 'status', 'resolved_at', 'note', 'recovered_amount'],
};
const fileRows = {
  'beneficiaries.csv': records.beneficiaries,
  'approved_payments.csv': records.approvals,
  'provider_transactions.csv': records.transactions,
  'payment_confirmations.csv': records.confirmations,
  'complaints.csv': records.complaints,
  'ground_truth.csv': records.ground_truth,
  'historical_investigations.csv': records.historical_investigations,
};
const amountFields = {
  approved_amount: 'approved_amount_minor', authorized_deduction: 'authorized_deduction_minor',
  transaction_amount: 'transaction_amount_minor', confirmed_amount: 'confirmed_amount_minor', recovered_amount: 'recovered_minor',
};

function serializeField(row, field) {
  const minorKey = amountFields[field];
  if (minorKey) {
    const minor = row[minorKey];
    return `${Math.trunc(minor / 100)}.${String(minor % 100).padStart(2, '0')}`;
  }
  const value = String(row[field] ?? '');
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

mkdirSync(destination, { recursive: true });
for (const [name, rows] of Object.entries(fileRows)) {
  const columns = headers[name];
  const lines = rows.map((row) => columns.map((column) => serializeField(row, column)).join(','));
  writeFileSync(resolve(destination, name), `${[columns.join(','), ...lines].join('\n')}\n`);
}
const manifest = {
  synthetic: true,
  organisation: 'Trace Demonstration Organisation',
  programme: 'Community Support Programme',
  country: 'Nigeria',
  ...options,
  files: Object.fromEntries(Object.entries(fileRows).map(([name, rows]) => [name, rows.length])),
};
writeFileSync(resolve(destination, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote ${options.size.toLocaleString('en-US')} synthetic beneficiaries and ${records.approvals.length.toLocaleString('en-US')} approvals to ${destination}.`);
