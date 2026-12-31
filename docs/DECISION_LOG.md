# Decision log

| Decision | Reason | Trade-off |
| --- | --- | --- |
| Node.js and embedded SQLite for the runnable backend | The development host had Node 22, no Python or Docker executable and restricted registry access | FastAPI, SQLAlchemy, Pandas, PostgreSQL and Alembic were deferred |
| Store source rows separately from results and review actions | Reconciliation can rerun without mutating the evidence or erasing the investigation | Source relations live partly in the application schema |
| Use kobo integers | Two-decimal naira amounts and totals remain exact | Foreign currencies and FX accounting require an expanded model |
| Require explicit human allocation for fuzzy suggestions | An approximate identifier cannot establish that a transaction paid an approval | Some valid matches require manual work |
| Report provisional exposure independently of verified recovery | A difference represents a review question and may have a legitimate explanation | Reporting needs distinct amount definitions |
| Support local rule-based summaries | The core demo can run offline without credentials or service charges | Only a separately configured live provider can be used to evaluate an LLM |
| Use fictional programme data and policies | The portfolio can show known scenarios without collecting beneficiary information | Synthetic benchmarks cannot establish field performance |
| Add a native Ollama provider | The local app can use a free model through a constrained schema and loopback transport | Runtime installation, model storage and CPU latency become local operational costs |
| Append metadata to existing case events and checkpoint evaluation separately | Existing case history stays readable and synthetic failed outputs can be examined independently | Historical analyses predating evidence fingerprints display as historical versions |

## Development attribution

Trace was implemented with assistance from OpenAI Codex. The product brief and standalone prototype were supplied by the requester. The generated source, test suites, synthetic datasets and technical documentation should be reviewed before being used as evidence of an individual contributor’s skills. Benchmark results come from the executable synthetic experiments.
