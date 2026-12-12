import pytest

from app.chunking import chunk_text


def test_short_text_is_one_chunk():
    chunks = chunk_text("one paragraph", "a.md", size=100, overlap=10)
    assert len(chunks) == 1
    assert chunks[0].text == "one paragraph"
    assert chunks[0].source == "a.md"


def test_chunks_respect_size_and_keep_order():
    text = "\n\n".join(f"paragraph {i} " + "x" * 40 for i in range(20))
    chunks = chunk_text(text, "a.md", size=200, overlap=30)
    assert len(chunks) > 1
    assert [c.index for c in chunks] == list(range(len(chunks)))
    # Overlap carry-over can push a chunk slightly past size, never by more than overlap + separator.
    assert all(len(c.text) <= 200 + 30 + 2 for c in chunks)
    assert "paragraph 0" in chunks[0].text
    assert "paragraph 19" in chunks[-1].text


def test_long_paragraph_is_hard_split():
    chunks = chunk_text("y" * 1000, "a.md", size=300, overlap=50)
    assert len(chunks) >= 4
    assert all(len(c.text) <= 300 for c in chunks)


def test_overlap_must_be_smaller_than_size():
    with pytest.raises(ValueError):
        chunk_text("text", "a.md", size=10, overlap=10)
