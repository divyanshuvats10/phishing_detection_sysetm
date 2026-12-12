"""Builds the prompt from retrieved chunks and streams Claude's explanation."""

from collections.abc import AsyncIterator

import anthropic

from app.config import settings
from app.retrieval import Retrieved

SYSTEM_PROMPT = """You explain to non-technical users why a link or email was flagged as phishing.

You are given:
- the suspicious item (URL and/or email text),
- the signals PhisCease's classifier detected,
- numbered excerpts from threat reports ([S1], [S2], ...).

Write 3-6 short bullet points in plain English. Each bullet names one warning sign
present in THIS item and, when an excerpt supports it, cites it like [S2].
Only cite excerpts you actually used. Do not invent signals that aren't in the item
or the classifier output. End with one line telling the user what to do next.
If the evidence is weak, say so instead of overstating."""

client = anthropic.AsyncAnthropic()  # reads ANTHROPIC_API_KEY or an `ant auth login` profile


def build_user_message(item: str, verdict: str, signals: list[str], chunks: list[Retrieved]) -> str:
    excerpts = "\n\n".join(
        f"[S{i}] (source: {c.source})\n{c.text}" for i, c in enumerate(chunks, start=1)
    )
    signal_lines = "\n".join(f"- {s}" for s in signals) or "- (none provided)"
    return (
        f"<item>\n{item}\n</item>\n\n"
        f"<classifier verdict=\"{verdict}\">\n{signal_lines}\n</classifier>\n\n"
        f"<excerpts>\n{excerpts}\n</excerpts>"
    )


async def stream_explanation(
    item: str, verdict: str, signals: list[str], chunks: list[Retrieved]
) -> AsyncIterator[str]:
    async with client.beta.messages.stream(
        model=settings.claude_model,
        max_tokens=4000,
        system=SYSTEM_PROMPT,
        output_config={"effort": settings.claude_effort},
        # If the model declines (e.g. a safety classifier trips on phishing text),
        # the API retries on a fallback model inside the same call.
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        messages=[{"role": "user", "content": build_user_message(item, verdict, signals, chunks)}],
    ) as stream:
        async for text in stream.text_stream:
            yield text
        final = await stream.get_final_message()
        if final.stop_reason == "refusal":
            yield "\n\n(The model declined to explain this item.)"
