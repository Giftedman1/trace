'use client';

import { ArrowLeft, Check, ClipboardList, Download, FileText, RefreshCw, Search, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api, asDate, count, display, field, messageOf, money, parameters, percent, pretty, useApi, type AIProviderStatus, type Analysis, type Case, type CaseDetail, type Entry, type Filters, type Meta, type Paginated } from '../lib/api';
import { Empty, EntryFields, ErrorBanner, EventList, FilterBar, Information, Loading, PageHeading, Pager, Pill, Section, Select, SortLabel, Status } from './ui';
import { createBrowserInvestigation, supportsBrowserModel } from '../lib/browser-investigation';

const categories = ['MISSING_PAYMENT', 'UNDERPAYMENT', 'OVERPAYMENT', 'POSSIBLE_DUPLICATE', 'FAILED_PAYMENT', 'PENDING_PAYMENT', 'DELAYED_SETTLEMENT', 'REVERSED_PAYMENT', 'UNAPPROVED_TRANSACTION', 'IDENTIFIER_MISMATCH', 'AMBIGUOUS_MATCH', 'COMPLAINT_CONFLICT'];
const priorities = ['Critical', 'High', 'Medium', 'Low'];
const statuses = ['Open', 'Under review', 'Awaiting evidence', 'Escalated', 'Resolved', 'False positive', 'Reopened'];

function exposure(value: string) {
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) return;
  const [whole, remainder = ''] = value.split('.');
  return Number(whole) * 100 + Number(remainder.padEnd(2, '0'));
}

export function Investigations({ meta, filters, setFilters, initial }: { meta: Meta; filters: Filters; setFilters: (value: Filters) => void; initial: URLSearchParams }) {
  const [query, setQuery] = useState(initial.get('q') ?? '');
  const [category, setCategory] = useState(initial.get('category') ?? '');
  const [priority, setPriority] = useState(initial.get('priority') ?? '');
  const [status, setStatus] = useState(initial.get('status') ?? '');
  const [assignee, setAssignee] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [minimum, setMinimum] = useState('');
  const [maximum, setMaximum] = useState('');
  const [sort, setSort] = useState(initial.get('sort') ?? 'score');
  const [direction, setDirection] = useState('desc');
  const [page, setPage] = useState(1);
  const [mode, setMode] = useState<'cases' | 'queue'>('cases');
  const scoped = { ...filters, category, priority, status, assignee, q: query, from, to, minExposure: exposure(minimum), maxExposure: exposure(maximum) };
  const result = useApi<Paginated<Case>>(`cases?${parameters({ ...scoped, page, limit: 20, sort, direction })}`);
  const handleSort = (column: string) => {
    setDirection(sort === column && direction === 'desc' ? 'asc' : 'desc');
    setSort(column);
    setPage(1);
  };
  const label = (name: string, text: string) => <SortLabel name={name} label={text} sort={sort} direction={direction} onChange={handleSort}/>;

  return <>
    <PageHeading title="Investigations" description="Review discrepancies and record decisions alongside their supporting evidence." />
    <div className="tab-row" aria-label="Investigation views"><button className={mode === 'cases' ? 'selected' : ''} onClick={() => setMode('cases')}>Case queue</button><button className={mode === 'queue' ? 'selected' : ''} onClick={() => setMode('queue')}>Workload planner</button></div>
    <FilterBar meta={meta} value={filters} onChange={value => { setFilters(value); setPage(1); }}>
      <Select label="Category" value={category} options={categories} all="All categories" onChange={value => { setCategory(value); setPage(1); }}/>
      <Select label="Priority" value={priority} options={priorities} all="All priorities" onChange={value => { setPriority(value); setPage(1); }}/>
      <Select label="Status" value={status} options={statuses} all="All statuses" onChange={value => { setStatus(value); setPage(1); }}/>
    </FilterBar>
    <details className="filter-details"><summary>More filters</summary><div className="filter-bar">
      <Select label="Assigned investigator" value={assignee} options={meta.users} all="All investigators" onChange={value => { setAssignee(value); setPage(1); }}/>
      <label className="field"><span>From</span><input type="date" value={from} max={to || undefined} onChange={event => { setFrom(event.target.value); setPage(1); }}/></label>
      <label className="field"><span>To</span><input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); setPage(1); }}/></label>
      <label className="field"><span>Minimum exposure (₦)</span><input type="number" min="0" step="0.01" value={minimum} onChange={event => { setMinimum(event.target.value); setPage(1); }}/></label>
      <label className="field"><span>Maximum exposure (₦)</span><input type="number" min="0" step="0.01" value={maximum} onChange={event => { setMaximum(event.target.value); setPage(1); }}/></label>
    </div></details>
    {mode === 'queue' ? <Planner scope={parameters(scoped)}/> : <Section title="Case queue" description={result.data ? `${count(result.data.total)} matching cases` : 'Find investigations by case or beneficiary ID'} action={<label className="search-field"><Search size={16}/><input aria-label="Search cases" type="search" value={query} placeholder="Search cases" onChange={event => { setQuery(event.target.value); setPage(1); }}/></label>}>
      {result.loading && <Loading text="Loading cases…"/>}{result.error && <ErrorBanner message={result.error} retry={result.reload}/>}
      {result.data && (result.data.items.length ? <>
        <div className="table-wrap"><table><thead><tr><th>{label('id', 'Case ID')}</th><th>{label('category', 'Category')}</th><th>{label('state', 'State')}</th><th className="numeric">{label('approved', 'Approved')}</th><th className="numeric">{label('confirmed', 'Confirmed')}</th><th className="numeric">{label('difference', 'Difference')}</th><th>{label('priority', 'Priority')}</th><th>{label('ageDays', 'Age')}</th><th>{label('assignee', 'Assigned to')}</th><th>{label('status', 'Status')}</th><th>Assessment</th></tr></thead><tbody>
          {result.data.items.map(item => <tr key={item.id}>
            <td><a className="record-link" href={`#/investigations/${encodeURIComponent(item.id)}`}>{item.id}</a><span className="table-secondary">{item.beneficiaryId || 'Unlinked'} · {item.programmeId}</span></td><td>{pretty(item.category)}<span className="table-secondary">{item.cycle || '—'}</span></td><td>{item.state || '—'}</td>
            <td className="numeric">{money(item.approved)}</td><td className="numeric">{money(item.confirmed)}</td><td className="numeric">{money(item.difference)}</td><td><Status value={item.priority}/></td><td>{item.ageDays ?? 0}d</td><td>{item.assignee || 'Unassigned'}</td><td><Status value={item.status}/></td><td>{item.hasAnalysis ? 'Available' : '—'}</td>
          </tr>)}
        </tbody></table></div><Pager {...result.data} onChange={setPage}/>
      </> : <Empty title="No cases match these filters">Try a different search or clear a filter.</Empty>)}
    </Section>}
  </>;
}

type Queue = { budgetMinutes: number; reservedMinutes: number; selected: string[]; unselected: string[]; strategies: { name: string; caseCount: number; timeMinutes: number; exposureMinor: number; averageWaitDays: number; utilization: number }[]; tradeoffs: string[] };
function Planner({ scope }: { scope: string }) {
  const [plan, setPlan] = useState<Queue>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit } = useForm({ defaultValues: { hours: 4, investigators: 2, durationMinutes: 30 } });
  return <Section title="Workload planner" description="Compare feasible review queues for the filtered open cases.">
    <form className="action-form horizontal-form" onSubmit={handleSubmit(async body => {
      setBusy(true); setError(''); setPlan(undefined);
      try { setPlan(await api<Queue>(`optimization?${scope}`, { body })); } catch (reason) { setError(messageOf(reason)); } finally { setBusy(false); }
    })}>
      <label className="field"><span>Hours per investigator</span><input type="number" min="0.25" step="0.25" required {...register('hours', { valueAsNumber: true })}/></label>
      <label className="field"><span>Investigators</span><input type="number" min="1" required {...register('investigators', { valueAsNumber: true })}/></label>
      <label className="field"><span>Minutes per case</span><input type="number" min="1" required {...register('durationMinutes', { valueAsNumber: true })}/></label>
      <button className="btn primary" disabled={busy}>{busy ? 'Planning…' : 'Compare queues'}</button>
    </form>
    {error && <ErrorBanner message={error}/>}
    {plan && <>
      <div className="inline-stats"><div><span>Available capacity</span><b>{count(plan.budgetMinutes)} min</b></div><div><span>Ageing reserve</span><b>{count(plan.reservedMinutes)} min</b></div><div><span>Selected cases</span><b>{count(plan.selected.length)}</b></div><div><span>Unselected cases</span><b>{count(plan.unselected.length)}</b></div></div>
      <div className="table-wrap"><table><thead><tr><th>Strategy</th><th>Cases reviewed</th><th>Time required</th><th>Exposure covered</th><th>Average waiting</th><th>Utilisation</th></tr></thead><tbody>{plan.strategies.map(row => <tr key={row.name}><td>{pretty(row.name)}</td><td>{count(row.caseCount)}</td><td>{count(row.timeMinutes)} min</td><td>{money(row.exposureMinor)}</td><td>{count(row.averageWaitDays)} days</td><td>{percent(row.utilization * 100)}</td></tr>)}</tbody></table></div>
      <div className="planner-case-list"><strong>Recommended cases</strong>{plan.selected.length ? <ul>{plan.selected.map(id => <li key={id}><a className="record-link" href={`#/investigations/${encodeURIComponent(id)}`}>{id}</a></li>)}</ul> : <p>No cases fit this capacity.</p>}</div>
      <details className="evidence-record"><summary>Unselected cases ({count(plan.unselected.length)})</summary><div className="planner-case-list"><ul>{plan.unselected.map(id => <li key={id}><a className="record-link" href={`#/investigations/${encodeURIComponent(id)}`}>{id}</a></li>)}</ul></div></details>
      <ul className="bullet-list">{plan.tradeoffs.map(text => <li key={text}>{text}</li>)}</ul>
    </>}
  </Section>;
}

export function InvestigationDetail({ id, meta }: { id: string; meta: Meta }) {
  const record = useApi<CaseDetail>(`cases/${encodeURIComponent(id)}`);
  const [saved, setSaved] = useState<CaseDetail>();
  const [tab, setTab] = useState('Evidence');
  const item = saved ?? record.data;
  const openReference = (reference: string) => {
    setTab('Evidence');
    requestAnimationFrame(() => {
      const target = document.getElementById(`case-evidence-${encodeURIComponent(reference)}`);
      if (target instanceof HTMLDetailsElement) target.open = true;
      target?.scrollIntoView({ block: 'center' });
    });
  };
  return <>
    <a className="back-link" href="#/investigations"><ArrowLeft size={16}/> Investigations</a>
    {record.error && <ErrorBanner message={record.error} retry={record.reload}/>}
    {record.loading && <Loading text="Loading investigation evidence…"/>}
    {item && <>
      <PageHeading title={item.id} description={`${pretty(item.category)} · ${item.beneficiaryId || 'Unlinked beneficiary'} · ${item.state || 'Unspecified state'}`} actions={<>
        <Status value={item.priority}/><Status value={item.status}/>{item.provenance && item.provenance !== 'unknown' && <Pill>{pretty(item.provenance)} evidence</Pill>}<a className="btn" href={`/api/cases/${encodeURIComponent(id)}/export?format=html`} target="_blank" rel="noreferrer"><Download size={16}/> Export investigation</a>
      </>}/>
      {!item.active && <Information>This case is absent from the latest reconciliation run. Its investigation history is still available.</Information>}
      <div className="inline-stats"><div><span>Approved amount</span><b>{money(item.approved)}</b></div><div><span>Confirmed amount</span><b>{money(item.confirmed)}</b></div><div><span>Financial difference</span><b>{money(item.difference)}</b></div><div><span>Gross exposure</span><b>{money(item.exposure)}</b></div></div>
      <div className="detail-layout">
        <div className="stack">
          <Section title="Investigation record" description={`${meta.programme.name} · ${item.cycle || 'Unspecified cycle'}`}>
            <div className="tab-row inset" aria-label="Case sections">{['Evidence', 'Activity', 'Priority'].map(name => <button className={tab === name ? 'selected' : ''} key={name} onClick={() => setTab(name)}>{name}</button>)}</div>
            {tab === 'Evidence' && <div className="evidence-body">
              <h3 id={`case-evidence-${encodeURIComponent(item.id)}`}>Calculation breakdown</h3><div className="calc-line"><span>{money(item.expected ?? item.approved)} authorised net</span><span>−</span><span>{money(item.confirmed)} confirmed</span><span>=</span><strong>{money(item.difference)} difference</strong></div>
              <div className="tag-row">{item.flags.map(flag => <Pill key={flag} tone="amber">{pretty(flag)}</Pill>)}</div>
              {item.approval ? <EvidenceRecord title="Approved payment record" row={item.approval} reference={display(item.approval.approval_id)} open/> : <Information>No approval is linked to this case.</Information>}
              <EvidenceGroup title="Provider transactions" rows={item.transactions} keyName="transaction_id"/>
              <EvidenceGroup title="Payment confirmations" rows={item.confirmations} keyName="confirmation_id"/>
              <EvidenceGroup title="Associated complaints" rows={item.complaints} keyName="complaint_id"/>
              {item.candidates.length > 0 && <EvidenceGroup title="Suggested approval links" rows={item.candidates} keyName="approval_id"/>}
            </div>}
            {tab === 'Activity' && <EventList events={[...item.history].reverse()}/>}
            {tab === 'Priority' && <div className="evidence-body"><h3>Review urgency · {item.score ?? '—'}</h3><Information>Priority uses illustrative weights for financial exposure, age, urgency, evidence and linked issues.</Information>{item.factors && <div className="table-wrap"><table><thead><tr><th>Factor</th><th className="numeric">Normalised</th><th className="numeric">Weight</th><th className="numeric">Points</th></tr></thead><tbody>{Object.entries(item.factors).map(([name, value]) => {
              const factor = value as { normalized: number; weight: number; points: number };
              return <tr key={name}><td>{pretty(name)}</td><td className="numeric">{percent(factor.normalized * 100)}</td><td className="numeric">{percent(factor.weight * 100)}</td><td className="numeric">{factor.points}</td></tr>;
            })}</tbody></table></div>}</div>}
          </Section>
          <Assessment item={item} openReference={openReference} publicDemo={meta.publicDemo}/>
        </div>
        <div className="stack">
          <Section title="Case actions" description={`Assigned to ${item.assignee || 'no investigator'}`}><CaseActions item={item} meta={meta} onSaved={setSaved}/></Section>
          <Section title="Investigator notes" description={`${item.notes.length} recorded`}><EventList events={[...item.notes].reverse()}/></Section>
        </div>
      </div>
    </>}
  </>;
}

function EvidenceRecord({ title, row, open, reference }: { title: string; row: Entry; open?: boolean; reference?: string }) {
  return <details className="evidence-record" id={reference ? `case-evidence-${encodeURIComponent(reference)}` : undefined} open={open}><summary><FileText size={16}/>{title}</summary><EntryFields record={row}/></details>;
}

function EvidenceGroup({ title, rows, keyName }: { title: string; rows: Entry[]; keyName: string }) {
  return <div className="evidence-group"><h3>{title} <span>{rows.length}</span></h3>{rows.length ? rows.map((row, index) => {
    const reference = display(field(row, keyName, 'id'));
    return <EvidenceRecord title={reference} key={index} row={row} reference={keyName === 'approval_id' ? undefined : reference}/>;
  }) : <p>None linked to this case.</p>}</div>;
}

const noteSchema = z.string().trim().max(3000);
function CaseActions({ item, meta, onSaved }: { item: CaseDetail; meta: Meta; onSaved: (value: CaseDetail) => void }) {
  const [action, setAction] = useState('note');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const closed = ['Resolved', 'False positive'].includes(item.status);
  const options: Record<string, string> = { note: 'Add investigator note', status: closed ? 'Reopen case' : 'Change case status', evidence: 'Request evidence internally', recovery: 'Record verified recovery' };
  if (meta.user.role === 'administrator') options.assign = 'Assign investigator';
  if (item.candidates.length && item.transactions.length === 1) options.link = 'Confirm suggested approval link';
  const statusOptions = closed ? ['Reopened'] : statuses.filter(value => value !== 'Reopened' && value !== item.status);
  const { register, handleSubmit, reset, formState } = useForm({ defaultValues: { body: '', status: '', assignee: item.assignee ?? '', amount: '', approvalId: '' } });
  const labels: Record<string, string> = { note: 'Save note', status: closed ? 'Reopen case' : 'Update status', evidence: 'Request evidence', recovery: 'Record recovery', assign: 'Save assignment', link: 'Confirm approval link' };
  return <form className="action-form" onSubmit={handleSubmit(async data => {
    setError(''); setFeedback('');
    const body = noteSchema.safeParse(data.body);
    if (!body.success) { setError('Enter a note up to 3,000 characters.'); return; }
    const payload = { ...data, status: closed && action === 'status' ? 'Reopened' : data.status, action, body: body.data, amount: exposure(data.amount) };
    if (action === 'status' && ['Resolved', 'False positive', 'Reopened'].includes(payload.status) && (body.data.length < 12 || body.data.split(/\s+/).length < 3)) {
      setError('Enter a resolution or reopening note of at least three words and 12 characters.'); return;
    }
    try {
      const updated = await api<CaseDetail>(`cases/${encodeURIComponent(item.id)}/actions`, { body: payload });
      onSaved(updated);
      reset({ body: '', status: '', assignee: updated.assignee ?? '', amount: '', approvalId: '' });
      setFeedback(action === 'link' ? 'Approval link recorded. Rerun reconciliation to apply it.' : action === 'note' ? 'Investigator note saved.' : 'Case updated.');
    } catch (reason) { setError(messageOf(reason)); }
  })}>
    <label className="field"><span>Action</span><select aria-label="Action" value={action} onChange={event => { setAction(event.target.value); setError(''); setFeedback(''); }}>{Object.entries(options).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
    {action === 'status' && !closed && <label className="field"><span>New status</span><select aria-label="New status" required {...register('status')}><option value="">Select status</option>{statusOptions.map(value => <option key={value}>{value}</option>)}</select></label>}
    {action === 'assign' && <label className="field"><span>Investigator</span><select aria-label="Investigator" {...register('assignee')}><option value="">Unassigned</option>{meta.users.map(value => <option key={value}>{value}</option>)}</select></label>}
    {action === 'recovery' && <label className="field"><span>Verified amount (₦)</span><input type="number" min="0.01" step="0.01" required {...register('amount')}/></label>}
    {action === 'link' && <label className="field"><span>Suggested approval ID</span><select aria-label="Suggested approval ID" required {...register('approvalId')}><option value="">Select approval</option>{item.candidates.map(row => <option key={display(row.approval_id)}>{display(row.approval_id)}</option>)}</select></label>}
    {action !== 'assign' && <label className="field"><span>{action === 'status' ? 'Resolution or status note' : 'Investigator note'}</span><textarea placeholder="Record what you verified or what evidence is needed" rows={4} maxLength={3000} required={action !== 'status'} {...register('body')}/></label>}
    {error && <ErrorBanner message={error}/>}{feedback && <div className="success" role="status"><Check size={16}/>{feedback}</div>}
    <button className="btn primary" disabled={formState.isSubmitting}>{formState.isSubmitting ? 'Saving…' : labels[action]}</button>
  </form>;
}

function Assessment({ item, openReference, publicDemo }: { item: CaseDetail; openReference: (reference: string) => void; publicDemo?: boolean }) {
  const previous = item.analyses.at(-1);
  const [newAnalysis, setAnalysis] = useState<Analysis>();
  const analysis = newAnalysis ?? (previous && 'analysis' in previous ? previous.analysis : previous);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(false);
  const [feedbackCategory, setFeedbackCategory] = useState('helpful');
  const [feedbackNote, setFeedbackNote] = useState('');
  const [supported, setSupported] = useState<boolean>();
  const [consent, setConsent] = useState(false);
  const [modelStatus, setModelStatus] = useState<{ text: string; progress?: number }>();
  const [browserAnalysis, setBrowserAnalysis] = useState(false);
  const browserModel = useRef<ReturnType<typeof createBrowserInvestigation> | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    let active = true;
    if (publicDemo) void supportsBrowserModel().then(value => { if (active) setSupported(value); });
    return () => { active = false; controller.current?.abort(); browserModel.current?.cancel(); };
  }, [publicDemo]);
  const provider = useApi<AIProviderStatus>(publicDemo ? null : 'ai/status');
  const url = `cases/${encodeURIComponent(item.id)}`;
  const generate = async () => {
    const request = new AbortController();
    controller.current = request;
    setError(''); setBusy(true); setFeedback(false); setBrowserAnalysis(false); setModelStatus(undefined);
    try { setAnalysis((await api<{ analysis: Analysis }>(`${url}/analysis`, { signal: request.signal, body: { regenerate: Boolean(analysis) } })).analysis); }
    catch (reason) { if (!request.signal.aborted) setError(messageOf(reason)); }
    finally { controller.current = null; setBusy(false); provider.reload(); }
  };
  async function generateInBrowser() {
    const request = new AbortController();
    controller.current = request;
    setBusy(true); setError(''); setConsent(false); setFeedback(false);
    setModelStatus({ text: 'Preparing browser model' });
    const timeout = setTimeout(() => request.abort('timeout'), 600_000);
    try {
      browserModel.current ??= createBrowserInvestigation();
      const cancelled = new Promise<never>((_, reject) => request.signal.addEventListener('abort', () => reject(new Error('Browser AI stopped.')), { once: true }));
      const pending = browserModel.current.run(`${url}/browser-analysis`, request.signal,
        (text, progress) => { if (!request.signal.aborted) setModelStatus({ text, progress }); });
      setAnalysis(await Promise.race([pending, cancelled]));
      setBrowserAnalysis(true); setModelStatus({ text: 'Browser AI investigation ready' });
    } catch {
      browserModel.current?.cancel(); browserModel.current = null;
      if (!request.signal.aborted || request.signal.reason === 'timeout') {
        setBrowserAnalysis(false);
        setModelStatus({ text: 'Browser AI did not return a validated response. Showing rules-based guidance.' });
        const fallback = new AbortController();
        controller.current = fallback;
        try { setAnalysis((await api<{ analysis: Analysis }>(`${url}/analysis`, { body: {}, signal: fallback.signal })).analysis); }
        catch (error) { if (!fallback.signal.aborted) setError(messageOf(error)); }
      } else if (request.signal.reason === 'visitor') setModelStatus({ text: 'Browser AI cancelled. Rules-based guidance is available.' });
    } finally { clearTimeout(timeout); controller.current = null; setBusy(false); }
  }
  const vote = async (body: string) => {
    setError('');
    try {
      await api(`${url}/actions`, { body: { action: 'feedback', body, note: feedbackNote, analysisId: analysis?.id } });
      setFeedback(true); setFeedbackNote('');
    } catch (reason) { setError(messageOf(reason)); }
  };
  const actionLabel = publicDemo ? (analysis ? 'Refresh rules summary' : 'Generate rules summary')
    : (analysis ? 'Regenerate summary' : 'Generate summary');
  return <Section title="AI Investigation Assistant" description={publicDemo ? 'Review case-specific rules or generate fresh guidance with Qwen on this device.' : provider.data
    ? `${provider.data.model} · ${pretty(provider.data.status)}` : 'Checking analysis provider'} action={busy
    ? <button className="btn" onClick={() => controller.current?.abort('visitor')}>Cancel generation</button>
    : <button className={`btn ${analysis ? '' : 'primary'}`} onClick={generate}>{analysis ? <RefreshCw size={15}/> : <Sparkles size={16}/>} {actionLabel}</button>}>
    {publicDemo && <Information><a href="#/evaluation">See recorded local Qwen examples under AI Evaluation</a>.</Information>}
    {publicDemo && <div className="action-form">
      {supported === false && <Information>This browser or device lacks WebGPU with shader-f16. Rules-based guidance is available.</Information>}
      {supported === undefined && <p>Checking whether browser AI is available…</p>}
      {supported && !consent && <button className="btn primary" disabled={busy} onClick={() => browserModel.current ? void generateInBrowser() : setConsent(true)}>Generate AI investigation</button>}
      {consent && <div><p>Qwen2.5 1.5B runs on this device. The initial model download is about 880 MB and may use mobile data. Model files are cached where supported. Case facts go to the browser worker. The model host receives asset requests only.</p>
        <div className="import-toolbar"><button className="btn primary" onClick={generateInBrowser}>Download model and generate</button><button className="btn" onClick={() => setConsent(false)}>Cancel model download</button></div></div>}
      {modelStatus && <div role="status"><p>{modelStatus.text}</p>{busy && modelStatus.progress !== undefined && <progress aria-label="Model loading progress" max={1} value={Math.min(1, Math.max(0, modelStatus.progress))}/>}</div>}
    </div>}
    {error && <ErrorBanner message={error}/>} {busy && !modelStatus && <Loading text="Generating an evidence summary…"/>}
    {analysis && <div className="assessment">
      <div className="tag-row">
        <Pill tone={analysis.model ? 'green' : 'blue'}>{analysis.mode === 'Local model analysis'
          ? `${analysis.cacheHit ? 'Cached local AI' : 'Local AI'} · ${analysis.model}` : analysis.mode}</Pill>
        <small>{asDate(analysis.timestamp, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} UTC</small>
        {typeof analysis.latencyMs === 'number' && <small>{(analysis.latencyMs / 1000).toFixed(2)} s</small>}
      </div>
      {analysis.stale && <Information>Source evidence changed after this analysis. Generate a fresh summary before using it.</Information>}
      {analysis.fallbackReason && <Information>{analysis.fallbackReason}</Information>}
      <p className="summary-text">{analysis.summary}</p>
      <h3>Verified observations</h3><ul>{analysis.observations.map((entry, index) => <li key={index}>{entry.text}<div className="evidence-refs">{entry.evidenceRefs.map(ref =>
        <button type="button" className="btn" key={ref} onClick={() => openReference(ref)}><code>{ref}</code></button>)}</div></li>)}</ul>
      <h3>Possible explanations</h3><ul>{analysis.possibleExplanations.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
      <h3>Missing information</h3><ul>{analysis.missingInformation.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
      <h3>Verification steps</h3><ol>{analysis.verificationSteps.map((entry, index) => <li key={index}>{entry.text}{entry.policyRef && <span className="table-secondary">Policy section {entry.policyRef}</span>}</li>)}</ol>
      {analysis.policies.map(policy => <details className="evidence-record" key={policy.id}><summary><ClipboardList size={16}/>{policy.title} · {policy.section}</summary><p className="policy-text">{policy.text}</p></details>)}
      <Information>{analysis.uncertainty} Investigator verification is required.</Information>
      {browserAnalysis ? <Information>This browser analysis is temporary. Record any verified findings in the case note.</Information> : feedback ? <div className="feedback-row"><span role="status"><Check size={16}/> Feedback recorded</span></div>
        : <form className="action-form" onSubmit={event => { event.preventDefault(); void vote(feedbackCategory); }}>
          <label className="field"><span>Analysis feedback</span><select value={feedbackCategory} onChange={event => setFeedbackCategory(event.target.value)}>
            {['helpful', 'partially_helpful', 'incorrect', 'unsupported_claim', 'missing_evidence'].map(value =>
              <option key={value} value={value}>{value === 'missing_evidence' ? 'Missing important evidence' : pretty(value)}</option>)}
          </select></label>
          <label className="field"><span>Correction or feedback note</span><textarea rows={2} value={feedbackNote}
            maxLength={3000} onChange={event => setFeedbackNote(event.target.value)}/></label>
          <button className="btn">Save feedback</button>
        </form>}
    </div>}
    {!analysis && !busy && <Empty title="No summary requested"><span>Generate a summary to review observations and verification steps.</span></Empty>}
  </Section>;
}
