'use client';

import { Activity, ArrowDownToLine, ArrowRight, ArrowUpRight, Banknote, CalendarDays, CheckCheck, CircleAlert, GitCompareArrows, Globe2, Wallet } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { asDate, count, display, field, money, parameters, percent, pretty, useApi, type Dashboard, type Filters, type Meta } from '../lib/api';
import { Empty, ErrorBanner, EventList, FilterBar, Loading, PageHeading, Pill, Section, Status } from './ui';

const chartColors = ['#16745d', '#6bb79e', '#d99444', '#7895ac', '#ad9abb', '#b5d7ca'];
const axisStyle = { fontSize: 11, fill: '#61756d' };
const tooltipStyle = { border: '1px solid #d9e4dd', borderRadius: 9, fontSize: 12, boxShadow: '0 6px 20px #122a2110' };
const compactDate = (value: string) => /^\d{4}-\d{2}$/.test(value) ? asDate(`${value}-01`, { month: 'short', year: '2-digit' }) : value;

function Trends({ data }: { data: Dashboard['charts']['timeline'] }) {
  return <Section title="Disbursement over time" description="Approved and confirmed amounts by payment cycle" action={<span className="chart-icon"><Activity size={17}/></span>}>
    {data.length ? <>
      <div className="series-legend"><span><i style={{ backgroundColor: '#367e69' }}/> Approved</span><span><i style={{ backgroundColor: '#62bfa3' }}/> Confirmed</span></div>
      <div className="trend-chart" role="img" aria-label="Approved and confirmed disbursement amounts by payment cycle">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={data} margin={{ top: 8, left: 2, right: 10, bottom: 4 }}>
            <defs><linearGradient id="confirmed-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#65baa0" stopOpacity={0.30}/><stop offset="100%" stopColor="#65baa0" stopOpacity={0.04}/></linearGradient></defs>
            <CartesianGrid stroke="#e9efeb" vertical={false} strokeDasharray="3 4"/>
            <XAxis dataKey="name" tickFormatter={compactDate} tick={axisStyle} axisLine={false} tickLine={false} tickMargin={10}/>
            <YAxis tickFormatter={value => money(Number(value), true)} tick={axisStyle} width={62} axisLine={false} tickLine={false}/>
            <Tooltip contentStyle={tooltipStyle} labelFormatter={compactDate} formatter={(value, name) => [money(Number(value)), pretty(String(name))]}/>
            <Area type="linear" dataKey="confirmed" stroke="#57b69a" strokeWidth={2} fill="url(#confirmed-fill)" isAnimationActive={false} dot={{ r: 3, fill: 'white', strokeWidth: 2 }}/>
            <Area type="linear" dataKey="approved" stroke="#16745d" strokeWidth={2.5} fill="none" isAnimationActive={false} dot={{ r: 3, fill: 'white', strokeWidth: 2 }}/>
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </> : <Empty title="No disbursements in this view">Run reconciliation or change the reporting filters.</Empty>}
  </Section>;
}

function Categories({ data, canInvestigate }: { data: Dashboard['charts']['category']; canInvestigate: boolean }) {
  const visible = data.slice(0, 5);
  const remainder = data.slice(5).reduce((total, item) => total + item.count, 0);
  if (remainder) visible.push({ name: 'Other categories', count: remainder });
  const total = visible.reduce((total, item) => total + item.count, 0);
  return <Section title="Discrepancies by category" description="Case count for the selected period" action={<span className="chart-icon"><GitCompareArrows size={17}/></span>}>
    {visible.length ? <div className="category-content">
      <div className="ring" role="img" aria-label={`${count(total)} discrepancy cases, broken down in the legend`}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <PieChart><Pie data={visible} dataKey="count" nameKey="name" innerRadius="70%" outerRadius="95%" stroke="white" strokeWidth={2} paddingAngle={2} isAnimationActive={false}>
            {visible.map((item, index) => <Cell key={item.name} fill={chartColors[index % chartColors.length]}/>)}
          </Pie><Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [count(Number(value)), pretty(String(name))]}/></PieChart>
        </ResponsiveContainer>
        <div className="ring-value"><strong>{count(total)}</strong><span>Cases</span></div>
      </div>
      <ul className="category-legend">{visible.map((item, index) => {
        const label = item.name === 'Other categories' ? item.name : pretty(item.name);
        const href = item.name === 'Other categories' ? '#/investigations' : `#/investigations?${parameters({ category: item.name })}`;
        return <li key={item.name}><i style={{ backgroundColor: chartColors[index % chartColors.length] }}/>
          {canInvestigate ? <a href={href}>{label}</a> : <span>{label}</span>}<b>{count(item.count)}</b></li>;
      })}</ul>
    </div> : <Empty title="No discrepancies in this view"/>}
  </Section>;
}

export function BarList({ data, formatter = count, maxValue, onLink }: { data: { name: string; value: number }[]; formatter?: (value: number) => string; maxValue?: number; onLink?: (name: string) => string }) {
  if (!data.length) return <Empty title="No records in this view"/>;
  const maximum = maxValue ?? Math.max(...data.map(row => row.value), 1);
  return <ul className="bar-list">{data.map(row => <li key={row.name}>
    <div>{onLink ? <a href={onLink(row.name)}>{pretty(row.name)}</a> : <span>{pretty(row.name)}</span>}<strong>{formatter(row.value)}</strong></div>
    <div className="bar-track" role="img" aria-label={`${pretty(row.name)}, ${formatter(row.value)}`} title={`${pretty(row.name)} · ${formatter(row.value)}`}><i style={{ width: `${Math.max(0, row.value / maximum) * 100}%` }}/></div>
  </li>)}</ul>;
}

export function Overview({ meta, filters, setFilters }: { meta: Meta; filters: Filters; setFilters: (value: Filters) => void }) {
  const dashboard = useApi<Dashboard>(`dashboard?${parameters(filters)}`);
  const d = dashboard.data;
  const range = meta.cycles.length ? `${compactDate(meta.cycles[0])} – ${compactDate(meta.cycles[meta.cycles.length - 1])}` : 'All dates';
  return <>
    <PageHeading title="Overview" description="Track disbursements, reconcile records and monitor outstanding cases." actions={
      <><a className="btn" href="#/reports"><ArrowDownToLine size={17}/> Export report</a>{meta.user.role === 'administrator' && <a className="btn primary" href="#/reconciliation"><GitCompareArrows size={17}/> Review reconciliation</a>}</>
    }/>
    <div className="programme-strip"><div className="programme-icon"><Globe2 size={19}/></div><div><strong>{meta.programme.name}</strong><span>{meta.organisation}</span></div><span className="programme-period"><CalendarDays size={16}/>{range}</span>{meta.demo && <Pill tone={meta.mixed ? 'amber' : 'green'}>{meta.sandbox ? 'Temporary uploaded test data' : meta.mixed ? 'Synthetic and imported records' : 'Synthetic data'}</Pill>}</div>
    <FilterBar meta={meta} value={filters} onChange={setFilters}/>
    {dashboard.error && <ErrorBanner message={dashboard.error} retry={dashboard.reload}/>}
    {dashboard.loading && <Loading text="Calculating dashboard metrics…"/>}
    {d && <>
      <div className="metric-grid">
        <Metric icon={<Wallet size={18}/>} title="Approved disbursement" value={money(d.metrics.approved)} sub={`${count(d.metrics.beneficiaries)} approved beneficiaries`} href="#/reports"/>
        <Metric icon={<Banknote size={18}/>} title="Confirmed disbursement" value={money(d.metrics.confirmed)} sub="Net successful payments" href="#/reports"/>
        <Metric icon={<CheckCheck size={19}/>} title="Reconciliation rate" value={percent(d.metrics.rate)} sub={`${count(d.metrics.matched)} approvals matched`} href="#/reconciliation"/>
        <Metric icon={<CircleAlert size={18}/>} title="Unresolved exposure" value={money(d.metrics.exposure)} sub={`${count(d.metrics.open)} outstanding cases`} href={meta.user.role !== 'viewer' ? '#/investigations?sort=exposure' : '#/reports'} accent/>
      </div>
      <div className="secondary-metrics">
        <a href="#/reports"><span>Verified recoveries</span><strong>{money(d.metrics.recovered)}</strong></a>
        <a href={meta.user.role === 'administrator' ? '#/transactions?status=failed' : '#/reports'}><span>Failed transactions</span><strong>{count(d.metrics.failed)}</strong></a>
        <a href={meta.user.role === 'administrator' ? '#/transactions?status=pending' : '#/reports'}><span>Pending transactions</span><strong>{count(d.metrics.pending)}</strong></a>
      </div>
      <div className="dashboard-charts"><Trends data={d.charts.timeline}/><Categories data={d.charts.category} canInvestigate={meta.user.role !== 'viewer'}/></div>
      {meta.user.role !== 'viewer' && <Section title="Highest-priority investigations" description="Sorted by review urgency" action={<a className="link-button" href="#/investigations">View investigations <ArrowRight size={15}/></a>}>
        {d.cases.length ? <div className="table-wrap"><table><thead><tr><th>Case</th><th>Category</th><th>State</th><th>Priority</th><th>Status</th><th className="numeric">Exposure</th></tr></thead><tbody>{d.cases.slice(0, 5).map(item => <tr key={item.id}>
          <td><a className="record-link" href={`#/investigations/${encodeURIComponent(item.id)}`}>{item.id}</a><span className="table-secondary">{item.beneficiaryId || 'Unlinked beneficiary'}</span></td>
          <td>{pretty(item.category)}</td><td>{item.state || '—'}</td><td><Status value={item.priority}/></td><td><Status value={item.status}/></td><td className="numeric">{money(item.exposure)}</td>
        </tr>)}</tbody></table></div> : <Empty title="No outstanding investigations in this view"/>}
      </Section>}
      <div className="dashboard-small-charts">
        <Section title="Exposure by state" description="Unresolved differences"><BarList data={d.charts.region.slice(0, 6).map(row => ({ name: row.name, value: row.exposure }))} formatter={value => money(value)}/></Section>
        <Section title="Provider reconciliation" description="Percentage of approvals matched"><BarList data={d.charts.provider.slice(0, 6).map(row => ({ name: row.name, value: row.rate }))} formatter={percent} maxValue={100}/></Section>
        <Section title="Investigation backlog" description="Outstanding cases by priority"><BarList data={d.charts.priority.map(row => ({ name: row.name, value: row.count }))}/></Section>
        <Section title="Resolution trends" description="Resolution events by month"><BarList data={d.charts.resolution.slice(-6).map(row => ({ name: compactDate(row.name), value: row.count }))}/></Section>
      </div>
      <div className="split">
        <Section title="Recent activity" description="Reconciliation and investigation events"><EventList events={d.activity.slice(0, 6)}/></Section>
        <Section title="Data quality" description={`Last successful import · ${d.lastImport ? asDate(d.lastImport) : 'None recorded'}`}>
          {d.quality.length ? <ul className="quality-list">{d.quality.map((item, index) => <li key={index}><CircleAlert size={17}/><div><strong>{typeof item === 'string' ? item : display(field(item, 'type', 'name'))}</strong>{typeof item !== 'string' && <p>{display(field(item, 'message', 'description'))}</p>}</div></li>)}</ul> : <Empty title="No data quality warnings"/>}
        </Section>
      </div>
    </>}
  </>;
}

function Metric({ icon, title, value, sub, href, accent }: { icon: React.ReactNode; title: string; value: string; sub: string; href: string; accent?: boolean }) {
  return <a className={`metric ${accent ? 'metric-accent' : ''}`} href={href}><span className="metric-top"><span className="metric-icon">{icon}</span><ArrowUpRight className="metric-arrow" size={16}/></span><span className="metric-label">{title}</span><strong>{value}</strong><span className="metric-sub">{sub}</span></a>;
}
