# PKH Engineering Review & Staged Execution Task Pack (M0–M6)

## Architecture Review Summary (v1.0 Blueprint Audit)

During engineering review of Product Blueprint v1.0, the following structural improvements were identified and implemented directly in this repository:

1. **Soft-Delete + Content Hash Collision Fix (`0001_initial_schema.sql`)**:
   - *Issue*: `UNIQUE(owner_id, content_hash)` prevents re-capturing an item after soft-delete (`deleted_at IS NOT NULL`).
   - *Fix*: Replaced with partial unique index `WHERE deleted_at IS NULL`.
2. **Complete Persistence Coverage**:
   - Added missing production tables: `outbox_events`, `content_embeddings` (`pgvector` HNSW index), `tags`, `content_tags`, `connector_accounts`, `mcp_audit_logs`, and generated `search_vector` (`tsvector` GIN index).
3. **Default-Deny Policy Engine (`@pkh/policy-engine`)**:
   - Explicit prohibition always overrides allow-lists, and undeclared operations are denied by default.
   - `WEREAD_OFFICIAL_AGENT_POLICY` hard-blocks `embedding`, `rag`, `training`, `summarize`, `cloud_processing`, and `remote_storage` at both Capture Outbox emission and Semantic Search query time.
4. **Cloudflare Workers Production Observability (`apps/api/wrangler.jsonc`)**:
   - Enabled `observability.enabled = true` and `observability.traces.enabled = true`, with current `compatibility_date = 2026-12-17` and structured JSON logs.

---

## Staged Execution Plan

### M0: Foundation (Completed in this repo)
- [x] `pnpm` + `Turborepo` monorepo scaffolding
- [x] PostgreSQL migration SQL (`infrastructure/database/migrations/0001_initial_schema.sql`) + Drizzle ORM (`@pkh/database`)
- [x] OpenAPI 3.1 contract (`docs/openapi.yaml`)
- [x] Cloudflare Workers + Hono API (`apps/api`) + `wrangler.jsonc` (R2, Hyperdrive, Queues, Cron)
- [x] Domain, Policy Engine, Connector SDK, and 5 initial connectors + contract tests

### M1: Persistent Postgres + R2 Repository Wiring
- [ ] Connect `apps/api` to Neon/Supabase PostgreSQL via `env.HYPERDRIVE.connectionString` + Drizzle
- [ ] Implement Outbox dispatcher in Queue consumer (`content.created` -> Parser/AI Workers)
- [ ] Add Bearer token / Better Auth single-user authentication

### M2: `clip.shameless.top` Progressive Migration
- [ ] Run read-only R2 inventory script using `@pkh/clip-migrator` -> output `inventory.json` & `report.md`
- [ ] Parse legacy SingleFile HTML snapshots & import into PKH referencing existing R2 keys (zero duplicate copy)
- [ ] Run `verifyMigrationIntegrity()` to verify 100% object count & SHA-256 match
- [ ] Dual-run & cutover `clip.shameless.top` routes while keeping legacy URLs valid

### M3: Web Library & Chrome Extension Unification
- [ ] Build `apps/web` (Next.js) Library, Search, Detail, and Annotation views
- [ ] Connect `x-likes-search` Chrome Extension to `POST /v1/captures` as the unified browser capture client

### M4: Hybrid Local-first Sync
- [ ] Add IndexedDB offline queue in Extension & Web PWA with cursor-based delta sync

### M5: Policy-Aware AI Workers
- [ ] Wire Queue AI Worker to OpenAI-compatible LLM & embedding models, strictly gated by `assertPolicyAllowed(content.policy, ...)`
- [ ] Persist `enrichments` with `model_name`, `prompt_version`, `policy_id`, and `input_hash`

### M6: Agent Infrastructure (MCP)
- [x] Read-only MCP Server (`apps/mcp-server`) wired to `/v1/*` endpoints
- [ ] Add `mcp_audit_logs` persistence & per-client scoped API keys
