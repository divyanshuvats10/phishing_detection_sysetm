# PhisCease Explainer

A RAG service that explains in plain English why PhisCease flagged a link or email as phishing, citing threat reports as evidence.

## Pipeline

```
threat_docs/*.md ──chunk (1200 chars, 200 overlap)──► embed (MiniLM, 384-d) ──► pgvector (HNSW)
                                                                                   │
POST /explain {item, verdict, signals} ──embed query──► top-k cosine search ◄──────┘
        │                                                    │
        └──────────► Claude (excerpts as [S1]..[Sk]) ◄───────┘
                              │
                   SSE stream: sources → delta... → done
```

## Run locally

```powershell
docker compose up -d
python -m venv .venv; .venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m scripts.ingest data/threat_docs
ant auth login   # or set ANTHROPIC_API_KEY
uvicorn app.main:app --reload
```

```powershell
curl.exe -N -X POST localhost:8000/explain -H "Content-Type: application/json" -d '{\"item\":\"https://paypal.com.account-check.example/login\",\"signals\":[\"brand name in subdomain\"]}'
```

## Evaluation

```powershell
python -m eval.run_eval              # retrieval metrics only (free)
python -m eval.run_eval --generate   # + citation validity (calls the API)
```

| Config | hit@5 | recall@5 | citation_valid |
|---|---|---|---|
| baseline (1200/200, k=5) | | | |

## Notes
- Embeddings use `fastembed` (all-MiniLM-L6-v2 through ONNX Runtime, no PyTorch). It gives the same vectors as `sentence-transformers` (cosine 1.000 on the sample docs) in about 250 MB of memory instead of about 590 MB, so the service fits a 512 MB instance. The Docker image downloads the model at build time.
- Model defaults to `claude-opus-5-5` at `medium` effort; set `CLAUDE_MODEL` / `CLAUDE_EFFORT` in `.env` to tune cost.
- Server-side refusal fallback is enabled, since phishing text can occasionally trip safety classifiers.

## Roadmap
- [ ] Collect 30–50 real threat documents
- [ ] Grow `eval/cases.jsonl` to ~50 cases, try chunk sizes and top-k
- [ ] Call `/explain` from the PhisCease UI and render citations
- [ ] Deploy alongside PhisCease
