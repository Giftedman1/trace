'use client';

import { AlertCircle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CircleHelp, Database, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { asDate, display, field, money, pretty, type Entry, type Filters, type Meta } from '../lib/api';

export function Pill({ children, tone = '' }: { children: ReactNode; tone?: string }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}

const tones: Record<string, string> = {
  Critical: 'red', High: 'amber', Medium: 'blue', Low: 'green', Open: 'amber', 'Under review': 'blue',
  'Awaiting evidence': 'amber', Escalated: 'red', Resolved: 'green', 'False positive': '', Reopened: 'blue',
  success: 'green', successful: 'green', pending: 'amber', failed: 'red', reversed: 'blue',
};
export function Status({ value }: { value?: string }) {
  return value ? <Pill tone={tones[value]}>{pretty(value)}</Pill> : <>—</>;
}

export function Loading({ text = 'Loading workspace…' }: { text?: string }) {
  return <div className="empty" role="status"><LoaderCircle className="spinner" size={23} /><span>{text}</span></div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><Database size={22} aria-hidden="true"/><strong>{title}</strong>{children && <div>{children}</div>}</div>;
}

export function ErrorBanner({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="error-banner" role="alert"><AlertCircle size={18}/><span>{message}</span>{retry && <button className="btn" onClick={retry}>Retry</button>}</div>;
}

export function Section({ title, description, action, children, className = '' }: { title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`} aria-label={title}>
    <div className="panel-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</div>
    {children}
  </section>;
}

export function PageHeading({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1><p>{description}</p></div>{actions && <div className="page-actions">{actions}</div>}</div>;
}

export function Select({ label, value, options, onChange, all, disabled }: { label: string; value: string; options: string[]; onChange: (value: string) => void; all?: string; disabled?: boolean }) {
  return <label className="field"><span>{label}</span><select aria-label={label} value={value} onChange={event => onChange(event.target.value)} disabled={disabled}>
    {all && <option value="">{all}</option>}{options.map(option => <option key={option} value={option}>{option.includes('_') ? pretty(option) : option}</option>)}
  </select></label>;
}

export function FilterBar({ meta, value, onChange, children }: { meta: Meta; value: Filters; onChange: (value: Filters) => void; children?: ReactNode }) {
  return <div className="filter-bar">
    <Select label="Payment cycle" value={value.cycle} options={meta.cycles} all="All cycles" onChange={cycle => onChange({ ...value, cycle })} />
    <Select label="State" value={value.state} options={meta.states} all="All states" onChange={state => onChange({ ...value, state })} />
    <Select label="Provider" value={value.provider} options={meta.providers} all="All providers" onChange={provider => onChange({ ...value, provider })} />
    {children}
  </div>;
}

export function Pager({ page, limit, total, onChange }: { page: number; limit: number; total: number; onChange: (page: number) => void }) {
  return <div className="pager"><span>{total ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} of ${total.toLocaleString()}` : '0 records'}</span><div>
    <button className="btn icon-btn" aria-label="Previous page" disabled={page <= 1} onClick={() => onChange(page - 1)}><ArrowLeft size={16}/></button>
    <button className="btn icon-btn" aria-label="Next page" disabled={page * limit >= total} onClick={() => onChange(page + 1)}><ArrowRight size={16}/></button>
  </div></div>;
}

export function SortLabel({ label, name, sort, direction, onChange }: { label: string; name: string; sort: string; direction: string; onChange: (name: string) => void }) {
  return <button className="table-sort" onClick={() => onChange(name)} aria-label={`Sort by ${label}`}>{label}{name === sort && (direction === 'asc' ? <ArrowUp size={13}/> : <ArrowDown size={13}/>)}</button>;
}

export function Information({ children }: { children: ReactNode }) {
  return <div className="info"><CircleHelp size={17} aria-hidden="true"/><span>{children}</span></div>;
}

export function EntryFields({ record }: { record: Entry }) {
  return <dl className="field-list">{Object.entries(record).filter(([, value]) => value !== null && value !== undefined && value !== '').map(([key, value]) => <div key={key}>
    <dt>{pretty(key.replace(/_minor$/, ''))}</dt><dd>{typeof value === 'number' && /_minor$/.test(key) ? money(value) : display(value)}</dd>
  </div>)}</dl>;
}

export function EventList({ events }: { events: Entry[] }) {
  if (!events.length) return <Empty title="No activity recorded" />;
  return <ol className="events">{events.map((event, index) => {
    const eventName = display(field(event, 'kind', 'action'));
    const actor = display(field(event, 'actor', 'user'));
    const when = field(event, 'createdAt', 'timestamp');
    return <li key={display(field(event, 'id')) + index}><span className="timeline-point"/><div>
      <strong>{pretty(eventName.replaceAll('.', ' · '))}</strong><span className="event-meta">{actor} · {asDate(when, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} UTC</span>
      {typeof event.body === 'string' && <p>{event.body}</p>}
      {typeof event.status === 'string' && <Status value={event.status}/>}
      {typeof event.amount === 'number' && <p>{money(event.amount)}</p>}
    </div></li>;
  })}</ol>;
}
