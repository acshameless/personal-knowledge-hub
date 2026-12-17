import type {
  CaptureInput,
  ConnectorManifest,
  ContentConnector,
  NormalizedContent,
  RawContent,
} from '@pkh/connector-sdk';
import { STANDARD_PERSONAL_POLICY } from '@pkh/policy-engine';

export class BrowserConnector implements ContentConnector {
  readonly manifest: ConnectorManifest = {
    id: 'browser',
    name: 'Universal Web & Text Capture',
    version: '1.0.0',
    platform: 'browser',
    capabilities: ['capture_url', 'capture_text'],
    auth: { type: 'none' },
    dataPolicy: STANDARD_PERSONAL_POLICY,
  };

  async initialize(): Promise<void> {}
  async healthCheck(): Promise<boolean> {
    return true;
  }

  async canHandle(input: CaptureInput): Promise<boolean> {
    return Boolean(input.url || input.text);
  }

  async capture(input: CaptureInput): Promise<RawContent> {
    return {
      platform: 'browser',
      originalUrl: input.url,
      rawPayload: {
        title: input.title,
        text: input.text,
        metadata: input.metadata ?? {},
      },
      capturedAt: new Date().toISOString(),
    };
  }

  async normalize(raw: RawContent): Promise<NormalizedContent> {
    const payload = raw.rawPayload as {
      title?: string;
      text?: string;
      metadata?: Record<string, unknown>;
    };

    return {
      contentType: 'webpage',
      title: payload.title || raw.originalUrl || 'Untitled Note',
      text: payload.text ?? '',
      source: {
        platform: 'browser',
        originalUrl: raw.originalUrl,
      },
      metadata: payload.metadata ?? {},
    };
  }

  async dispose(): Promise<void> {}
}
