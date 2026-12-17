import { Hono } from 'hono';
import { z } from 'zod';
import { PKHCoreService } from './store.js';

export interface WorkerBindings {
  PKH_ARTIFACTS?: R2Bucket;
  PKH_EVENTS_QUEUE?: Queue;
  PKH_OWNER_ID?: string;
  PKH_API_TOKEN?: string;
}

const CaptureRequestSchema = z.object({
  connectorId: z.string().optional(),
  captureMethod: z
    .enum(['extension', 'share_target', 'api', 'archive_import', 'sync', 'migration'])
    .optional(),
  idempotencyKey: z.string().optional(),
  url: z.string().optional(),
  title: z.string().optional(),
  text: z.string().optional(),
  html: z.string().optional(),
  fileName: z.string().optional(),
  metadata: z.record(z.unknown()).optional(),
});

const AnnotationRequestSchema = z.object({
  contentId: z.string().min(1),
  annotationType: z.enum(['note', 'highlight', 'quote']).optional(),
  text: z.string().optional(),
  quotedText: z.string().optional(),
  location: z.record(z.unknown()).optional(),
});

const TagRequestSchema = z.object({
  name: z.string().min(1),
  color: z.string().optional(),
  contentId: z.string().optional(),
});

export function createApp(core = new PKHCoreService()) {
  const app = new Hono<{ Bindings: WorkerBindings }>();

  app.get('/health', (c) =>
    c.json({
      status: 'ok',
      service: 'pkh-api',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
    })
  );

  // Optional bearer token auth when PKH_API_TOKEN is configured in env
  app.use('/v1/*', async (c, next) => {
    const expected = c.env?.PKH_API_TOKEN;
    if (expected) {
      const auth = c.req.header('Authorization');
      if (auth !== `Bearer ${expected}`) {
        return c.json({ error: 'Unauthorized' }, 401);
      }
    }
    await next();
  });

  app.post('/v1/captures', async (c) => {
    const body = await c.req.json();
    const parsed = CaptureRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid capture payload', issues: parsed.error.issues }, 400);
    }

    const ownerId =
      c.env?.PKH_OWNER_ID ?? '00000000-0000-4000-8000-000000000001';

    try {
      const job = await core.capture({
        ownerId,
        connectorId: parsed.data.connectorId,
        captureMethod: parsed.data.captureMethod,
        idempotencyKey: parsed.data.idempotencyKey,
        input: {
          url: parsed.data.url,
          title: parsed.data.title,
          text: parsed.data.text,
          html: parsed.data.html,
          fileName: parsed.data.fileName,
          metadata: parsed.data.metadata,
        },
        r2Bucket: c.env?.PKH_ARTIFACTS,
      });
      return c.json(job, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 422);
    }
  });

  app.get('/v1/captures/:id', (c) => {
    const job = core.getCapture(c.req.param('id'));
    if (!job) return c.json({ error: 'Capture job not found' }, 404);
    return c.json(job);
  });

  app.get('/v1/contents', (c) => {
    const items = core.listContents({
      platform: c.req.query('platform'),
      contentType: c.req.query('contentType'),
      tag: c.req.query('tag'),
      limit: c.req.query('limit') ? Number(c.req.query('limit')) : undefined,
    });
    return c.json({ total: items.length, items });
  });

  app.get('/v1/contents/:id', (c) => {
    const item = core.getContent(c.req.param('id'));
    if (!item) return c.json({ error: 'Content not found' }, 404);
    return c.json(item);
  });

  app.delete('/v1/contents/:id', (c) => {
    const ok = core.softDeleteContent(c.req.param('id'));
    if (!ok) return c.json({ error: 'Content not found' }, 404);
    return c.body(null, 204);
  });

  app.get('/v1/search', (c) => {
    const q = c.req.query('q') ?? '';
    const items = core.searchFullText(q, {
      platform: c.req.query('platform'),
      tag: c.req.query('tag'),
      limit: c.req.query('limit') ? Number(c.req.query('limit')) : undefined,
    });
    return c.json({ query: q, total: items.length, results: items });
  });

  app.post('/v1/search/semantic', async (c) => {
    const body = (await c.req.json()) as { query?: string; limit?: number };
    const q = body.query ?? '';
    const res = core.searchSemantic(q, body.limit ?? 20);
    return c.json({ query: q, ...res });
  });

  app.post('/v1/annotations', async (c) => {
    const body = await c.req.json();
    const parsed = AnnotationRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid annotation', issues: parsed.error.issues }, 400);
    }
    try {
      const ann = core.createAnnotation(parsed.data);
      return c.json(ann, 201);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 404);
    }
  });

  app.get('/v1/annotations', (c) => {
    return c.json({ items: core.listAnnotations(c.req.query('contentId')) });
  });

  app.get('/v1/tags', (c) => {
    return c.json({ items: core.listTags() });
  });

  app.post('/v1/tags', async (c) => {
    const body = await c.req.json();
    const parsed = TagRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid tag', issues: parsed.error.issues }, 400);
    }
    const ownerId =
      c.env?.PKH_OWNER_ID ?? '00000000-0000-4000-8000-000000000001';
    const tag = core.createTag(ownerId, parsed.data.name, parsed.data.color);
    if (parsed.data.contentId) {
      core.attachTag(parsed.data.contentId, tag.id);
    }
    return c.json(tag, 201);
  });

  app.get('/v1/connectors', (c) => {
    return c.json({ connectors: core.registry.listManifests() });
  });

  app.post('/v1/export', (c) => {
    return c.json(core.exportAll());
  });

  app.get('/v1/knowledge/relations', (c) => {
    return c.json({ items: core.listRelations(c.req.query('contentId')) });
  });

  return { app, core };
}
