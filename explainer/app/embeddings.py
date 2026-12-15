from functools import lru_cache

import numpy as np

from app.config import settings


@lru_cache(maxsize=1)
def _model():
    # fastembed runs the same MiniLM model through ONNX Runtime instead of PyTorch,
    # so the service fits in a small instance (Render's free tier has 512 MB).
    # Imported lazily so tests that don't embed never load it.
    from fastembed import TextEmbedding

    return TextEmbedding(settings.embedding_model, cache_dir=settings.embedding_cache_dir)


def embed(texts: list[str]) -> np.ndarray:
    vectors = np.array(list(_model().embed(texts)), dtype=np.float32)
    # Unit length, so pgvector's cosine distance and the stored vectors agree.
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    return vectors / np.clip(norms, 1e-12, None)
