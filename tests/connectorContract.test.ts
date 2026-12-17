import { describe, expect, it } from 'vitest';
import {
  validateConnectorManifest,
  validateNormalizedContent,
  type CaptureInput,
  type ContentConnector,
} from '@pkh/connector-sdk';
import {
  BrowserConnector,
  SingleFileConnector,
  WeChatMpConnector,
  WeReadConnector,
  XConnector,
  createDefaultConnectorRegistry,
} from '@pkh/connectors';

/**
 * Shared Connector Contract Test Harness (Blueprint Part IX §30).
 * Every platform connector must pass these invariants.
 */
function runConnectorContractSuite(
  connector: ContentConnector,
  sampleInput: CaptureInput
) {
  describe(`Connector Contract: ${connector.manifest.id}`, () => {
    it('declares a valid manifest with explicit dataPolicy', () => {
      const parsed = validateConnectorManifest(connector.manifest);
      expect(parsed.id).toBeTruthy();
      expect(parsed.dataPolicy.prohibitedOperations).toContain('training');
    });

    it('passes lifecycle initialize -> healthCheck -> canHandle -> capture -> normalize -> dispose', async () => {
      await connector.initialize();
      expect(await connector.healthCheck()).toBe(true);
      expect(await connector.canHandle(sampleInput)).toBe(true);

      const raw = await connector.capture(sampleInput);
      expect(raw.platform).toBe(connector.manifest.platform);
      expect(raw.capturedAt).toBeTruthy();

      const normalized = await connector.normalize(raw);
      validateNormalizedContent(normalized);
      expect(normalized.source.platform).toBe(connector.manifest.platform);

      await connector.dispose();
    });
  });
}

runConnectorContractSuite(new SingleFileConnector(), {
  fileName: 'clip.html',
  html: `<!doctype html><!-- Page saved with SingleFile url: https://example.com/post saved date: 2026-12-01 --><html><head><title>Saved Post</title></head><body><p>Hello PKH</p></body></html>`,
});

runConnectorContractSuite(new XConnector(), {
  url: 'https://x.com/biotech/status/202611200001',
  text: 'BGM0504 GLP-1 Phase 2 clinical update',
});

runConnectorContractSuite(new WeChatMpConnector(), {
  url: 'https://mp.weixin.qq.com/s/demo-article-id',
  title: '深度研究：AI Agent 架构演进',
  text: '正文内容...',
  metadata: { publisher: 'Tech Weekly' },
});

runConnectorContractSuite(new WeReadConnector(), {
  url: 'https://weread.qq.com/web/reader/123',
  metadata: {
    platform: 'weread',
    bookTitle: 'Designing Data-Intensive Applications',
    chapter: 'Chapter 11',
    quotedText: 'Derived data systems are built from a single source of truth.',
    userNote: 'Matches PKH Content Core philosophy',
  },
});

runConnectorContractSuite(new BrowserConnector(), {
  url: 'https://developers.cloudflare.com/workers/',
  title: 'Cloudflare Workers Docs',
  text: 'Build serverless applications on Cloudflare global network.',
});

describe('ConnectorRegistry auto-detection', () => {
  it('routes inputs to the most specific connector without platform if-else chains', async () => {
    const registry = createDefaultConnectorRegistry();

    const xConn = await registry.resolveForInput({
      url: 'https://x.com/alice/status/123456',
    });
    expect(xConn?.manifest.id).toBe('x');

    const wxConn = await registry.resolveForInput({
      url: 'https://mp.weixin.qq.com/s/abc',
    });
    expect(wxConn?.manifest.id).toBe('wechat-mp');

    const wrConn = await registry.resolveForInput({
      url: 'https://weread.qq.com/web/bookDetail/1',
    });
    expect(wrConn?.manifest.id).toBe('weread');

    const webConn = await registry.resolveForInput({
      url: 'https://example.org/article',
    });
    expect(webConn?.manifest.id).toBe('browser');
  });
});
