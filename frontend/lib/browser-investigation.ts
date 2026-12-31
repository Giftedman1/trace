import type { MLCEngineInterface } from '@mlc-ai/web-llm';
import { api, type Analysis } from './api';

export const browserModel = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';
const modelRevision = '9bd564b064631febf14deadcac492efb761d60c3';
type Device = Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } };

export async function supportsBrowserModel() {
  try {
    if (!isSecureContext) return false;
    return Boolean((await (navigator as Device).gpu?.requestAdapter())?.features.has('shader-f16'));
  } catch { return false; }
}

export function createBrowserInvestigation() {
  const worker = new Worker(new URL('./browser-investigation.worker.ts', import.meta.url), { type: 'module' });
  let engine: MLCEngineInterface | undefined;
  return {
    cancel: () => worker.terminate(),
    async run(path: string, signal: AbortSignal, progress: (message: string, value?: number) => void) {
      const { fingerprint, data, schema } = await api<{ fingerprint: string; data: unknown; schema: unknown }>(path, { signal });
      if (!engine) {
        const { CreateWebWorkerMLCEngine, prebuiltAppConfig } = await import('@mlc-ai/web-llm');
        const model = prebuiltAppConfig.model_list.find(entry => entry.model_id === browserModel);
        if (!model) throw new Error('The configured browser model is unavailable.');
        signal.throwIfAborted();
        engine = await CreateWebWorkerMLCEngine(worker, browserModel, {
          appConfig: { model_list: [{ ...model, model: `${model.model}/resolve/${modelRevision}/`, required_features: ['shader-f16'] }] },
          initProgressCallback: update => progress('Downloading or loading model', update.progress),
        });
      }
      const active = engine;
      const prompt = 'Select and rank the allowed options for a human payment investigator. Return JSON only. Include ledger and at least one transaction key when available. Include every key from missing once. Select an offered policy when present. Set humanReviewRequired to true. Do not add explanations or references outside the provided options.';
      for (let attempt = 0; attempt < 2; attempt++) {
        signal.throwIfAborted();
        progress(attempt ? 'Retrying evidence selection' : 'Generating investigation guidance');
        const reminder = attempt ? ' The prior selection was invalid. Check the ledger and transaction requirement, every missing key, the allowed policy keys, and the required human review flag before submitting JSON.' : '';
        const completion = await active.chat.completions.create({
          messages: [{ role: 'system', content: prompt + reminder }, { role: 'user', content: JSON.stringify(data) }],
          max_tokens: 320, temperature: 0, stream: false,
          response_format: { type: 'json_object', schema: JSON.stringify(schema) },
        });
        try {
          const selection: unknown = JSON.parse(completion.choices[0].message.content ?? '');
          return (await api<{ analysis: Analysis }>(path, { body: { fingerprint, selection }, signal })).analysis;
        } catch (error) {
          if (signal.aborted || attempt === 1) throw error;
        }
      }
      throw new Error('The model selection was unavailable.');
    },
  };
}
