"""Evaluate retrieval and citations.

Usage:
  python -m eval.run_eval              # retrieval only (free, no API calls)
  python -m eval.run_eval --generate   # also call Claude and check citations (costs tokens)

Metrics:
  retrieval_hit@k  - share of cases where at least one expected source is in the top k
  source_recall@k  - share of all expected sources that were retrieved
  citation_valid   - share of [Sn] citations in answers that point to a retrieved excerpt
Grade `expected_points` coverage by hand (or add an LLM judge later).
"""

import argparse
import asyncio
import json
import re
from pathlib import Path

from app.config import settings
from app.explainer import stream_explanation
from app.retrieval import retrieve

CASES = Path(__file__).parent / "cases.jsonl"


async def generate(case, chunks) -> str:
    parts = [t async for t in stream_explanation(case["item"], "phishing", case["signals"], chunks)]
    return "".join(parts)


def main(do_generate: bool) -> None:
    cases = [json.loads(line) for line in CASES.read_text(encoding="utf-8").splitlines() if line.strip()]
    hits, recalled, expected_total = 0, 0, 0
    cites_ok, cites_total = 0, 0

    for case in cases:
        chunks = retrieve(case["item"] + "\n" + "\n".join(case["signals"]))
        got = {c.source for c in chunks}
        expected = set(case["expected_sources"])
        hits += bool(got & expected)
        recalled += len(got & expected)
        expected_total += len(expected)
        print(f"[{case['id']}] retrieved={sorted(got)} expected={sorted(expected)}")

        if do_generate:
            answer = asyncio.run(generate(case, chunks))
            refs = [int(n) for n in re.findall(r"\[S(\d+)\]", answer)]
            cites_total += len(refs)
            cites_ok += sum(1 for n in refs if 1 <= n <= len(chunks))
            print(answer, "\n" + "-" * 60)

    n = len(cases)
    print(f"\nretrieval_hit@{settings.top_k}: {hits / n:.2f}")
    print(f"source_recall@{settings.top_k}: {recalled / expected_total:.2f}")
    if do_generate:
        print(f"citation_valid: {cites_ok / cites_total:.2f}" if cites_total else "citation_valid: no citations")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--generate", action="store_true")
    main(parser.parse_args().generate)
