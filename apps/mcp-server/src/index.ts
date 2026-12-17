#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const API_BASE = (process.env.PKH_API_URL || 'http://localhost:8787').replace(
  /\/+$/,
  ''
);
const API_TOKEN = process.env.PKH_API_TOKEN || '';

async function pkhFetch(path: string, init?: RequestInit): Promise<unknown> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(API_TOKEN ? { Authorization: `Bearer ${API_TOKEN}` } : {}),
  };
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    throw new Error(`PKH API ${path} returned ${res.status}`);
  }
  return res.json();
}

const server = new McpServer({
  name: 'personal-knowledge-hub-mcp',
  version: '0.1.0',
});

// Read-only MCP Tools matching Blueprint Part V §18
server.tool(
  'search_content',
  'Full-text search across all platforms in Personal Knowledge Hub (read-only).',
  {
    q: z.string().describe('Search query'),
    platform: z.string().optional().describe('Optional platform filter (x, singlefile, wechat_mp, weread, browser)'),
    tag: z.string().optional().describe('Optional user tag filter'),
    limit: z.number().int().min(1).max(50).optional(),
  },
  async ({ q, platform, tag, limit }) => {
    const params = new URLSearchParams({ q });
    if (platform) params.set('platform', platform);
    if (tag) params.set('tag', tag);
    if (limit) params.set('limit', String(limit));
    const data = await pkhFetch(`/v1/search?${params.toString()}`);
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  'semantic_search',
  'Policy-aware semantic search (automatically excludes policy-restricted items such as WeRead Official API content).',
  {
    query: z.string().describe('Natural language query'),
    limit: z.number().int().min(1).max(50).optional(),
  },
  async ({ query, limit }) => {
    const data = await pkhFetch('/v1/search/semantic', {
      method: 'POST',
      body: JSON.stringify({ query, limit: limit ?? 10 }),
    });
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  'get_content',
  'Get full content item with sources, artifacts, annotations, and tags by content ID.',
  { id: z.string().describe('Content UUID') },
  async ({ id }) => {
    const data = await pkhFetch(`/v1/contents/${encodeURIComponent(id)}`);
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  'list_tags',
  'List all user tags in Personal Knowledge Hub.',
  {},
  async () => {
    const data = await pkhFetch('/v1/tags');
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  'get_relations',
  'Query knowledge graph relations for a content item or globally.',
  { contentId: z.string().optional() },
  async ({ contentId }) => {
    const q = contentId ? `?contentId=${encodeURIComponent(contentId)}` : '';
    const data = await pkhFetch(`/v1/knowledge/relations${q}`);
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  'daily_discover',
  'Retrieve recent items from the library for daily knowledge review.',
  { limit: z.number().int().min(1).max(20).optional() },
  async ({ limit }) => {
    const data = await pkhFetch(`/v1/contents?limit=${limit ?? 5}`);
    return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] };
  }
);

// Read-only MCP Resources
server.resource('recent-library', 'pkh://library/recent', async (uri) => {
  const data = await pkhFetch('/v1/contents?limit=15');
  return {
    contents: [
      {
        uri: uri.href,
        mimeType: 'application/json',
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Fatal error in @pkh/mcp-server:', err);
  process.exit(1);
});
