import type {
  CaptureInput,
  ConnectorManifest,
  ContentConnector,
  NormalizedContent,
  RawContent,
} from '@pkh/connector-sdk';
import { STANDARD_PERSONAL_POLICY } from '@pkh/policy-engine';

const X_STATUS_REGEX =
  /^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i;

export class XConnector implements ContentConnector {
  readonly manifest: ConnectorManifest = {
    id: 'x',
    name: 'X (Twitter) Likes & Posts',
    version: '1.0.0',
    platform: 'x',
    capabilities: [
      'capture_url',
      'sync_likes',
      'incremental_sync',
      'export',
    ],
    auth: {
      type: 'oauth2_pkce',
      scopes: ['tweet.read', 'users.read', 'like.read', 'offline.access'],
    },
    dataPolicy: STANDARD_PERSONAL_POLICY,
  };

  async initialize(): Promise<void> {}
  async healthCheck(): Promise<boolean> {
    return true;
  }

  async canHandle(input: CaptureInput): Promise<boolean> {
    if (input.url && X_STATUS_REGEX.test(input.url)) return true;
    return input.metadata?.platform === 'x';
  }

  async capture(input: CaptureInput): Promise<RawContent> {
    const match = input.url?.match(X_STATUS_REGEX);
    const username = match?.[1] ?? (input.metadata?.username as string | undefined);
    const tweetId = match?.[2] ?? (input.metadata?.tweetId as string | undefined);

    return {
      platform: 'x',
      externalId: tweetId,
      originalUrl: input.url,
      rawPayload: {
        tweetId,
        username,
        text: input.text ?? input.title ?? '',
        metadata: input.metadata ?? {},
      },
      capturedAt: new Date().toISOString(),
    };
  }

  async normalize(raw: RawContent): Promise<NormalizedContent> {
    const payload = raw.rawPayload as {
      tweetId?: string;
      username?: string;
      text?: string;
      metadata?: Record<string, unknown>;
    };

    const tweetId = raw.externalId ?? payload.tweetId;
    const username = payload.username ?? 'unknown';

    return {
      contentType: 'social_post',
      title: `Post by @${username}`,
      text: payload.text || `[X Post ${tweetId ?? ''}]`,
      publishedAt: (payload.metadata?.publishedAt as string | undefined) ?? null,
      source: {
        platform: 'x',
        externalId: tweetId,
        originalUrl:
          raw.originalUrl ??
          (tweetId ? `https://x.com/${username}/status/${tweetId}` : undefined),
        authorUsername: username,
        authorName: (payload.metadata?.authorName as string | undefined) ?? username,
      },
      interaction: {
        type: 'like',
        status: 'active',
        occurredAt: (payload.metadata?.likedAt as string | null | undefined) ?? null,
      },
      metadata: payload.metadata ?? {},
    };
  }

  async dispose(): Promise<void> {}
}
