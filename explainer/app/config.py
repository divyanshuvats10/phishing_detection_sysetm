from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql://explainer:explainer@localhost:5433/explainer"
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"  # 384 dims, ONNX via fastembed
    embedding_dim: int = 384
    embedding_cache_dir: str | None = None  # where fastembed keeps the model; None = its default
    chunk_size: int = 1200  # characters (~300 tokens)
    chunk_overlap: int = 200
    top_k: int = 5
    claude_model: str = "claude-opus-5-5"
    claude_effort: str = "medium"


settings = Settings()
