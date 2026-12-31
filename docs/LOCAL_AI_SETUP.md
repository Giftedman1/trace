# Local AI setup

Trace targets Qwen2.5 1.5B Instruct in Q4_K_M. Ollama publishes the artefact as `qwen2.5:1.5b`, at about 986 MB under Apache 2.0. The Windows 11 x64 test host has an Intel i7-1185G7 with four cores and eight logical processors, Intel Iris Xe graphics, and 15.4 GiB of addressable RAM. About 2.4 GiB of RAM and 142 GiB of storage were free at initial inspection. Node was v22.23.3 and npm was 10.9.9. Dedicated GPU memory and Ollama GPU acceleration were unverified, so the target device is CPU. Confirm actual placement using Ollama's model information. [Ollama model card](https://ollama.com/library/qwen2.5:1.5b), [Qwen model licence](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct), [Intel processor specifications](https://www.intel.com/content/www/us/en/products/sku/208664/intel-core-i71185g7-processor-12m-cache-up-to-4-80-ghz-with-ipu/specifications.html).

Use the official per-user installer or expand the official Windows x64 standalone archive into a writable local folder. Keep the binary and libraries together. [Ollama Windows installation](https://docs.ollama.com/windows).

On the verification host, the official release download repeatedly stalled. Ollama 0.40.26 was installed from the CPU-compatible members of the pinned official Windows archive. All 30 extracted members matched their ZIP sizes and CRCs. Windows reported a valid Authenticode signature on the executable. The selected model blob matched the registry's SHA-256, and Ollama reported digest `65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b`. The model ran on CPU with zero VRAM reported by `/api/ps`.

In a PowerShell session:

```powershell
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_HOST = '127.0.0.1:11434'
ollama serve
```

Exit an existing tray server before starting this explicit configuration. In a second PowerShell session:

```powershell
$env:OLLAMA_HOST = '127.0.0.1:11434'
ollama pull qwen2.5:1.5b
ollama list
```

On the current project host, `powershell -File scripts/start-local-ollama.ps1` reuses the portable CPU runtime and its verified model under the workspace runtime directory. The script also supports an ordinary Ollama installation on PATH.

In Trace's ignored `.env` set `AI_ENABLED=true`, `AI_PROVIDER=ollama`, `AI_MODEL=qwen2.5:1.5b`, `OLLAMA_BASE_URL=http://127.0.0.1:11434` and `AI_ALLOW_CLOUD=false`. Run `npm run ai:check` for the runtime version and digest, and `npm run ai:smoke` for five synthetic inference cases. Start Trace with `npm start`. In Settings, use **Test Connection**. Open a synthetic case and select **Generate summary**.

The installed workflow can run offline. Local inference uses CPU time, memory and electricity. A missing-model result means the configured tag is absent. An unavailable result means the server could not be reached. For an interrupted download, complete the official installation and model pull before repeating the check.
