'use client';

import { Check, Download, FileSpreadsheet, UploadCloud } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, asDate, count, messageOf, pretty, useApi } from '../lib/api';
import { Empty, ErrorBanner, Information, Loading, PageHeading, Pill, Section } from './ui';

const sourceNames = { beneficiaries: 'Beneficiaries', approvals: 'Approved payments', transactions: 'Provider transactions', confirmations: 'Payment confirmations', complaints: 'Complaints' };
type Kind = keyof typeof sourceNames;
type Preview = {
  id: string; kind: Kind; filename: string; columns: string[]; mapping: Record<string, string>; fields: string[];
  required: string[]; missing: string[]; total: number; acceptedCount: number; rejectedCount: number; duplicate: boolean;
  rows: string[][]; types: Record<string, string>; errors: { row: number; error: string }[]; warnings: string[];
};
type Batch = { id: string; kind: Kind; filename: string; committedAt?: string; createdAt: string; synthetic: boolean; acceptedCount: number; rejectedCount: number };

function encodeFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1]);
    reader.onerror = () => reject(new Error('The browser could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export function DataSources({ reloadMeta }: { reloadMeta: () => void }) {
  const [kind, setKind] = useState<Kind>('beneficiaries');
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [mappingDirty, setMappingDirty] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const history = useApi<{ items: Batch[] }>('imports');

  function selectFile(next?: File) {
    setPreview(undefined); setMapping({}); setMappingDirty(false); setStatus(''); setError('');
    if (next && (!/\.(csv|xlsx)$/i.test(next.name) || next.size > 12 * 1024 * 1024 || !next.size)) {
      setFile(undefined); setError('Choose a non-empty CSV or XLSX file up to 12 MB.'); return;
    }
    setFile(next);
  }

  async function validate() {
    if (!file) return;
    setBusy(true); setError(''); setStatus('');
    try {
      const content = await encodeFile(file);
      const next = await api<Preview>('imports/preview', { body: { kind, filename: file.name, content, mapping } });
      setPreview(next); setMapping(next.mapping); setMappingDirty(false); history.reload();
    } catch (reason) { setError(messageOf(reason)); } finally { setBusy(false); }
  }

  async function commit() {
    if (!preview || mappingDirty) return;
    setError(''); setBusy(true);
    try {
      const batch = await api<Batch>(`imports/${preview.id}/commit`, { body: {} });
      selectFile(); setStatus(`Imported ${count(batch.acceptedCount)} records. Run reconciliation to update payment results.`);
      if (fileInput.current) fileInput.current.value = '';
      history.reload(); reloadMeta();
    } catch (reason) { setError(messageOf(reason)); } finally { setBusy(false); }
  }

  return <>
    <PageHeading title="Data Sources" description="Validate and import anonymised programme records." actions={<a className="btn" href="#/reconciliation">Go to reconciliation</a>}/>
    <Section title="Import records" description="Import beneficiaries before their approvals and complaints. Import transactions before their confirmations.">
      <div className="import-body">
        <div className="import-toolbar"><label className="field"><span>Data source type</span><select aria-label="Data source type" value={kind} disabled={busy} onChange={event => { setKind(event.target.value as Kind); selectFile(file); }}>{Object.entries(sourceNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <a className="btn" href={`/api/templates/${kind}?format=csv`}><Download size={16}/> CSV template</a><a className="btn" href={`/api/templates/${kind}?format=xlsx`}><Download size={16}/> XLSX template</a>
        </div>
        <div className={`drop-zone ${dragging ? 'dragging' : ''}`} onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); if (!busy) selectFile(event.dataTransfer.files[0]); }}>
          {file ? <FileSpreadsheet size={28}/> : <UploadCloud size={29}/>}
          <strong>{file?.name || 'Drop a source file here'}</strong><span>{file ? `${new Intl.NumberFormat('en-NG', { maximumFractionDigits: 1 }).format(file.size / 1024)} KB` : 'CSV or XLSX · up to 12 MB'}</span>
          <input ref={fileInput} className="sr-only" type="file" aria-label="Select CSV or XLSX file" accept=".csv,.xlsx" disabled={busy} onChange={event => selectFile(event.target.files?.[0])}/>
          <button type="button" className="btn" disabled={busy} onClick={() => fileInput.current?.click()}>{file ? 'Replace file' : 'Choose file'}</button>
        </div>
        {error && <ErrorBanner message={error}/>} {status && <div className="success" role="status"><Check size={17}/>{status}</div>}
        <div className="form-footer"><button className="btn primary" type="button" disabled={!file || busy} onClick={validate}>{busy ? 'Processing…' : mappingDirty ? 'Revalidate mapping' : 'Preview import'}</button></div>
      </div>
    </Section>
    {preview && <Section title="Import preview" description={`${sourceNames[preview.kind]} · ${preview.filename}`} action={<Pill tone={preview.duplicate ? 'amber' : 'blue'}>{preview.duplicate ? 'Already imported' : 'Awaiting confirmation'}</Pill>}>
      <div className="inline-stats"><div><span>Source records</span><b>{count(preview.total)}</b></div><div><span>Accepted</span><b>{count(preview.acceptedCount)}</b></div><div><span>Rejected</span><b>{count(preview.rejectedCount)}</b></div><div><span>Required fields missing</span><b>{count(preview.missing.length)}</b></div></div>
      {preview.duplicate && <Information>This file was already committed for this source type.</Information>}
      {preview.missing.length > 0 && <ErrorBanner message={`Required mapping to review: ${preview.missing.map(pretty).join(', ')}.`}/>}
      {preview.warnings?.map(item => <Information key={item}>{item}</Information>)}
      <details className="filter-details mapping-panel" open={preview.missing.length > 0 ? true : undefined}><summary>Column mapping</summary><div className="mapping-grid">{preview.fields.map(field => <label className="field" key={field}><span>{pretty(field)}{preview.required.includes(field) && ' *'}</span><select aria-label={`Map ${pretty(field)}`} value={mapping[field] ?? ''} disabled={busy} onChange={event => { setMapping({ ...mapping, [field]: event.target.value }); setMappingDirty(true); }}><option value="">Unmapped</option>{preview.columns.map(column => <option key={column} value={column}>{column} ({preview.types[column]})</option>)}</select></label>)}</div></details>
      <div className="table-wrap"><table><thead><tr>{preview.columns.map(column => <th key={column}>{column}<span className="table-secondary">{preview.types[column]}</span></th>)}</tr></thead><tbody>{preview.rows.map((row, index) => <tr key={index}>{preview.columns.map((column, position) => <td key={column}>{row[position] || '—'}</td>)}</tr>)}</tbody></table></div>
      {preview.errors.length > 0 && <div className="import-body"><h3>Validation errors</h3><ul className="bullet-list">{preview.errors.map(item => <li key={item.row}>Row {item.row} · {item.error}</li>)}</ul><a className="btn" href={`/api/imports/${preview.id}/rejected`}><Download size={16}/> Download rejected records</a></div>}
      <div className="form-footer confirmation-row"><p>{mappingDirty ? 'Revalidate the edited mapping before committing.' : 'Confirm to add accepted records to this workspace.'}</p><button className="btn primary" disabled={busy || mappingDirty || preview.duplicate || !preview.acceptedCount || preview.missing.length > 0} onClick={commit}>{busy ? 'Processing…' : 'Confirm import'}</button></div>
    </Section>}
    <Section title="Import history" description="Source batches and validation outcomes">
      {history.loading && <Loading text="Loading imports…"/>}{history.error && <ErrorBanner message={history.error} retry={history.reload}/>}
      {history.data && (history.data.items.length ? <div className="table-wrap"><table><thead><tr><th>File</th><th>Source</th><th>Outcome</th><th>Accepted</th><th>Rejected</th><th>Recorded</th></tr></thead><tbody>{history.data.items.map(item => <tr key={item.id}><td>{item.filename}{item.synthetic && <span className="table-secondary">Synthetic data</span>}</td><td>{sourceNames[item.kind] ?? pretty(item.kind)}</td><td><Pill tone={item.committedAt ? 'green' : 'blue'}>{item.committedAt ? 'Committed' : 'Previewed'}</Pill></td><td>{count(item.acceptedCount)}</td><td>{item.rejectedCount ? <a className="record-link" href={`/api/imports/${item.id}/rejected`}>{count(item.rejectedCount)} · Download</a> : '0'}</td><td>{asDate(item.committedAt ?? item.createdAt)}</td></tr>)}</tbody></table></div> : <Empty title="No imports recorded"/>)}
    </Section>
  </>;
}
