import json

from fastapi import FastAPI
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.explainer import stream_explanation
from app.retrieval import retrieve

app = FastAPI(title="PhisCease Explainer")


class ExplainRequest(BaseModel):
    item: str = Field(..., max_length=20_000, description="URL and/or email text")
    verdict: str = Field("phishing", description="PhisCease classifier verdict")
    signals: list[str] = Field(default_factory=list, description="Features the classifier flagged")


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/explain")
async def explain(req: ExplainRequest):
    query = req.item + "\n" + "\n".join(req.signals)
    chunks = await run_in_threadpool(retrieve, query)

    async def events():
        # Send sources first so the UI can render citation links while text streams.
        yield _sse("sources", {
            "sources": [
                {"ref": f"S{i}", "source": c.source, "score": round(c.score, 3)}
                for i, c in enumerate(chunks, start=1)
            ]
        })
        async for text in stream_explanation(req.item, req.verdict, req.signals, chunks):
            yield _sse("delta", {"text": text})
        yield _sse("done", {})

    return StreamingResponse(events(), media_type="text/event-stream")
