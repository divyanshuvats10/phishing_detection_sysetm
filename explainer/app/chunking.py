"""Split documents into overlapping chunks, preferring paragraph boundaries."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Chunk:
    source: str
    index: int
    text: str


def chunk_text(text: str, source: str, size: int, overlap: int) -> list[Chunk]:
    if overlap >= size:
        raise ValueError("overlap must be smaller than size")

    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
    pieces: list[str] = []
    current = ""

    for para in paragraphs:
        # A single paragraph longer than `size` is hard-split.
        while len(para) > size:
            if current:
                pieces.append(current)
                current = ""
            pieces.append(para[:size])
            para = para[size - overlap:]

        candidate = f"{current}\n\n{para}" if current else para
        if len(candidate) <= size:
            current = candidate
        else:
            pieces.append(current)
            # Carry the tail of the previous chunk forward for context.
            tail = current[-overlap:] if overlap else ""
            current = f"{tail}\n\n{para}" if tail else para

    if current:
        pieces.append(current)

    return [Chunk(source=source, index=i, text=p) for i, p in enumerate(pieces)]
