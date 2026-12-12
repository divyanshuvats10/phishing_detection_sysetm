from dataclasses import dataclass

from app.config import settings
from app.db import connect
from app.embeddings import embed


@dataclass(frozen=True)
class Retrieved:
    id: int
    source: str
    text: str
    score: float  # cosine similarity, 1.0 = identical


def retrieve(query: str, k: int | None = None) -> list[Retrieved]:
    k = k or settings.top_k
    vector = embed([query])[0]
    with connect() as conn:
        rows = conn.execute(
            """
            SELECT id, source, content, 1 - (embedding <=> %s) AS score
            FROM chunks
            ORDER BY embedding <=> %s
            LIMIT %s
            """,
            (vector, vector, k),
        ).fetchall()
    return [Retrieved(id=r[0], source=r[1], text=r[2], score=float(r[3])) for r in rows]
