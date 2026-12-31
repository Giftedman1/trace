# Browser AI investigation

On a supported device, open a case in either public demo mode and choose **Generate AI investigation**. Confirm the download to enable fresh generation on that device. The first download is approximately **880 MB**. WebLLM caches model assets when browser storage permits. Cancel generation from the case panel. Keeping the case open allows subsequent requests to reuse the loaded model. Switching cases releases the worker and can require model initialization from cache again.

| Setting | Browser implementation |
| --- | --- |
| Model | `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` |
| Runtime | `@mlc-ai/web-llm` 0.2.84, dedicated Web Worker and WebGPU |
| Format | MLC 4-bit `q4f16_1`, with an MLC-compiled WebAssembly model library |
| Requirements | HTTPS or localhost, a WebGPU adapter with `shader-f16`, sufficient browser storage, and graphics memory. WebLLM estimates about 1.63 GB for this model. |

The weights are pinned to [the MLC conversion revision](https://huggingface.co/mlc-ai/Qwen2.5-1.5B-Instruct-q4f16_1-MLC/tree/9bd564b064631febf14deadcac492efb761d60c3). The underlying [Qwen2.5 1.5B Instruct model](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct) is Apache 2.0 licensed. The [WebLLM model catalogue](https://webllm.mlc.ai/models/) provides runtime requirements and memory estimates.

TRACE sends bounded case facts and allowed options to the browser worker. Names, source identifiers, notes, provider names and free-text spreadsheet or complaint contents are excluded from the model input. The external model host serves static assets. It does not receive the investigation facts. The worker returns structured selections, which TRACE validates against the current case before displaying the result. The server renders amounts and evidence references from the reconciliation records. Sample workspace cases can include the relevant fictional programme policy. Uploaded cases use their own evidence and generic verification steps.

If the device cannot load the model or its selection fails validation, use **Generate rules summary**. TRACE tries a bounded second selection after a validation failure and switches to rules when it cannot return a validated result. Browser results are temporary. Record verified findings in a case note if you want them visible later in the same workspace.

A slow connection may need another attempt to finish the first download. Retry in the same browser profile to reuse cached model files. If Render restarts while the model is loading, start a new workspace and reimport your test files before retrying. The browser cache and the temporary workspace have independent lifetimes.

**AI Evaluation** shows saved examples from the earlier Ollama study. Browser WebLLM, recorded outputs, deterministic rules and [live Ollama](LOCAL_AI_SETUP.md) are labelled separately. The frozen Ollama results describe the original CPU-hosted Q4_K_M configuration and do not measure this browser implementation.
