# Personal Knowledge Hub (PKH)

> **Personal Digital Knowledge Infrastructure** — `Capture → Preserve → Understand → Connect → Retrieve → Reuse`

**Capture Once, Own Forever, Retrieve Anywhere.**

## Architecture Overview

PKH is a **Modular Monolith + Plugin Connector SDK + Policy-Aware AI Engine + Read-Only MCP Infrastructure**:

- **Monorepo**: `pnpm` + `Turborepo`
- **Database**: PostgreSQL 16+ (Neon / Supabase) with `pgvector` + `tsvector` FTS + Outbox Pattern ([0001_initial_schema.sql](infrastructure/database/migrations/0001_initial_schema.sql))
- **ORM**: Drizzle ORM (`packages/database`)
- **API Gateway**: Hono on Cloudflare Workers + R2 + Queues + Hyperdrive (`apps/api`, [openapi.yaml](docs/openapi.yaml))
- **Connector Plugin SDK**: Zero `if (platform === ...)` branching (`packages/connector-sdk`, `packages/connectors`)
- **AI Policy Engine**: Strict default-deny enforcement (`packages/policy-engine`), including hard compliance boundaries for Tencent WeRead Official Agent API (§6.4 — prohibits Embedding/RAG/Training)
- **Agent Infrastructure**: Read-only stdio MCP Server (`apps/mcp-server`)
- **Legacy Migration**: Progressive read-only inventory & integrity verifier for `clip.shameless.top` (`migrations/clip-migrator`)

## Monorepo Layout

```text
personal-knowledge-hub/
├── apps/
│   ├── api/                  # Hono + Cloudflare Workers REST API & Queue consumer
│   └── mcp-server/           # Read-only MCP Server (stdio)
├── packages/
│   ├── domain/               # Core 8-entity domain model + SHA-256 + Outbox events
│   ├── policy-engine/        # Default-deny AI & data usage Policy Engine
│   ├── connector-sdk/        # ContentConnector interface, Zod manifest validator, Registry
│   ├── connectors/           # SingleFile, X, WeChat MP, WeRead (policy-restricted), Browser
│   └── database/             # Drizzle ORM PostgreSQL schema
├── infrastructure/
│   └── database/migrations/  # 0001_initial_schema.sql (PostgreSQL + pgvector + FTS + Outbox)
├── migrations/
│   └── clip-migrator/        # clip.shameless.top progressive migration & SHA-256 verifier
├── docs/
│   ├── openapi.yaml          # OpenAPI 3.1.0 contract
│   └── ROADMAP_TASKS.md      # M0–M6 staged engineering task pack & architecture review
└── tests/                    # Policy tests, Connector contract tests, API & Migration tests
```

## Quick Start

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

## Cloudflare Deployment (`apps/api`)

1. Create R2 bucket, Queue, and Hyperdrive config in Cloudflare:
   ```bash
   wrangler r2 bucket create pkh-artifacts
   wrangler queues create pkh-outbox-events
   wrangler hyperdrive create pkh-postgres --connection-string="$DATABASE_URL"
   ```
2. Apply PostgreSQL migration:
   ```bash
   psql "$DATABASE_URL" -f infrastructure/database/migrations/0001_initial_schema.sql
   ```
3. Update `HYPERDRIVE` ID in `apps/api/wrangler.jsonc` and deploy:
   ```bash
   pnpm --filter @pkh/api deploy
   ```

## Read-Only MCP Client Configuration

```json
{
  "mcpServers": {
    "personal-knowledge-hub": {
      "command": "node",
      "args": ["/path/to/personal-knowledge-hub/apps/mcp-server/dist/index.js"],
      "env": {
        "PKH_API_URL": "https://api.shameless.top",
        "PKH_API_TOKEN": "your-bearer-token"
      }
    }
  }
}
```
