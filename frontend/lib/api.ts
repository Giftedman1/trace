'use client';

import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(public status: number, message: string, public demoEnabled?: boolean, public publicDemo?: boolean) { super(message); }
}

export function parameters(values: Record<string, string | number | undefined>) {
  return new URLSearchParams(Object.entries(values).filter(([, value]) => value !== undefined && value !== '').map(([key, value]) => [key, String(value)])).toString();
}

export async function api<T>(path: string, options?: { body?: object; signal?: AbortSignal }) {
  const response = await fetch(`/api/${path}`, {
    signal: options?.signal,
    method: options?.body === undefined ? 'GET' : 'POST',
    headers: options?.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: options?.body === undefined ? undefined : JSON.stringify(options.body),
    cache: 'no-store',
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = result.message ?? result.error?.message ?? result.error ?? result.detail;
    throw new ApiError(response.status, typeof message === 'string' ? message : `Request failed (${response.status}).`, result.demoEnabled, result.publicDemo);
  }
  return result as T;
}

export function useApi<T>(path: string | null) {
  const [result, setResult] = useState<{ path: string; data?: T; error?: string; status?: number; demoEnabled?: boolean; publicDemo?: boolean }>();
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => { setResult(current => current?.data ? current : undefined); setVersion(value => value + 1); }, []);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    api<T>(path, { signal: controller.signal }).then(data => setResult({ path, data })).catch(error => {
      if (!controller.signal.aborted) setResult({ path, error: messageOf(error), status: error instanceof ApiError ? error.status : undefined,
        demoEnabled: error instanceof ApiError ? error.demoEnabled : undefined, publicDemo: error instanceof ApiError ? error.publicDemo : undefined });
    });
    return () => controller.abort();
  }, [path, version]);
  const current = result?.path === path ? result : undefined;
  return { loading: Boolean(path && !current), data: current?.data, error: current?.error, status: current?.status,
    demoEnabled: current?.demoEnabled, publicDemo: current?.publicDemo, reload };
}

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'The request did not complete.';
}

export type User = { username: string; role: string };
export type Meta = {
  organisation: string;
  programme: { id: string; name: string };
  cycles: string[];
  states: string[];
  providers: string[];
  users: string[];
  user: User;
  demo: boolean;
  publicDemo?: boolean;
  sandbox?: boolean;
  mixed?: boolean;
};

export type Filters = { cycle: string; state: string; provider: string };
export type Case = {
  id: string; programmeId: string; approvalId?: string; beneficiaryId?: string; state?: string; cycle?: string;
  provider?: string; category: string; flags: string[]; approved: number; confirmed: number; difference: number;
  exposure: number; priority: string; score?: number; status: string; assignee?: string; createdAt: string;
  ageDays?: number; active?: boolean; hasAnalysis?: boolean; occurredAt?: string;
  provenance?: 'synthetic' | 'mixed' | 'imported' | 'unknown';
};
export type Entry = Record<string, unknown>;
export type CaseDetail = Case & {
  approval: Entry | null; transactions: Entry[]; confirmations: Entry[]; complaints: Entry[];
  notes: Entry[]; history: Entry[]; recoveries: Entry[]; analyses: (Analysis | { analysis: Analysis })[];
  candidates: Entry[]; factors?: Entry; expected?: number;
};
export type Analysis = {
  mode: string; model?: string; timestamp: string; summary: string; observations: { text: string; evidenceRefs: string[] }[];
  possibleExplanations: string[]; missingInformation: string[]; verificationSteps: { text: string; policyRef?: string }[];
  policies: { id: string; title: string; section: string; text: string }[]; uncertainty: string; humanReviewRequired: boolean;
  id?: string; provider?: string; latencyMs?: number; cacheHit?: boolean; stale?: boolean; fallbackReason?: string | null;
};
export type AIProviderStatus = {
  status: string; model: string; provider: string; modelAvailable: boolean; cloudAllowed: boolean;
  timeoutMs?: number; lastSuccess?: string | null; checkedAt?: string; evaluationStatus?: string; runtimeVersion?: string; digest?: string;
};
export type Paginated<T> = { items: T[]; total: number; page: number; limit: number };
export type Dashboard = {
  metrics: { approved: number; confirmed: number; beneficiaries: number; matched: number; rate: number; open: number; exposure: number; recovered: number; failed: number; pending: number };
  charts: {
    timeline: { name: string; approved: number; confirmed: number }[];
    category: { name: string; count: number }[];
    region: { name: string; exposure: number }[];
    provider: { name: string; total: number; matched: number; rate: number }[];
    priority: { name: string; count: number }[];
    resolution: { name: string; count: number }[];
  };
  cases: Case[]; activity: Entry[]; quality: (string | Entry)[]; lastImport?: string;
};

const currencyWhole = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 });
export const count = (n?: number) => typeof n === 'number' ? currencyWhole.format(n) : '—';

export function money(kobo?: number, compact = false) {
  if (typeof kobo !== 'number' || !Number.isSafeInteger(kobo)) return '—';
  if (compact) return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', notation: 'compact', maximumFractionDigits: 1 }).format(kobo / 100).replace('NGN', '₦');
  const absolute = Math.abs(kobo);
  const minor = absolute % 100;
  return `${kobo < 0 ? '−' : ''}₦${currencyWhole.format((absolute - minor) / 100)}${minor ? `.${String(minor).padStart(2, '0')}` : ''}`;
}

export function percent(value?: number) {
  if (typeof value !== 'number') return '—';
  return `${new Intl.NumberFormat('en-NG', { maximumFractionDigits: 1 }).format(value)}%`;
}

export function asDate(value: unknown, options?: Intl.DateTimeFormatOptions) {
  if (!value || (typeof value !== 'string' && typeof value !== 'number')) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...(options ?? { day: 'numeric', month: 'short', year: 'numeric' }) }).format(date);
}

const terms: Record<string, string> = { ai: 'AI', id: 'ID', f1: 'F1', api: 'API', xlsx: 'XLSX', csv: 'CSV', ngn: 'NGN' };
export function pretty(value: string) {
  return value.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[_ -]+/).map(word => terms[word.toLowerCase()] ?? `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`).join(' ');
}

export function field(record: Entry, ...keys: string[]) {
  return keys.map(key => record[key]).find(value => value !== undefined && value !== null && value !== '');
}

export function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every(item => typeof item !== 'object')) return value.map(display).join(', ') || '—';
  return JSON.stringify(value) ?? '—';
}
