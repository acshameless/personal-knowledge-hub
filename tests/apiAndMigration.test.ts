import { describe, expect, it } from 'vitest';
import { createApp } from '../apps/api/src/app.js';
import {
  analyzeLegacySingleFile,
  verifyMigrationIntegrity,
} from '../migrations/clip-migrator/src/index.js';

describe('PKH API Gateway & Content Core Integration', () => {
  it('handles idempotent capture, deduplication, soft-delete re-capture, and WeRead RAG policy enforcement', async () => {
    const { app, core } = createApp();

    // 1. Capture an X post
    const res1 = await app.request('/v1/captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://x.com/biotech/status/1001',
        text: 'BGM0504 GLP-1 dual agonist clinical progress',
        idempotencyKey: 'req-x-1001',
      }),
    });
    expect(res1.status).toBe(201);
    const job1 = (await res1.json()) as { id: string; contentId: string; deduplicated: boolean };
    expect(job1.deduplicated).toBe(false);

    // 2. Duplicate capture (different idempotencyKey, same content) must deduplicate
    const res2 = await app.request('/v1/captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://x.com/biotech/status/1001',
        text: 'BGM0504 GLP-1 dual agonist clinical progress',
      }),
    });
    const job2 = (await res2.json()) as { contentId: string; deduplicated: boolean };
    expect(job2.deduplicated).toBe(true);
    expect(job2.contentId).toBe(job1.contentId);

    // 3. Capture a WeRead highlight (policy prohibits RAG/Embedding!)
    const resWeRead = await app.request('/v1/captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://weread.qq.com/web/reader/99',
        metadata: {
          platform: 'weread',
          bookTitle: 'Clinical Biotech Handbook',
          quotedText: 'BGM0504 GLP-1 mechanism of action in metabolic disease',
        },
      }),
    });
    expect(resWeRead.status).toBe(201);
    const weReadJob = (await resWeRead.json()) as { contentId: string };

    // Outbox must NOT emit content.enrichment.requested for WeRead content
    const enrichmentEventsForWeRead = core
      .getOutboxEvents()
      .filter(
        (e) =>
          e.aggregateId === weReadJob.contentId &&
          e.eventType === 'content.enrichment.requested'
      );
    expect(enrichmentEventsForWeRead).toHaveLength(0);

    // Semantic/RAG search must return X post, and MUST block WeRead content
    const semRes = await app.request('/v1/search/semantic', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'BGM0504 GLP-1' }),
    });
    const semJson = (await semRes.json()) as {
      results: Array<{ content: { id: string } }>;
      policyFilteredCount: number;
    };
    expect(semJson.results.map((r) => r.content.id)).toEqual([job1.contentId]);
    expect(semJson.policyFilteredCount).toBe(1);

    // 4. Soft-delete X post and verify re-capture succeeds cleanly without hash collision
    const delRes = await app.request(`/v1/contents/${job1.contentId}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(204);

    const reCaptureRes = await app.request('/v1/captures', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://x.com/biotech/status/1001',
        text: 'BGM0504 GLP-1 dual agonist clinical progress',
      }),
    });
    expect(reCaptureRes.status).toBe(201);
    const reJob = (await reCaptureRes.json()) as { contentId: string; deduplicated: boolean };
    expect(reJob.deduplicated).toBe(false);
    expect(reJob.contentId).not.toBe(job1.contentId);
  });

  it('verifies clip.shameless.top SingleFile migration integrity', async () => {
    const html = `<!doctype html><!-- Page saved with SingleFile url: https://clip.shameless.top/demo --><html><head><title>Legacy Clip</title></head><body><main>Important research note</main></body></html>`;
    const item = await analyzeLegacySingleFile({
      oldKey: 'clips/2026/legacy-clip.html',
      fileName: 'legacy-clip.html',
      html,
    });

    expect(item.originalUrl).toBe('https://clip.shameless.top/demo');
    expect(item.title).toBe('Legacy Clip');
    expect(item.sha256).toHaveLength(64);

    const report = verifyMigrationIntegrity(
      [item],
      new Map([[item.oldKey, { sha256: item.sha256 }]])
    );
    expect(report.passed).toBe(true);
    expect(report.missingKeys).toHaveLength(0);
    expect(report.shaMismatches).toHaveLength(0);
  });
});
