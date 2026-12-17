import type {
  CaptureInput,
  ConnectorManifest,
  ContentConnector,
  NormalizedContent,
  RawContent,
} from '@pkh/connector-sdk';
import { STANDARD_PERSONAL_POLICY } from '@pkh/policy-engine';

export function parseSingleFileHtml(html: string) {
  const urlMatch = html.match(/url:\s*(https?:\/\/[^\s\r\n]+)/i);
  const savedDateMatch = html.match(/saved date:\s*([^\r\n]+)/i);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);

  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    originalUrl: urlMatch?.[1]?.trim(),
    savedDate: savedDateMatch?.[1]?.trim(),
    title: titleMatch?.[1]?.replace(/\s+/g, ' ').trim() || 'Untitled Snapshot',
    text: stripped,
  };
}

export class SingleFileConnector implements ContentConnector {
  readonly manifest: ConnectorManifest = {
    id: 'singlefile',
    name: 'SingleFile HTML Snapshot',
    version: '1.0.0',
    platform: 'singlefile',
    capabilities: ['capture_file', 'capture_text'],
    auth: { type: 'none' },
    dataPolicy: STANDARD_PERSONAL_POLICY,
  };

  async initialize(): Promise<void> {}
  async healthCheck(): Promise<boolean> {
    return true;
  }

  async canHandle(input: CaptureInput): Promise<boolean> {
    if (input.html && /SingleFile|<!doctype html/i.test(input.html)) {
      return true;
    }
    return Boolean(input.fileName?.toLowerCase().endsWith('.html'));
  }

  async capture(input: CaptureInput): Promise<RawContent> {
    const html = input.html ?? input.text ?? '';
    const parsed = parseSingleFileHtml(html);
    return {
      platform: 'singlefile',
      originalUrl: input.url ?? parsed.originalUrl,
      rawPayload: { html, fileName: input.fileName, metadata: input.metadata },
      capturedAt: new Date().toISOString(),
    };
  }

  async normalize(raw: RawContent): Promise<NormalizedContent> {
    const payload = raw.rawPayload as { html?: string; fileName?: string };
    const html = payload.html ?? '';
    const parsed = parseSingleFileHtml(html);

    return {
      contentType: 'webpage',
      title: parsed.title,
      text: parsed.text,
      source: {
        platform: 'singlefile',
        originalUrl: raw.originalUrl ?? parsed.originalUrl,
      },
      artifact: {
        artifactType: 'singlefile_html',
        mimeType: 'text/html',
        content: html,
      },
      metadata: {
        fileName: payload.fileName,
        savedDate: parsed.savedDate,
      },
    };
  }

  async dispose(): Promise<void> {}
}
