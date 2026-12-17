import type {
  CaptureInput,
  ConnectorManifest,
  ContentConnector,
  NormalizedContent,
  RawContent,
} from '@pkh/connector-sdk';
import { WEREAD_OFFICIAL_AGENT_POLICY } from '@pkh/policy-engine';

/**
 * WeRead Official Agent API Connector.
 * Enforces Tencent WeRead User Agreement §6.4 via WEREAD_OFFICIAL_AGENT_POLICY:
 * - Strictly prohibits embedding, RAG, model training, and cloud AI processing.
 * - Preserves attribution (book_title, chapter, author) and requires user consent.
 */
export class WeReadConnector implements ContentConnector {
  readonly manifest: ConnectorManifest = {
    id: 'weread',
    name: 'WeRead Official Agent API (Policy-Restricted)',
    version: '1.0.0',
    platform: 'weread',
    capabilities: ['sync_annotations', 'sync_library'],
    auth: {
      type: 'api_key',
      scopes: ['reading.shelf.read', 'reading.notes.read'],
    },
    dataPolicy: WEREAD_OFFICIAL_AGENT_POLICY,
  };

  async initialize(): Promise<void> {}
  async healthCheck(): Promise<boolean> {
    return true;
  }

  async canHandle(input: CaptureInput): Promise<boolean> {
    return (
      input.metadata?.platform === 'weread' ||
      Boolean(input.url && /weread\.qq\.com/i.test(input.url))
    );
  }

  async capture(input: CaptureInput): Promise<RawContent> {
    return {
      platform: 'weread',
      externalId: input.metadata?.bookmarkId as string | undefined,
      originalUrl: input.url,
      rawPayload: {
        quotedText: input.metadata?.quotedText ?? input.text ?? '',
        userNote: input.metadata?.userNote ?? '',
        bookTitle: input.metadata?.bookTitle ?? input.title ?? 'Unknown Book',
        chapter: input.metadata?.chapter,
      },
      capturedAt: new Date().toISOString(),
    };
  }

  async normalize(raw: RawContent): Promise<NormalizedContent> {
    const payload = raw.rawPayload as {
      quotedText?: string;
      userNote?: string;
      bookTitle?: string;
      chapter?: string;
    };

    return {
      contentType: 'annotation',
      title: payload.bookTitle ?? 'WeRead Highlight',
      text: [payload.quotedText, payload.userNote].filter(Boolean).join('\n\n'),
      source: {
        platform: 'weread',
        externalId: raw.externalId,
        originalUrl: raw.originalUrl,
      },
      metadata: {
        book_title: payload.bookTitle,
        chapter: payload.chapter,
        quoted_text: payload.quotedText,
        user_note: payload.userNote,
        policyNotice:
          'Restricted under WeRead User Agreement §6.4: No Embedding, RAG, or Model Training.',
      },
    };
  }

  async dispose(): Promise<void> {}
}
