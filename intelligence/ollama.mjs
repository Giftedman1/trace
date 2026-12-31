import { setTimeout as delay } from 'node:timers/promises';

export const PROMPT_VERSION = 'trace-investigation-ollama-v2';
const queues = new Map();

export class ProviderError extends Error {
  constructor(code, message, retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

const enabled = value => /^(1|true)$/i.test(value ?? '');
const bounded = (value, fallback, min, max) => {
  if (value == null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) throw new RangeError('Invalid local inference setting.');
  return number;
};

export function ollamaConfiguration(env) {
  const url = new URL(env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434');
  if (!['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) || url.protocol !== 'http:' ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Ollama must use a configured loopback HTTP origin.');
  }
  const model = env.AI_MODEL || 'qwen2.5:1.5b';
  if (!/^[a-z\d][a-z\d._-]{0,60}:[a-z\d][a-z\d._-]{0,60}$/i.test(model) ||
      /(?:^|[.:-])cloud(?:$|[.:-])/i.test(model)) throw new Error('Select an installed, explicitly tagged local model.');
  return {
    provider: 'ollama', model, baseURL: url.origin, cloudAllowed: false,
    timeoutMs: Math.trunc(bounded(env.AI_TIMEOUT_MS, 120_000, 50, 600_000)),
    maxRetries: Math.trunc(bounded(env.AI_MAX_RETRIES, 1, 0, 1)),
    concurrency: Math.trunc(bounded(env.AI_CONCURRENCY, 1, 1, 4)),
    contextLength: Math.trunc(bounded(env.AI_CONTEXT_LENGTH, 4096, 1024, 32_768)),
    maxOutputTokens: Math.trunc(bounded(env.AI_MAX_OUTPUT_TOKENS, 320, 64, 1200)),
    temperature: bounded(env.AI_TEMPERATURE, 0, 0, 1),
    cacheEnabled: env.AI_CACHE_ENABLED == null || enabled(env.AI_CACHE_ENABLED),
  };
}

async function request(config, path, { body, signal, timeout = config.timeoutMs } = {}) {
  try {
    const timeoutSignal = AbortSignal.timeout(timeout);
    const response = await fetch(config.baseURL + path, {
      redirect: 'error', signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal,
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ProviderError('http_' + response.status, 'Ollama rejected the local request.', response.status >= 500 || response.status === 429);
    }
    return await response.json();
  } catch (error) {
    if (signal?.aborted) throw new ProviderError('cancelled', 'Local generation was cancelled.');
    if (error instanceof ProviderError) throw error;
    if (error.name === 'TimeoutError') throw new ProviderError('timeout', 'Local inference timed out.', true);
    if (error instanceof SyntaxError) throw new ProviderError('invalid_envelope', 'Ollama returned invalid transport JSON.');
    throw new ProviderError('network', 'The local Ollama server could not be reached.', true);
  }
}

function cloudBacked(info) {
  return Boolean(info?.remote_host || info?.remote_model || info?.details?.remote_host || info?.details?.remote_model);
}

export async function ollamaHealth(config, signal) {
  const timeout = Math.min(4500, config.timeoutMs);
  const [tags, runtime] = await Promise.all([
    request(config, '/api/tags', { signal, timeout }),
    request(config, '/api/version', { signal, timeout }),
  ]);
  const installed = tags.models?.find(entry => entry.name === config.model || entry.model === config.model);
  const common = { provider: 'ollama', model: config.model, runtimeVersion: runtime.version ?? null,
    timeoutMs: config.timeoutMs, cloudAllowed: false };
  if (!installed || cloudBacked(installed) || !installed.digest || !Number.isSafeInteger(installed.size) || installed.size < 1_000_000) {
    return { ...common, status: 'model_missing', modelAvailable: false };
  }
  const details = await request(config, '/api/show', { body: { model: config.model }, signal, timeout });
  if (cloudBacked(details) || !details.model_info || !Object.keys(details.model_info).length) {
    return { ...common, status: 'model_not_local', modelAvailable: false };
  }
  return { ...common, status: 'ready', modelAvailable: true, digest: installed.digest, sizeBytes: installed.size,
    quantization: installed.details?.quantization_level ?? details.details?.quantization_level ?? null };
}

function schedule(config, signal, task) {
  const key = config.baseURL;
  if (!queues.has(key)) queues.set(key, { active: 0, pending: [] });
  const queue = queues.get(key);
  if (queue.pending.length >= 20) throw new ProviderError('busy', 'Local inference queue is full.');
  return new Promise((resolve, reject) => {
    const pump = () => {
      while (queue.pending.length && queue.active < queue.pending[0].concurrency) {
        const job = queue.pending.shift();
        job.start();
      }
      if (!queue.active && !queue.pending.length) queues.delete(key);
    };
    const cancel = () => {
      const index = queue.pending.indexOf(job);
      if (index >= 0) queue.pending.splice(index, 1);
      reject(new ProviderError('cancelled', 'Local generation was cancelled.'));
      pump();
    };
    const job = { concurrency: config.concurrency, start() {
      signal?.removeEventListener('abort', cancel);
      queue.active++;
      Promise.resolve().then(task).then(resolve, reject).finally(() => {
        queue.active--;
        pump();
      });
    } };
    if (signal?.aborted) return cancel();
    signal?.addEventListener('abort', cancel, { once: true });
    queue.pending.push(job);
    pump();
  });
}

const secondsAsMs = value => Number.isFinite(value) ? value / 1e6 : null;

export async function ollamaCompletion(config, payload, { signal, correction } = {}) {
  const schema = payload.response_format.json_schema.schema;
  const raw = await schedule(config, signal, () => request(config, '/api/chat', {
    signal, body: {
      model: config.model, stream: false, format: schema, keep_alive: '15m',
      messages: correction ? [...payload.messages, { role: 'system', content: correction }] : payload.messages,
      options: { temperature: config.temperature, num_ctx: config.contextLength, num_predict: config.maxOutputTokens, seed: 42 },
    },
  }));
  return {
    choices: [{ message: raw.message, finish_reason: raw.done_reason }],
    usage: { prompt_tokens: raw.prompt_eval_count ?? null, completion_tokens: raw.eval_count ?? null,
      total_tokens: Number.isInteger(raw.prompt_eval_count) && Number.isInteger(raw.eval_count) ? raw.prompt_eval_count + raw.eval_count : null },
    timings: { loadMs: secondsAsMs(raw.load_duration), generationMs: secondsAsMs(raw.eval_duration), totalMs: secondsAsMs(raw.total_duration) },
  };
}

export async function warmOllama(config, signal) {
  const modelInfo = await ollamaHealth(config, signal);
  if (modelInfo.status !== 'ready') throw new ProviderError(modelInfo.status, 'The configured local model is not ready.');
  const raw = await schedule(config, signal, () => request(config, '/api/generate', {
    signal, body: { model: config.model, stream: false, keep_alive: '15m', options: { num_ctx: config.contextLength } },
  }));
  let serving;
  try {
    const active = await request(config, '/api/ps', { signal, timeout: Math.min(4500, config.timeoutMs) });
    serving = active.models?.find(entry => entry.digest === modelInfo.digest || entry.name === config.model);
  } catch { /* Resource details vary by runtime version. */ }
  return { ...modelInfo, loadMs: secondsAsMs(raw.load_duration), totalMs: secondsAsMs(raw.total_duration),
    device: Number.isFinite(serving?.size_vram) ? (serving.size_vram === 0 ? 'CPU' : 'GPU or mixed') : null,
    memoryBytes: serving?.size ?? null, vramBytes: serving?.size_vram ?? null };
}

export async function retryPause(signal) {
  await delay(250, undefined, { signal });
}
