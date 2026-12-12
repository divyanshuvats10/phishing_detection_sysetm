"""Chunk, embed and load threat documents into pgvector.

Usage:  python -m scripts.ingest data/threat_docs
Re-running replaces chunks for each source file.
"""

import sys
from pathlib import Path

from app.chunking import chunk_text
from app.config import settings
from app.db import connect
from app.embeddings import embed


def ingest(folder: Path) -> None:
    files = sorted(p for p in folder.rglob("*") if p.suffix.lower() in {".md", ".txt"} and p.name != "README.md")
    if not files:
        print(f"No .md/.txt files found in {folder}")
        return

    with connect() as conn:
        for path in files:
            source = path.relative_to(folder).as_posix()
            chunks = chunk_text(path.read_text(encoding="utf-8"), source, settings.chunk_size, settings.chunk_overlap)
            vectors = embed([c.text for c in chunks])
            with conn.transaction():
                conn.execute("DELETE FROM chunks WHERE source = %s", (source,))
                with conn.cursor() as cur:
                    cur.executemany(
                        "INSERT INTO chunks (source, chunk_index, content, embedding) VALUES (%s, %s, %s, %s)",
                        [(c.source, c.index, c.text, v) for c, v in zip(chunks, vectors)],
                    )
            print(f"{source}: {len(chunks)} chunks")


if __name__ == "__main__":
    ingest(Path(sys.argv[1] if len(sys.argv) > 1 else "data/threat_docs"))
