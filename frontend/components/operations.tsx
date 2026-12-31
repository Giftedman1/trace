'use client';

import { ArrowDownToLine, BookOpen, CalendarClock, Check, Database, ExternalLink, FileSpreadsheet, GitCompareArrows, Printer, Search } from 'lucide-react';
import { useState } from 'react';
import { api, asDate, count, display, field, messageOf, money, parameters, percent, pretty, useApi, type Dashboard, type Entry, type Filters, type Meta, type Paginated } from '../lib/api';
import { BarList } from './overview';
import { AISettings, LocalEvaluation } from './local-evaluation';
import { Empty, EntryFields, ErrorBanner, FilterBar, Information, Loading, PageHeading, Pager, Pill, Section, Select, Status } from './ui';

type Run = { id: string; createdAt: string; asOf: string; total: number; matched: number; caseCount: number };

export function Reconciliation({ meta }: { meta: Meta }) {
  const history = useApi<{ items: Run[] }>('reconciliation');
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [completed, setCompleted] = useState<Run>();
  async function run() {
    setError(''); setBusy(true); setCompleted(undefined);
    try { setCompleted(await api<Run>('reconciliation/run', { body: date ? { asOf: date } : {} })); history.reload(); }
    catch (reason) { setError(messageOf(reason)); } finally { setBusy(false); }
  }
  return <>
    <PageHeading title="Reconciliation" description="Compare authorised payment schedules with provider transaction records." actions={meta.user.role === 'administrator' && !meta.publicDemo && <a className="btn" href="#/data-sources"><Database size={16}/> Data sources</a>}/>
    {meta.user.role === 'administrator' && <Section title="Run reconciliation" description="Process the latest imported records and refresh the investigation queue.">
      <form className="action-form horizontal-form" onSubmit={event => { event.preventDefault(); void run(); }}><label className="field"><span>Settlement ageing date (optional)</span><input type="date" value={date} onChange={event => setDate(event.target.value)}/></label><button className="btn primary" disabled={busy}><GitCompareArrows size={16}/>{busy ? 'Reconciling…' : 'Run reconciliation'}</button></form>
      {error && <ErrorBanner message={error}/>}
      {completed && <div className="success run-success" role="status"><Check size={17}/> Reconciliation complete. <a href="#/investigations">Review investigations</a></div>}
      <Information>Runs retain the review history for cases with the same stable reference.</Information>
    </Section>}
    <Section title="Reconciliation history" description="Processing totals from recorded runs" action={<span className="chart-icon"><CalendarClock size={18}/></span>}>
      {history.loading && <Loading text="Loading reconciliation history…"/>}{history.error && <ErrorBanner message={history.error} retry={history.reload}/>}
      {history.data && (history.data.items.length ? <div className="table-wrap"><table><thead><tr><th>Run ID</th><th>Run date</th><th>As of</th><th>Results processed</th><th>Matched</th><th>Discrepancies</th></tr></thead><tbody>{history.data.items.map(item => <tr key={item.id}><td className="mono">{item.id.slice(0, 16)}</td><td>{asDate(item.createdAt, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} UTC</td><td>{asDate(item.asOf)}</td><td>{count(item.total)}</td><td>{count(item.matched)}</td><td>{count(item.caseCount)}</td></tr>)}</tbody></table></div> : <Empty title="No reconciliation runs yet"/>)}
    </Section>
  </>;
}

export function Transactions({ meta, filters, setFilters, initial }: { meta: Meta; filters: Filters; setFilters: (value: Filters) => void; initial: URLSearchParams }) {
  const [status, setStatus] = useState(initial.get('status') ?? '');
  const [query, setQuery] = useState(initial.get('q') ?? '');
  const [page, setPage] = useState(1);
  const result = useApi<Paginated<Entry>>(`transactions?${parameters({ ...filters, status, page, q: query, limit: 25 })}`);
  return <>
    <PageHeading title="Transactions" description="Browse source transactions and their linked investigations."/>
    <FilterBar meta={meta} value={filters} onChange={value => { setFilters(value); setPage(1); }}><Select label="Transaction status" value={status} options={['successful', 'failed', 'pending', 'reversed', 'reversal', 'rejected']} all="All statuses" onChange={value => { setStatus(value); setPage(1); }}/></FilterBar>
    <Section title="Provider transactions" description={result.data ? `${count(result.data.total)} matching records` : undefined} action={<label className="search-field"><Search size={16}/><input type="search" aria-label="Search transactions" placeholder="Search transactions" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }}/></label>}>
      {result.loading && <Loading text="Loading transaction records…"/>}{result.error && <ErrorBanner message={result.error} retry={result.reload}/>}
      {result.data && (result.data.items.length ? <><div className="table-wrap"><table><thead><tr><th>Transaction</th><th>Approval</th><th>Provider</th><th>State</th><th>Transaction date</th><th>Status</th><th className="numeric">Amount</th><th>Investigation</th></tr></thead><tbody>{result.data.items.map(row => <tr key={display(row.transaction_id)}><td className="mono">{display(row.transaction_id)}<span className="table-secondary">{display(row.beneficiary_id)}</span></td><td>{display(row.approval_reference)}</td><td>{display(row.provider)}</td><td>{display(row.state)}</td><td>{asDate(row.transaction_date)}</td><td><Status value={typeof row.transaction_status === 'string' ? row.transaction_status : undefined}/></td><td className="numeric">{money(typeof row.transaction_amount_minor === 'number' ? row.transaction_amount_minor : undefined)}</td><td>{typeof row.caseId === 'string' ? <a className="record-link" href={`#/investigations/${encodeURIComponent(row.caseId)}`}>{row.caseId}</a> : '—'}</td></tr>)}</tbody></table></div><Pager {...result.data} onChange={setPage}/></> : <Empty title="No transactions match these filters"/>)}
    </Section>
  </>;
}

type ReportDashboard = Dashboard & { metrics: { resolved?: number; falsePositives?: number; rejected?: number }; charts: { ageing?: { name: string; count: number }[]; workload?: { name: string; count: number; exposure: number }[] } };

export function Reports({ meta, filters, setFilters }: { meta: Meta; filters: Filters; setFilters: (value: Filters) => void }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const scope = { ...filters, from, to };
  const result = useApi<ReportDashboard>(`dashboard?${parameters(scope)}`);
  const d = result.data;
  const href = (format: string) => `/api/reports?${parameters({ ...scope, format })}`;
  return <>
    <PageHeading title="Reports" description="Export reconciliation, discrepancy and investigation results for the selected period."/>
    <FilterBar meta={meta} value={filters} onChange={setFilters}><label className="field"><span>From</span><input type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)}/></label><label className="field"><span>To</span><input type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)}/></label></FilterBar>
    <Section title="Reconciliation report" description={`${meta.organisation} · ${meta.programme.name}`}>
      <div className="report-actions"><a className="btn primary" href={href('csv')}><ArrowDownToLine size={16}/> Download CSV</a><a className="btn" href={href('xlsx')}><FileSpreadsheet size={16}/> Download XLSX</a><a className="btn" href={href('html')} target="_blank" rel="noreferrer"><Printer size={16}/> Print report</a></div>
      {result.loading && <Loading text="Preparing the report summary…"/>}{result.error && <ErrorBanner message={result.error} retry={result.reload}/>}
      {d && <div className="inline-stats"><div><span>Approved</span><b>{money(d.metrics.approved)}</b></div><div><span>Confirmed</span><b>{money(d.metrics.confirmed)}</b></div><div><span>Outstanding</span><b>{count(d.metrics.open)}</b></div><div><span>Verified recoveries</span><b>{money(d.metrics.recovered)}</b></div></div>}
      <Information>Unresolved exposure measures differences under review. Verified recoveries reflect investigator records.</Information>
    </Section>
    {d && <div className="dashboard-small-charts">
      <Section title="Investigation ageing"><BarList data={(d.charts.ageing ?? []).map(row => ({ name: row.name, value: row.count }))}/></Section>
      <Section title="Investigation workload"><BarList data={(d.charts.workload ?? []).map(row => ({ name: row.name, value: row.count }))}/></Section>
      <Section title="Provider performance"><BarList data={d.charts.provider.map(row => ({ name: row.name, value: row.rate }))} formatter={percent} maxValue={100}/></Section>
      <Section title="Resolution outcomes"><BarList data={[{ name: 'Resolved', value: d.metrics.resolved ?? 0 }, { name: 'False positives', value: d.metrics.falsePositives ?? 0 }, { name: 'Rejected source rows', value: d.metrics.rejected ?? 0 }]}/></Section>
    </div>}
  </>;
}

export function AuditLog({ meta }: { meta: Meta }) {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [user, setUser] = useState('');
  const [action, setAction] = useState('');
  const [entity, setEntity] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const result = useApi<Paginated<Entry>>(`audit?${parameters({ page, q: query, user, action, entity, from, to, limit: 25 })}`);
  return <>
    <PageHeading title="Audit Log" description="Review recorded imports, reconciliation runs and investigation changes."/>
    <div className="filter-bar">
      <label className="field"><span>Search events</span><input type="search" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }}/></label>
      <Select label="Actor" value={user} options={[...new Set([meta.user.username, ...meta.users, 'system'])]} all="All actors" onChange={value => { setUser(value); setPage(1); }}/>
      <Select label="Entity" value={entity} options={['case', 'import', 'reconciliation', 'workspace']} all="All entities" onChange={value => { setEntity(value); setPage(1); }}/>
      <label className="field"><span>Action code</span><input value={action} placeholder="e.g. case.note" onChange={event => { setAction(event.target.value); setPage(1); }}/></label>
      <label className="field"><span>From</span><input type="date" value={from} max={to || undefined} onChange={event => { setFrom(event.target.value); setPage(1); }}/></label>
      <label className="field"><span>To</span><input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setPage(1); }}/></label>
    </div>
    <Section title="Recorded events" description={result.data ? `${count(result.data.total)} matching events` : undefined}>
      {result.loading && <Loading text="Loading events…"/>}{result.error && <ErrorBanner message={result.error} retry={result.reload}/>}
      {result.data && (result.data.items.length ? <><div className="table-wrap"><table><thead><tr><th>Recorded (UTC)</th><th>Actor</th><th>Action</th><th>Entity</th><th>Changes</th></tr></thead><tbody>{result.data.items.map(row => <tr key={display(row.id)}><td>{asDate(row.timestamp, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td><td>{display(row.actor)}</td><td><code>{display(row.action)}</code></td><td><span>{display(row.entity)}</span><span className="table-secondary">{display(row.entityId)}</span></td><td><details className="table-details"><summary>View event</summary><dl><dt>Event ID</dt><dd>{display(row.id)}</dd><dt>Previous</dt><dd>{display(row.previous)}</dd><dt>New value</dt><dd>{display(row.newValue)}</dd></dl></details></td></tr>)}</tbody></table></div><Pager {...result.data} onChange={setPage}/></> : <Empty title="No events match these filters"/>)}
    </Section>
  </>;
}

type Experiment = { name: string; processingMs?: number; detection?: Entry; candidates?: Entry; liveStatus?: string; offlineChecks?: Entry; budgetMinutes?: number; strategies?: Entry[] };
type EvaluationReport = { generatedAt?: string; available?: boolean; message?: string; liveMessage?: string; inputs?: Entry; experiments?: Record<string, Experiment>; methodology?: string[] };
const fraction = (value: unknown) => typeof value === 'number' ? percent(value * 100) : '—';

export function Evaluation() {
  const result = useApi<EvaluationReport>('evaluation');
  const report = result.data;
  return <>
    <PageHeading title="AI Evaluation" description="Reproducible held-out synthetic experiments for detection, matching, summaries and queue planning." actions={report?.experiments && <a className="btn" href="/api/evaluation" target="_blank" rel="noreferrer"><ExternalLink size={16}/> View JSON results</a>}/>
    <LocalEvaluation/>
    {result.loading && <Loading text="Loading evaluation results…"/>}{result.error && <ErrorBanner message={result.error} retry={result.reload}/>}
    {report?.available === false && <Empty title={report.message ?? 'No evaluation recorded'}>{report.liveMessage}</Empty>}
    {report?.experiments && <>
      <Section title="Experiment inputs" description={`Generated ${asDate(report.generatedAt)}`} action={<Pill tone="green">Held-out synthetic data</Pill>}><EntryFields record={report.inputs ?? {}}/></Section>
      <div className="split">{['A', 'B'].map(letter => {
        const item = report.experiments?.[letter];
        return item ? <Section key={letter} title={item.name} description={`Experiment ${letter} · ${item.processingMs ?? '—'} ms`}>
          <div className="inline-stats"><div><span>Precision</span><b>{fraction(item.detection?.precision)}</b></div><div><span>Recall</span><b>{fraction(item.detection?.recall)}</b></div><div><span>F1 score</span><b>{fraction(item.detection?.f1)}</b></div></div>
          <dl className="field-list">{Object.entries({ 'False positive rate': item.detection?.falsePositiveRate, 'False negative rate': item.detection?.falseNegativeRate, 'Candidate recall': item.candidates?.candidateRecall, 'Top-1 accuracy': item.candidates?.top1Accuracy, 'Top-3 accuracy': item.candidates?.top3Accuracy, 'Ambiguous match rate': item.candidates?.ambiguousMatchRate }).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{fraction(value)}</dd></div>)}</dl>
          {Boolean(item.detection?.confusionMatrix) && <details className="evidence-record"><summary>Confusion matrix</summary><EntryFields record={item.detection?.confusionMatrix as Entry}/></details>}
          {Boolean(item.detection?.perCategory) && <details className="evidence-record"><summary>Per-category results</summary><EntryFields record={item.detection?.perCategory as Entry}/></details>}
        </Section> : null;
      })}</div>
      <Section title={report.experiments.C.name} description="Original rules-only experiment · automated validation checks"><Information>These checks concern the deterministic summary. The local-model benchmark appears above.</Information>{report.experiments.C.offlineChecks && <EntryFields record={report.experiments.C.offlineChecks}/>}</Section>
      <Section title={report.experiments.D.name} description={`Experiment D · ${count(report.experiments.D.budgetMinutes)} minutes of capacity`}><div className="table-wrap"><table><thead><tr><th>Strategy</th><th>Cases</th><th>Exposure covered</th><th>Average wait (days)</th><th>Time utilisation</th></tr></thead><tbody>{report.experiments.D.strategies?.map((row, index) => <tr key={index}><td>{display(row.name)}</td><td>{display(row.caseCount)}</td><td>{money(typeof row.exposureMinor === 'number' ? row.exposureMinor : undefined)}</td><td>{display(row.averageWaitDays)}</td><td>{fraction(row.utilization)}</td></tr>)}</tbody></table></div></Section>
      {report.methodology?.length && <Section title="Methodology and limitations"><ul className="bullet-list">{report.methodology.map(text => <li key={text}>{text}</li>)}</ul></Section>}
    </>}
  </>;
}

export function Settings({ meta }: { meta: Meta }) {
  const policies = useApi<{ items: Entry[] }>('policies');
  return <>
    <PageHeading title="Settings" description="View workspace assignment, programme details and evidence policies."/>
    <AISettings/>
    <div className="split">
      <Section title="Workspace"><EntryFields record={{ organisation: meta.organisation, programme: meta.programme.name, programmeId: meta.programme.id, environment: meta.demo ? 'Demonstration' : 'Private' }}/></Section>
      <Section title="Current account" action={<Pill tone="green">{pretty(meta.user.role)}</Pill>}><EntryFields record={{ username: meta.user.username, role: pretty(meta.user.role) }}/></Section>
    </div>
    <Section title="Programme policies" description={meta.demo ? 'Synthetic policy sources for investigator verification' : 'Policy sources configured for this programme'} action={<BookOpen size={19}/>}>
      {policies.loading && <Loading text="Loading policies…"/>}{policies.error && <ErrorBanner message={policies.error} retry={policies.reload}/>}
      {policies.data && (policies.data.items.length ? <div className="evidence-body">{policies.data.items.map((item, index) => <details className="evidence-record" key={display(field(item, 'id')) + index}><summary>{display(field(item, 'title'))} · {display(field(item, 'section'))}</summary><p className="policy-text">{display(field(item, 'text'))}</p></details>)}</div> : <Empty title="No policies configured"/>)}
    </Section>
    <Section title="Developer reference"><div className="report-actions"><a className="btn" href="/api/docs" target="_blank" rel="noreferrer"><ExternalLink size={16}/> API documentation</a></div></Section>
  </>;
}
