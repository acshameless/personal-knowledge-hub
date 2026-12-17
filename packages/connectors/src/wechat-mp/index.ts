import type {
  CaptureInput,
  ConnectorManifest,
  ContentConnector,
  NormalizedContent,
  RawContent,
} from '@pkh/connector-sdk';
import { STANDARD_PERSONAL_POLICY } from '@pkh/policy-engine';

const WECHAT_MP_REGEX = /^https?:\/\/mp\.weixin\.qq\.com\//i;

export class WeChatMpConnector implements ContentConnector {
  readonly manifest: ConnectorManifest = {
    id: 'wechat-mp',
    name: 'WeChat Official Account Articles',
    version: '1.0.0',
    platform: 'wechat_mp',
    capabilities: ['capture_url', 'capture_text'],
    auth: { type: 'none' },
    dataPolicy: STANDARD_PERSONAL_POLICY,
  };

  async initialize(): Promise<void> {}
  async healthCheck(): Promise<boolean> {
    return true;
  }

  async canHandle(input: CaptureInput): Promise<boolean> {
    return Boolean(input.url && WECHAT_MP_REGEX.test(input.url));
  }

  async capture(input: CaptureInput): Promise<RawContent> {
    return {
      platform: 'wechat_mp',
      originalUrl: input.url,
      rawPayload: {
        title: input.title,
        text: input.text,
        html: input.html,
        publisher: input.metadata?.publisher,
      },
      capturedAt: new Date().toISOString(),
    };
  }

  async normalize(raw: RawContent): Promise<NormalizedContent> {
    const payload = raw.rawPayload as {
      title?: string;
      text?: string;
      html?: string;
      publisher?: string;
    };

    return {
      contentType: 'article',
      title: payload.title ?? 'WeChat Article',
      text: payload.text ?? '',
      source: {
        platform: 'wechat_mp',
        originalUrl: raw.originalUrl,
        authorName: payload.publisher,
      },
      artifact: payload.html
        ? {
            artifactType: 'raw_html',
            mimeType: 'text/html',
            content: payload.html,
          }
        : undefined,
      metadata: {
        publisher: payload.publisher ?? 'unknown',
      },
    };
  }

  async dispose(): Promise<void> {}
}
