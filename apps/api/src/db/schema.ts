export const SCHEMA_SQL = `
create extension if not exists vector;

create table if not exists chunks (
  id serial primary key,
  doc_id text not null,
  doc_title text not null,
  heading text not null default '',
  content text not null,
  tsv tsvector generated always as (to_tsvector('english', heading || ' ' || content)) stored,
  embedding vector(384)
);
create index if not exists chunks_tsv_idx on chunks using gin (tsv);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  model text not null,
  history jsonb not null default '[]',
  turns int not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  handoff boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists agent_steps (
  id bigserial primary key,
  conversation_id uuid not null references conversations (id) on delete cascade,
  turn int not null,
  step int not null,
  kind text not null,
  name text,
  input jsonb,
  output jsonb,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  latency_ms int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists agent_steps_created_idx on agent_steps (created_at);

create table if not exists meta (
  key text primary key,
  value text not null
);

create table if not exists tickets (
  id bigserial primary key,
  conversation_id uuid references conversations (id) on delete cascade,
  summary text not null,
  priority text not null,
  created_at timestamptz not null default now()
);
`;
