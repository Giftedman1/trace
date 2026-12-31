'use client';

import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { asDate, display, pretty, useApi, type AIProviderStatus } from '../lib/api';
import { Empty, EntryFields, ErrorBanner, Information, Loading, Pill, Section } from './ui';

type Ratio = { numerator: number; denominator: number; value: number | null; definition: string };
type Metrics = {
  attempted: number; accepted: number; financial: Ratio; citations: Ratio; missingEvidence: Ratio;
  firstAccepted: Ratio; firstJson: Ratio; finalJson: Ratio; validationFailure: Ratio; fallback: Ratio;
  latencyMs: { median: number | null; p95: number | null };
  rawDiagnostics?: Record<string, number | Ratio>;
};
type Failure = { caseId: string; stratum: string; system: string; attempt: number; code: string; raw?: string;
  expected: Record<string, unknown>; detail?: string; finalOutcome: string };
type Report = {
  status: string; model?: { model: string; digest: string; quantization: string }; dataset?: { seed: number; size: number };
  hardware?: { processor: string; ramBytes: number }; promptVersion?: string; finish?: string;
  stats?: Record<string, Metrics>; failures?: Failure[]; latencySamples?: number[];
  examples?: { id: string; stratum: string; baseline: string; local: string }[];
};

function Plot({ name, points, unit }: { name: string; points: { label: string; value: number }[]; unit: string }) {
  return <div className="trend-chart" role="img" aria-label={name}>
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <BarChart data={points} margin={{ left: 0, right: 12, top: 10 }}>
        <CartesianGrid vertical={false} stroke="#e1e8e5"/><XAxis dataKey="label" tick={{ fontSize: 11 }}/>
        <YAxis tick={{ fontSize: 11 }} unit={unit}/>
        <Tooltip formatter={value => [`${value}${unit}`, name]}/>
        <Bar dataKey="value" fill="#16745d" radius={[4, 4, 0, 0]} isAnimationActive={false}/>
      </BarChart>
    </ResponsiveContainer>
  </div>;
}

function ratioDisplay(metric?: Ratio) {
  return metric?.value != null ? `${(metric.value * 100).toFixed(1)}% (${metric.numerator}/${metric.denominator})` : '—';
}

export function LocalEvaluation() {
  const evaluation = useApi<Report>('evaluation/live');
  const [category, setCategory] = useState('');
  const report = evaluation.data;
  const baseline = report?.stats?.A;
  const local = report?.stats?.C;
  const fields = ['financial', 'citations', 'missingEvidence', 'firstAccepted', 'firstJson', 'finalJson', 'validationFailure', 'fallback'] as const;
  const fieldTitles = ['Financial consistency', 'Citation validity', 'Missing evidence recall', 'First attempt accepted',
    'First attempt JSON', 'Final JSON', 'Validation failures', 'Fallback frequency'];
  const failures = (report?.failures ?? []).filter(row => !category || row.stratum === category);
  const counts = (key: 'stratum' | 'code') => [...new Set(failures.map(row => row[key]))]
    .map(label => ({ label: pretty(label), value: failures.filter(row => row[key] === label).length }));
  const hasAttempts = Boolean(local?.attempted);
  const samples = report?.latencySamples ?? [];
  const bounds = [2000, 5000, 10000, 20000, Infinity];
  const ranges = ['<2 s', '2–5 s', '5–10 s', '10–20 s', '≥20 s'];
  const markers = Object.entries(local?.rawDiagnostics ?? {}).flatMap(([label, value]) =>
    typeof value === 'object' && value.denominator > 0 ? [{ label: pretty(label.replace(/Marker$/, '')), value: value.numerator }] : []);

  return <Section title="Local model evaluation" action={report?.status && <Pill tone={report.status === 'complete' ? 'green' : 'blue'}>{pretty(report.status)}</Pill>}>
    {evaluation.loading && <Loading text="Loading measured results…"/>}
    {evaluation.error && <ErrorBanner message={evaluation.error} retry={evaluation.reload}/>}
    {report && report.status !== 'complete' && <Information>{hasAttempts
      ? 'This checkpoint is incomplete. Results include only cases recorded so far.'
      : 'Live AI evaluation has not been run. The rules baseline is shown when available.'}</Information>}
    {report?.model && <EntryFields record={{ model: report.model.model, digest: report.model.digest,
      quantization: report.model.quantization, promptVersion: report.promptVersion, hardware: report.hardware?.processor,
      holdoutSeed: report.dataset?.seed, targetCases: report.dataset?.size, completed: asDate(report.finish) }}/>}
    {baseline && <div className="table-wrap"><table>
      <thead><tr><th>Measure</th><th>Rules</th><th>Local with policies</th></tr></thead>
      <tbody>
        <tr><td>Cases attempted</td><td>{baseline.attempted}</td><td>{local?.attempted ?? '—'}</td></tr>
        {fields.map((key, index) => <tr key={key}>
          <td title={local?.[key]?.definition}>{fieldTitles[index]}</td>
          <td>{index > 2 ? '—' : ratioDisplay(baseline[key])}</td><td>{ratioDisplay(local?.[key])}</td>
        </tr>)}
        <tr><td>Median / P95 (ms)</td><td>{baseline.latencyMs.median ?? '—'} / {baseline.latencyMs.p95 ?? '—'}</td>
          <td>{local?.latencyMs.median ?? '—'} / {local?.latencyMs.p95 ?? '—'}</td></tr>
      </tbody>
    </table></div>}
    {hasAttempts && local && <div className="assessment">
      <h3>Accepted financial and evidence checks</h3>
      <Plot name="Financial and evidence checks" unit="%" points={[
        { label: 'Rules amounts', value: 100 * (baseline?.financial.value ?? 0) },
        { label: 'Local amounts', value: 100 * (local.financial.value ?? 0) },
        { label: 'Rules citations', value: 100 * (baseline?.citations.value ?? 0) },
        { label: 'Local citations', value: 100 * (local.citations.value ?? 0) },
      ].filter(point => local.accepted > 0 || point.label.startsWith('Rules'))}/>
      <h3>Response validity and fallback</h3>
      <Plot name="Response validity" unit="%" points={[
        { label: 'First JSON', value: 100 * (local.firstJson.value ?? 0) },
        { label: 'Final JSON', value: 100 * (local.finalJson.value ?? 0) },
        { label: 'Fallback', value: 100 * (local.fallback.value ?? 0) },
      ]}/>
      {!!samples.length && <><h3>Accepted response latency</h3><Plot name="Latency distribution" unit="" points={ranges.map((label, index) => ({
        label, value: samples.filter(ms => ms >= (bounds[index - 1] ?? 0) && ms < bounds[index]).length,
      }))}/></>}
      {!!markers.length && <><h3>Markers in unsolicited model fields</h3>
        <Plot name="Raw unsupported-claim markers" unit="" points={markers}/></>}
      <h3>Failed attempts</h3>
      {failures.length ? <>
        <Plot name="Failures by discrepancy type" unit="" points={counts('stratum')}/>
        <Plot name="Failure categories" unit="" points={counts('code')}/>
        <label className="field"><span>Discrepancy type</span><select value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">All categories</option>{[...new Set(report.failures?.map(row => row.stratum) ?? [])].map(value =>
            <option key={value} value={value}>{pretty(value)}</option>)}</select></label>
        <div className="table-wrap"><table><thead><tr><th>Case</th><th>Attempt</th><th>Validation</th><th>Final outcome</th></tr></thead><tbody>
          {failures.map((row) => <tr key={`${row.caseId}-${row.system}-${row.attempt}`}><td>{row.caseId}<br/>{pretty(row.stratum)}</td>
            <td>{row.system} · {row.attempt}</td><td>{pretty(row.code)}<details><summary>Inspect model output and evidence</summary>
              <p>{row.detail ?? 'The provider returned no accepted output.'}</p><p>{row.raw ?? 'No raw output recorded.'}</p>
              <EntryFields record={row.expected}/></details></td><td>{row.finalOutcome}</td></tr>)}
        </tbody></table></div>
      </> : <Empty title="No failed attempts in this run"/>}
      {!!report.examples?.length && <>
        <h3>Recorded local Qwen examples</h3>
        <p>Each comparison comes from its own synthetic holdout case in the completed evaluation.</p>
        {report.examples.map(row => <details className="evidence-record" key={row.id}>
          <summary>Recorded example · {row.id} · {pretty(row.stratum)}</summary>
          <h3>Rules baseline</h3><p className="policy-text">{row.baseline}</p>
          <h3>Recorded local Qwen output</h3><p className="policy-text">{row.local}</p>
        </details>)}
      </>}
    </div>}
  </Section>;
}

export function AISettings() {
  const health = useApi<AIProviderStatus>('ai/status');
  return <Section title="AI settings" action={<button className="btn" type="button" onClick={health.reload}>Test Connection</button>}>
    {health.loading && <Loading text="Checking local model…"/>}
    {health.error && <ErrorBanner message={health.error} retry={health.reload}/>}
    {health.data && <EntryFields record={{
      model: health.data.model, provider: pretty(health.data.provider), status: pretty(health.data.status),
      modelAvailability: health.data.modelAvailable ? 'Installed and ready' : 'Unavailable',
      localInference: health.data.status === 'ready' ? 'Ready' : 'Rule-based summaries available',
      cloudInference: health.data.cloudAllowed ? 'Enabled by administrator' : 'Disabled',
      timeout: health.data.timeoutMs ? `${health.data.timeoutMs / 1000} s` : '—',
      lastSuccessfulGeneration: asDate(health.data.lastSuccess), evaluationStatus: pretty(health.data.evaluationStatus ?? 'not_run'),
      checkedAt: asDate(health.data.checkedAt, { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      runtime: display(health.data.runtimeVersion),
    }}/>}
  </Section>;
}
