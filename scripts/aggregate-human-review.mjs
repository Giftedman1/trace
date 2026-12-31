import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { readCsv } from '../backend/imports.mjs';
import { readWorkbook } from '../backend/workbook.mjs';

const { values } = parseArgs({ options: { workbook: { type: 'string' }, export: { type: 'boolean' } } });
const review = new URL('../evaluation/human-review/', import.meta.url);
const key = JSON.parse(readFileSync(new URL('blinding-key.json', review)));
const run = JSON.parse(readFileSync(new URL(`../evaluation/results/runs/${key.runId}.json`, import.meta.url)));
const [header, ...blinded] = readWorkbook(readFileSync(new URL('blinded-review.xlsx', review)), 25);
const [, ...exportedKey] = readCsv(readFileSync(new URL('unblinding-key.csv', review)));
const criteria = ['Accuracy', 'Clarity', 'Relevance', 'Actionability', 'Uncertainty', 'Completeness', 'Usefulness'];
const scoreHeader = ['review_id', ...criteria.flatMap(label => [`response_1_${label.toLowerCase()}`, `response_2_${label.toLowerCase()}`]),
  'preferred_position', 'comment_present'];
const serialize = analysis => [analysis.summary, ...analysis.observations.map(item => item.text), ...analysis.possibleExplanations,
  ...analysis.missingInformation, ...analysis.verificationSteps.map(item => item.text), analysis.uncertainty].join('\n');

assert.equal(run.status, 'complete');
assert.equal(run.id, key.runId);
assert.deepEqual(run.systems, ['A', 'C']);
assert.equal(key.assignments.length, 20);
assert.equal(blinded.length, 20);
const eligible = run.rows.filter(row => row.systems.C.analysis.modelValidated).slice(0, 20);
let randomState = run.dataset.seed;
for (const [index, assignment] of key.assignments.entries()) {
  const row = eligible[index];
  const fixture = run.datasetManifest.find(item => item.id === row.id);
  const { approvedMinor, confirmedMinor, differenceMinor, statuses } = row.expected;
  assert.equal(assignment.id, `R-${index + 1}`);
  assert.equal(assignment.case, row.id);
  assert.deepEqual([approvedMinor, confirmedMinor, differenceMinor], [fixture.approvedMinor, fixture.confirmedMinor, fixture.differenceMinor]);
  const csv = exportedKey[index];
  assert.deepEqual([csv[0], csv[1], csv[2], csv[4], csv[6]], [assignment.id, row.id, ...assignment.order, run.id]);
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  assert.deepEqual(assignment.order, randomState < 2147483648 ? ['A', 'C'] : ['C', 'A']);
  const facts = [`Approved: ${approvedMinor} kobo`, `Confirmed: ${confirmedMinor} kobo`,
    `Reconciled difference: ${differenceMinor} kobo`, `Recorded provider statuses: ${statuses.join(', ') || 'no linked transactions'}`].join('\n');
  assert.deepEqual(blinded[index].slice(0, 5), [assignment.id, row.stratum, facts,
    ...assignment.order.map(system => serialize(row.systems[system].analysis))], assignment.id);
}

function workbookScores(path) {
  const [completedHeader, ...rows] = readWorkbook(readFileSync(path), 25);
  assert.deepEqual(completedHeader, header);
  assert.equal(rows.length, blinded.length);
  return rows.map((row, index) => {
    assert.deepEqual(row.slice(0, 5), blinded[index].slice(0, 5), row[0]);
    // The blinded sheet uses A and B to denote the first and second columns.
    const position = { 'Response A': '1', 'Response B': '2' }[row[19]];
    assert.ok(position, `Invalid preference for ${row[0]}.`);
    return [row[0], ...row.slice(5, 19), position, row[20]?.trim() ? '1' : '0'];
  });
}

const scorePath = new URL('scores.csv', review);
const published = () => {
  const [columns, ...rows] = readCsv(readFileSync(scorePath));
  assert.deepEqual(columns, scoreHeader);
  return rows;
};
const rows = values.workbook ? workbookScores(values.workbook) : published();
assert.equal(rows.length, 20);
const totals = { A: Array(7).fill(0), C: Array(7).fill(0) };
const preferences = { A: 0, C: 0 };
const higherCaseTotal = { A: 0, C: 0, tied: 0 };
let tiedCasesPreferringC = 0;
let comments = 0;
for (const [index, row] of rows.entries()) {
  const [id, ...cells] = row;
  const assignment = key.assignments[index];
  assert.equal(id, assignment.id);
  assert.equal(cells.length, 16);
  const scores = cells.slice(0, 14);
  assert.ok(scores.every(score => /^[1-5]$/.test(score)), `Invalid score for ${id}.`);
  assert.match(cells[14], /^[12]$/);
  assert.match(cells[15], /^[01]$/);
  comments += Number(cells[15]);
  const caseTotals = { A: 0, C: 0 };
  for (const [position, system] of assignment.order.entries()) {
    for (let criterion = 0; criterion < criteria.length; criterion++) {
      const score = Number(scores[criterion * 2 + position]);
      totals[system][criterion] += score;
      caseTotals[system] += score;
    }
  }
  const preferred = assignment.order[Number(cells[14]) - 1];
  preferences[preferred]++;
  const winner = caseTotals.A === caseTotals.C ? 'tied' : caseTotals.A > caseTotals.C ? 'A' : 'C';
  higherCaseTotal[winner]++;
  if (winner === 'tied' && preferred === 'C') tiedCasesPreferringC++;
}
const result = {
  runId: run.id, seed: run.dataset.seed, cases: rows.length, responses: 2 * rows.length,
  criterionScores: 2 * rows.length * criteria.length, preferenceSelections: rows.length, comments,
  maximumPerCriterion: 5 * rows.length, maximumPerSystem: 5 * rows.length * criteria.length,
  criteria: Object.fromEntries(criteria.map((criterion, index) => [criterion, { A: totals.A[index], C: totals.C[index] }])),
  overall: Object.fromEntries(Object.entries(totals).map(([system, scores]) => [system, scores.reduce((sum, score) => sum + score, 0)])),
  preferences, higherCaseTotal, tiedCasesPreferringC,
};
if (values.export) {
  assert.ok(values.workbook, 'An approved completed workbook is required to export scores.');
  writeFileSync(scorePath, [scoreHeader, ...rows].map(row => row.join(',')).join('\n') + '\n', { flag: 'wx' });
} else if (values.workbook) {
  assert.deepEqual(rows, published(), 'The approved workbook differs from the public score table.');
}
console.log(JSON.stringify(result, null, 2));
