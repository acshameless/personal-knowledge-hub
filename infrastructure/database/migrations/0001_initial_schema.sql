-- Personal Knowledge Hub (PKH) — Initial PostgreSQL Schema
-- Target: PostgreSQL 16+ (Neon / Supabase) with pgvector & pg_trgm
-- Architecture: Content + Source + Capture + Interaction + Artifact + Annotation + Enrichment + Relation + Outbox + Policy

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Core Content Entity (platform-agnostic)
CREATE TABLE contents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL,

  content_type TEXT NOT NULL, -- article | social_post | annotation | document | media_asset | webpage
  title TEXT,
  normalized_text TEXT,
  language TEXT,
  published_at TIMESTAMPTZ,

  content_hash TEXT NOT NULL,
  canonical_url TEXT,
  policy_id TEXT NOT NULL DEFAULT 'default_standard',
  ai_policy JSONB NOT NULL DEFAULT '{
    "local_processing_allowed": true,
    "cloud_processing_allowed": true,
    "summarization_allowed": true,
    "embedding_allowed": true,
    "rag_allowed": true,
    "training_allowed": false
  }'::jsonb,

  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Built-in PostgreSQL Full-Text Search vector
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(normalized_text, '')), 'B')
  ) STORED,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

-- Partial unique index so soft-deleted items do not block re-capture
CREATE UNIQUE INDEX idx_contents_owner_hash_active
  ON contents (owner_id, content_hash)
  WHERE deleted_at IS NULL;

CREATE INDEX idx_contents_owner_created ON contents (owner_id, created_at DESC);
CREATE INDEX idx_contents_type ON contents (owner_id, content_type);
CREATE INDEX idx_contents_search_vector ON contents USING GIN (search_vector);
CREATE INDEX idx_contents_title_trgm ON contents USING GIN (title gin_trgm_ops);

-- 2. Sources (a single Content may be discovered across multiple platforms)
CREATE TABLE sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id UUID NOT NULL REFERENCES contents(id) ON DELETE CASCADE,

  platform TEXT NOT NULL, -- browser | singlefile | x | wechat_mp | weibo | weread | pdf
  external_id TEXT,
  original_url TEXT,

  author_id TEXT,
  author_name TEXT,
  author_username TEXT,

  original_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (platform, external_id, content_id)
);

CREATE INDEX idx_sources_content ON sources (content_id);
CREATE INDEX idx_sources_platform_ext ON sources (platform, external_id);

-- 3. Captures (idempotent capture jobs & audit trail)
CREATE TABLE captures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL,
  source_id UUID REFERENCES sources(id) ON DELETE SET NULL,
  content_id UUID REFERENCES contents(id) ON DELETE SET NULL,

  idempotency_key TEXT,
  connector_id TEXT NOT NULL,
  capture_method TEXT NOT NULL, -- extension | share_target | api | archive_import | sync | migration
  status TEXT NOT NULL DEFAULT 'received', -- received | detecting | extracting | normalizing | deduplicating | persisting | completed | partial | failed

  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  error_code TEXT,
  error_message TEXT
);

CREATE UNIQUE INDEX idx_captures_owner_idempotency
  ON captures (owner_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_captures_owner_status ON captures (owner_id, status, captured_at DESC);

-- 4. Interactions (user engagement events separated from Content)
CREATE TABLE interactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id UUID NOT NULL REFERENCES contents(id) ON DELETE CASCADE,

  platform TEXT NOT NULL,
  interaction_type TEXT NOT NULL, -- like | bookmark | favorite | read | highlight
  occurred_at TIMESTAMPTZ,        -- nullable when platform does not provide actual timestamp
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'active', -- active | inactive | unknown

  source_event_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX idx_interactions_content ON interactions (content_id, interaction_type, status);

-- 5. Artifacts (original files, SingleFile snapshots, PDFs, media stored in R2)
CREATE TABLE artifacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id UUID NOT NULL REFERENCES contents(id) ON DELETE CASCADE,

  artifact_type TEXT NOT NULL, -- singlefile_html | raw_json | pdf | image | audio | markdown
  storage_provider TEXT NOT NULL DEFAULT 'cloudflare_r2',
  storage_key TEXT NOT NULL,

  mime_type TEXT,
  file_size BIGINT,
  sha256 TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_artifacts_content ON artifacts (content_id);
CREATE INDEX idx_artifacts_sha256 ON artifacts (sha256);

-- 6. Annotations (personal notes, highlights, book clippings)
CREATE TABLE annotations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id UUID NOT NULL REFERENCES contents(id) ON DELETE CASCADE,

  annotation_type TEXT NOT NULL DEFAULT 'note', -- note | highlight | quote
  text TEXT,
  quoted_text TEXT,
  location JSONB NOT NULL DEFAULT '{}'::jsonb,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_annotations_content ON annotations (content_id);

-- 7. Enrichments (AI-derived outputs; NEVER overwrite original content)
CREATE TABLE enrichments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id UUID NOT NULL REFERENCES contents(id) ON DELETE CASCADE,

  enrichment_type TEXT NOT NULL, -- summary | topics | entities | key_points | classification
  result JSONB NOT NULL,

  model_name TEXT,
  model_version TEXT,
  prompt_version TEXT,
  policy_id TEXT NOT NULL,
  input_hash TEXT NOT NULL,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_enrichments_content_type ON enrichments (content_id, enrichment_type);

-- 8. Content Embeddings (pgvector; strictly gated by Policy Engine)
CREATE TABLE content_embeddings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id UUID NOT NULL REFERENCES contents(id) ON DELETE CASCADE,

  model_name TEXT NOT NULL,
  policy_id TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  embedding VECTOR(1536) NOT NULL,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (content_id, model_name)
);

CREATE INDEX idx_content_embeddings_hnsw
  ON content_embeddings USING hnsw (embedding vector_cosine_ops);

-- 9. Content Relations (knowledge graph edges)
CREATE TABLE content_relations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_content_id UUID NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  to_content_id UUID NOT NULL REFERENCES contents(id) ON DELETE CASCADE,

  relation_type TEXT NOT NULL, -- cites | supports | contradicts | related_topic | derived_from
  confidence REAL,
  provenance JSONB NOT NULL DEFAULT '{}'::jsonb,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (from_content_id, to_content_id, relation_type)
);

-- 10. User Tags (strictly separate from AI topics)
CREATE TABLE tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#3b82f6',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, name)
);

CREATE TABLE content_tags (
  content_id UUID NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  tag_id UUID NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (content_id, tag_id)
);

-- 11. Connector Accounts (OAuth / API sync state; tokens encrypted at rest)
CREATE TABLE connector_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL,
  connector_id TEXT NOT NULL,
  account_label TEXT,
  scopes TEXT[] NOT NULL DEFAULT '{}',
  encrypted_credentials BYTEA,
  sync_cursor TEXT,
  last_synced_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'disconnected', -- connected | disconnected | error
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, connector_id, account_label)
);

-- 12. Outbox Events (reliable async delivery to Cloudflare Queues)
CREATE TABLE outbox_events (
  event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregate_id UUID NOT NULL,
  event_type TEXT NOT NULL, -- content.created | content.updated | content.enrichment.requested | ...
  schema_version INTEGER NOT NULL DEFAULT 1,
  payload JSONB NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ
);

CREATE INDEX idx_outbox_unpublished ON outbox_events (occurred_at) WHERE published_at IS NULL;

-- 13. MCP Audit Logs
CREATE TABLE mcp_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  arguments JSONB NOT NULL DEFAULT '{}'::jsonb,
  result_count INTEGER,
  policy_blocked BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
