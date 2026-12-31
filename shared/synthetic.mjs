const GEOGRAPHY = [
  ['Kwara', ['Ilorin West', 'Ifelodun', 'Offa']],
  ['Lagos', ['Alimosho', 'Ikorodu', 'Epe', 'Badagry']],
  ['Kaduna', ['Zaria', 'Chikun', 'Kachia']],
  ['Kano', ['Dala', 'Tarauni', 'Rano', 'Wudil']],
  ['Oyo', ['Ibadan North', 'Ogbomoso North', 'Iseyin']],
  ['Ogun', ['Abeokuta South', 'Ijebu Ode', 'Ado-Odo/Ota']],
  ['Osun', ['Osogbo', 'Ife Central', 'Ilesa East']],
  ['FCT', ['Abuja Municipal', 'Bwari', 'Gwagwalada']],
  ['Rivers', ['Obio/Akpor', 'Port Harcourt', 'Eleme']],
  ['Benue', ['Makurdi', 'Gboko', 'Otukpo']],
];
const DISTRIBUTION = [0.13, 0.15, 0.11, 0.12, 0.095, 0.095, 0.07, 0.08, 0.08, 0.07];
const PROVIDERS = ['SahelPay', 'Coastline Transfer', 'Aster Mobile', 'Civic Remit'];
const ANOMALIES = [
  'missing', 'underpaid', 'overpaid', 'export_duplicate', 'multiple_transfers', 'failed',
  'pending', 'delayed', 'reversed', 'unapproved', 'invalid_reference', 'typo', 'wrong_cycle', 'complaint',
];
const LEGITIMATE = ['instalment', 'retry', 'corrected_reference', 'deduction', 'timely', 'replacement'];
const CATEGORY = {
  missing: 'MISSING_PAYMENT', underpaid: 'UNDERPAYMENT', overpaid: 'OVERPAYMENT',
  export_duplicate: 'POSSIBLE_DUPLICATE', multiple_transfers: 'POSSIBLE_DUPLICATE',
  failed: 'FAILED_PAYMENT', pending: 'PENDING_PAYMENT', delayed: 'DELAYED_SETTLEMENT',
  reversed: 'REVERSED_PAYMENT', complaint: 'COMPLAINT_CONFLICT',
};
const PROGRAMME = 'CSP-NG';
const pick = (items, number) => items[Math.floor(number * items.length)];
const pad = (value, length = 2) => String(value).padStart(length, '0');

function randomSource(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function geography(number) {
  let remaining = number;
  for (let index = 0; index < GEOGRAPHY.length - 1; index++) {
    remaining -= DISTRIBUTION[index];
    if (remaining < 0) return GEOGRAPHY[index];
  }
  return GEOGRAPHY.at(-1);
}

export function generateDataset({ size = 420, cycles = 6, seed = 7406, anomalyRate = 0.075 } = {}) {
  if (!Number.isSafeInteger(size) || size < 1 || size > 50_000 ||
      !Number.isSafeInteger(cycles) || cycles < 1 || cycles > 12 ||
      !Number.isSafeInteger(seed) || !Number.isFinite(anomalyRate) || anomalyRate < 0 || anomalyRate > 1) {
    throw new RangeError('Use 1–50,000 beneficiaries, 1–12 cycles, an integer seed and an anomaly rate between 0 and 1.');
  }
  const random = randomSource(seed);
  const beneficiaries = [];
  const approvals = [];
  const transactions = [];
  const confirmations = [];
  const complaints = [];
  const ground_truth = [];
  const historical_investigations = [];

  for (let index = 1; index <= size; index++) {
    const [state, areas] = geography(random());
    const beneficiary_id = `BNF-${pad(index, 6)}`;
    beneficiaries.push({
      beneficiary_id,
      synthetic_display_name: `Synthetic participant ${pad(index, 6)}`,
      state,
      lga: pick(areas, random()),
      registration_date: `2025-${pad(9 + Math.floor(random() * 4))}-${pad(1 + Math.floor(random() * 26))}`,
      programme_id: PROGRAMME,
      eligibility_status: 'eligible',
    });
  }

  for (let month = 1; month <= cycles; month++) {
    const payment_cycle = `2026-${pad(month)}`;
    const day = (number) => `${payment_cycle}-${pad(number)}`;
    for (const beneficiary of beneficiaries) {
      const { beneficiary_id } = beneficiary;
      const serial = beneficiary_id.slice(4);
      const approval_id = `APR-${pad(month)}-${serial}`;
      const amount = pick([2_000_000, 2_500_000, 3_000_000, 3_500_000, 4_000_000, 5_000_000], random());
      const provider = pick(PROVIDERS, random());
      const sample = random();
      const scenario = sample < anomalyRate ? pick(ANOMALIES, random()) :
        sample < anomalyRate + 0.08 ? pick(LEGITIMATE, random()) : 'standard';
      const payoutDay = 6 + Math.floor(random() * 4);
      const approval = {
        approval_id, beneficiary_id, programme_id: PROGRAMME, payment_cycle, approved_amount_minor: amount,
        approval_date: day(5), currency: 'NGN', approval_status: 'approved', authorized_deduction_minor: 0,
        installments_allowed: false, authorized_wait_days: 7, corrected_reference: '',
      };
      approvals.push(approval);
      const makeTransaction = (suffix = '01', overrides = {}) => {
        const transaction_id = `TX-${pad(month)}-${serial}-${suffix}`;
        const row = {
          transaction_id, approval_reference: approval_id, beneficiary_id, programme_id: PROGRAMME,
          provider, transaction_amount_minor: amount, transaction_date: day(payoutDay),
          transaction_status: 'success', settlement_date: day(payoutDay + 1), payment_reference: `REF-${transaction_id}`,
          currency: 'NGN', payment_cycle, reverses_transaction_id: '', ...overrides,
        };
        transactions.push(row);
        if (row.transaction_status === 'success' && suffix !== 'COPY') {
          confirmations.push({
            confirmation_id: `CNF-${transaction_id}`, transaction_id, beneficiary_id: row.beneficiary_id,
            confirmation_date: row.settlement_date, confirmed_amount_minor: row.transaction_amount_minor,
            confirmation_status: 'confirmed', confirmation_reference: `PROVIDER-${transaction_id}`,
          });
        }
        return row;
      };
      const truth = (entity_type, entity_id, category, related_approval_id = '') => {
        ground_truth.push({ entity_type, entity_id, category, related_approval_id, scenario });
      };
      let approvalCategory = CATEGORY[scenario] || 'MATCHED';
      switch (scenario) {
        case 'missing':
          break;
        case 'underpaid':
          makeTransaction('01', { transaction_amount_minor: amount - 500_000 });
          break;
        case 'overpaid':
          makeTransaction('01', { transaction_amount_minor: amount + 750_000 });
          break;
        case 'export_duplicate': {
          const original = makeTransaction();
          makeTransaction('COPY', { payment_reference: original.payment_reference });
          break;
        }
        case 'multiple_transfers':
          makeTransaction();
          makeTransaction('02', { transaction_amount_minor: Math.floor(amount / 2) });
          break;
        case 'failed':
          makeTransaction('01', { transaction_status: 'failed', settlement_date: '' });
          break;
        case 'pending':
          makeTransaction('01', { transaction_status: 'pending', settlement_date: '' });
          break;
        case 'delayed':
          makeTransaction('01', { settlement_date: day(25) });
          break;
        case 'reversed':
          makeTransaction('01', { transaction_status: 'reversed', settlement_date: '' });
          break;
        case 'unapproved': {
          makeTransaction();
          const row = makeTransaction('X', { approval_reference: '', beneficiary_id: '', transaction_amount_minor: 875_000 });
          truth('transaction', row.transaction_id, 'UNAPPROVED_TRANSACTION');
          break;
        }
        case 'invalid_reference': {
          const row = makeTransaction('01', { approval_reference: `UNRESOLVED-${approval_id}` });
          truth('transaction', row.transaction_id, 'AMBIGUOUS_MATCH', approval_id);
          approvalCategory = 'MISSING_PAYMENT';
          break;
        }
        case 'typo': {
          const row = makeTransaction('01', { approval_reference: '', beneficiary_id: `BNFX-${serial}` });
          truth('transaction', row.transaction_id, 'AMBIGUOUS_MATCH', approval_id);
          approvalCategory = 'MISSING_PAYMENT';
          break;
        }
        case 'wrong_cycle': {
          const row = makeTransaction('01', { payment_cycle: `2026-${pad(month === 12 ? 11 : month + 1)}` });
          truth('transaction', row.transaction_id, 'IDENTIFIER_MISMATCH', approval_id);
          approvalCategory = 'MISSING_PAYMENT';
          break;
        }
        case 'complaint': {
          const row = makeTransaction();
          complaints.push({
            complaint_id: `CMP-${pad(month)}-${serial}`, beneficiary_id, related_transaction_id: row.transaction_id,
            complaint_date: day(17), complaint_text: 'Synthetic participant reported no receipt despite a provider success record.',
            complaint_category: 'non_receipt', resolution_status: 'open',
          });
          break;
        }
        case 'instalment':
          approval.installments_allowed = true;
          makeTransaction('01', { transaction_amount_minor: amount / 2 });
          makeTransaction('02', { transaction_amount_minor: amount / 2, transaction_date: day(payoutDay + 1) });
          break;
        case 'retry':
          makeTransaction('01', { transaction_status: 'failed', settlement_date: '' });
          makeTransaction('02', { transaction_date: day(payoutDay + 1) });
          break;
        case 'corrected_reference':
          approval.corrected_reference = `CORR-${approval_id}`;
          makeTransaction('01', { approval_reference: approval.corrected_reference });
          break;
        case 'deduction':
          approval.authorized_deduction_minor = 25_000;
          makeTransaction('01', { transaction_amount_minor: amount - approval.authorized_deduction_minor });
          break;
        case 'timely':
          makeTransaction('01', { settlement_date: day(12) });
          break;
        case 'replacement': {
          const original = makeTransaction();
          makeTransaction('REV', {
            reverses_transaction_id: original.transaction_id, transaction_status: 'reversal',
            transaction_date: day(payoutDay + 1), settlement_date: '',
          });
          makeTransaction('Z', { transaction_date: day(payoutDay + 2), settlement_date: day(payoutDay + 3) });
          break;
        }
        default:
          makeTransaction();
      }
      truth('approval', approval_id, approvalCategory);
      if (month < cycles && approvalCategory !== 'MATCHED' && random() < 0.08) {
        const recoveredMinor = scenario === 'overpaid' ? 750_000 :
          scenario === 'multiple_transfers' ? Math.floor(amount / 4) : 0;
        historical_investigations.push({
          case_id: `TRC-A-${approval_id}`, approval_id,
          status: 'Resolved', resolved_at: day(27),
          note: recoveredMinor
            ? 'Synthetic historical review. A simulated provider adjustment was verified in the training exercise.'
            : 'Synthetic historical review. Source evidence was recorded for the training exercise.',
          recovered_minor: recoveredMinor,
        });
      }
    }
  }
  return { beneficiaries, approvals, transactions, confirmations, complaints, ground_truth, historical_investigations };
}
