FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    EMBEDDING_CACHE_DIR=/app/models
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY scripts ./scripts
# Download the embedding model at build time, so a cold start on a small
# instance doesn't fetch it again (fastembed: ONNX, no PyTorch).
RUN python -c "from app.embeddings import embed; embed(['warm up'])"
RUN useradd --system --uid 1001 app && chown -R app /app/models
USER app
EXPOSE 8000
# Render and similar hosts pass the port in $PORT; 8000 locally.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
