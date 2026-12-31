# TRACE product demonstration

[Download the captioned MP4](https://github.com/Giftedman1/trace/releases/download/v1.0.2/trace-demo.mp4) · [Download the subtitle file](media/trace-demo.srt)

The recording follows a payment discrepancy through a separate synthetic TRACE workspace. The Qwen segment uses a validated, uncached response from local Ollama. The evaluation segment uses the existing published results.

## Transcript and chapters

| Approximate time | What happens |
| --- | --- |
| 0:00 | TRACE connects approvals, provider records and investigation evidence. Finance teams use these records to trace differences between what was approved and what was paid. |
| 0:12 | The Overview shows approved disbursements, confirmed payments, reconciliation rate and unresolved exposure. Open cases are ranked for review. |
| 0:32 | The investigator previews and confirms synthetic CSV imports, then runs deterministic reconciliation to refresh the matches and exception counts. |
| 0:54 | The investigator filters for underpayments, opens a case, checks the approved and confirmed amounts, and expands the provider evidence. |
| 1:16 | A fresh Qwen2.5 1.5B response is generated through Ollama. The investigator reads the evidence, policy guidance and verification steps. TRACE supplies the financial figures from records. |
| 1:50 | The investigator saves a note and marks the case as awaiting evidence. The audit log records the change. The reporting workspace offers CSV, XLSX and print-ready HTML exports. |
| 2:14 | The AI-assisted, human-reviewed comparison covers 20 synthetic cases, 40 responses and 280 criterion ratings. Rules scored 71.71% overall and the local Qwen system scored 73.14%. The Qwen system received 14 of 20 preferences. Rules scored higher on actionability and completeness. |
| 2:37 | The film returns to the workspace and points to the repository for the implementation, test suite and evaluation methodology. |

## Reproduce the recording

Install the project and build the frontend using the [README instructions](../README.md#getting-started). Install [FFmpeg](https://ffmpeg.org/download.html), install the Playwright browser and prepare [local Ollama inference](LOCAL_AI_SETUP.md).

```sh
npm exec -- playwright-core install chromium
node --env-file-if-exists=.env scripts/record-product-demo.mjs
node scripts/create-demo-artwork.mjs data/runtime/trace-demo/dashboard.png
```

The capture expects `ffmpeg` on `PATH`. You can set `TRACE_FFMPEG` or `TRACE_BROWSER_EXECUTABLE` to use a specific local binary. On Windows the scripts use Microsoft Edge when it is installed at its default path. The recorder starts an isolated in-memory SQLite workspace on loopback, imports the synthetic templates and requires a fresh validated local response. MP4, SRT, temporary frames and capture metadata are written under `data/runtime/trace-demo/` by default. The artwork script uses the captured dashboard to generate the thumbnail and GitHub social card.
