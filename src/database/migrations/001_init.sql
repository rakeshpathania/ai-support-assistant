CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Knowledge base -------------------------------------------------------------
CREATE TABLE kb_documents (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source       TEXT NOT NULL UNIQUE,          -- stable key, e.g. a help-center slug or URL
  title        TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE kb_chunks (
  id          BIGSERIAL PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES kb_documents(id) ON DELETE CASCADE,
  ordinal     INT  NOT NULL,
  heading     TEXT NOT NULL DEFAULT '',
  content     TEXT NOT NULL,
  embedding   vector(1024) NOT NULL,
  tsv         tsvector GENERATED ALWAYS AS (
                setweight(to_tsvector('english', heading), 'A') ||
                setweight(to_tsvector('english', content), 'B')
              ) STORED,
  UNIQUE (document_id, ordinal)
);

CREATE INDEX kb_chunks_embedding_hnsw ON kb_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX kb_chunks_tsv_gin ON kb_chunks USING gin (tsv);

-- Conversations --------------------------------------------------------------
-- messages holds the exact Messages API history (including thinking and tool
-- blocks) so later turns replay it unchanged. version gives optimistic locking.
CREATE TABLE conversations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id TEXT NOT NULL,
  messages    JSONB NOT NULL DEFAULT '[]'::jsonb,
  version     INT  NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX conversations_customer_idx ON conversations (customer_id, updated_at DESC);

-- Demo support data the assistant's tools read and write --------------------
CREATE TABLE orders (
  id          TEXT PRIMARY KEY,               -- e.g. ORD-10042
  customer_id TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('processing','shipped','delivered','cancelled','refunded')),
  plan        TEXT NOT NULL,
  carrier     TEXT,
  tracking_ref TEXT,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX orders_customer_idx ON orders (customer_id);

CREATE TABLE support_tickets (
  id              BIGSERIAL PRIMARY KEY,
  customer_id     TEXT NOT NULL,
  conversation_id UUID REFERENCES conversations(id) ON DELETE SET NULL,
  subject         TEXT NOT NULL,
  summary         TEXT NOT NULL,
  priority        TEXT NOT NULL CHECK (priority IN ('low','normal','high')),
  status          TEXT NOT NULL DEFAULT 'open',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX support_tickets_customer_idx ON support_tickets (customer_id);
