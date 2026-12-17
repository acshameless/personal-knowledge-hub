import { z } from 'zod';
import {
  ContentTypeSchema,
  DataPolicySchema,
  type ContentType,
  type DataPolicy,
} from '@pkh/domain';

export const ConnectorCapabilitySchema = z.enum([
  'capture_url',
  'capture_text',
  'capture_file',
  'sync_likes',
  'sync_bookmarks',
  'sync_annotations',
  'sync_library',
  'incremental_sync',
  'export',
]);
export type ConnectorCapability = z.infer<typeof ConnectorCapabilitySchema>;

export const ConnectorManifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  platform: z.string().min(1),
  capabilities: z.array(ConnectorCapabilitySchema).min(1),
  auth: z.object({
    type: z.enum(['none', 'oauth2_pkce', 'api_key', 'user_export']),
    scopes: z.array(z.string()).optional(),
  }),
  dataPolicy: DataPolicySchema,
});
export type ConnectorManifest = z.infer<typeof ConnectorManifestSchema>;

export interface CaptureInput {
  url?: string;
  title?: string;
  text?: string;
  html?: string;
  fileName?: string;
  mimeType?: string;
  metadata?: Record<string, unknown>;
}

export interface RawContent {
  platform: string;
  externalId?: string;
  originalUrl?: string;
  rawPayload: unknown;
  capturedAt: string;
}

export interface NormalizedInteraction {
  type: 'like' | 'bookmark' | 'favorite' | 'read' | 'highlight';
  status: 'active' | 'inactive' | 'unknown';
  occurredAt: string | null;
  sourceEventId?: string;
}

export interface NormalizedContent {
  contentType: ContentType;
  title?: string;
  text?: string;
  language?: string;
  publishedAt?: string | null;
  source: {
    platform: string;
    externalId?: string;
    originalUrl?: string;
    authorId?: string;
    authorName?: string;
    authorUsername?: string;
  };
  interaction?: NormalizedInteraction;
  artifact?: {
    artifactType: string;
    mimeType: string;
    content: string;
  };
  metadata: Record<string, unknown>;
}

export interface SyncContext {
  cursor?: string;
  since?: string;
  signal?: AbortSignal;
}

export interface SyncResult {
  items: RawContent[];
  nextCursor?: string;
  hasMore: boolean;
}

export interface ContentConnector {
  manifest: ConnectorManifest;
  initialize(): Promise<void>;
  healthCheck(): Promise<boolean>;
  canHandle(input: CaptureInput): Promise<boolean>;
  capture(input: CaptureInput): Promise<RawContent>;
  normalize(raw: RawContent): Promise<NormalizedContent>;
  sync?(context: SyncContext): AsyncIterable<SyncResult>;
  dispose(): Promise<void>;
}

export function validateConnectorManifest(manifest: unknown): ConnectorManifest {
  return ConnectorManifestSchema.parse(manifest);
}

export function validateNormalizedContent(content: NormalizedContent): void {
  ContentTypeSchema.parse(content.contentType);
  if (!content.source.platform) {
    throw new Error('NormalizedContent must include source.platform');
  }
}

export class ConnectorRegistry {
  private readonly connectors = new Map<string, ContentConnector>();
  private readonly disabled = new Set<string>();

  register(connector: ContentConnector): void {
    validateConnectorManifest(connector.manifest);
    if (this.connectors.has(connector.manifest.id)) {
      throw new Error(`Connector "${connector.manifest.id}" is already registered.`);
    }
    this.connectors.set(connector.manifest.id, connector);
  }

  get(id: string): ContentConnector | undefined {
    if (this.disabled.has(id)) return undefined;
    return this.connectors.get(id);
  }

  setEnabled(id: string, enabled: boolean): void {
    if (enabled) this.disabled.delete(id);
    else this.disabled.add(id);
  }

  listManifests(): Array<ConnectorManifest & { enabled: boolean }> {
    return Array.from(this.connectors.values()).map((c) => ({
      ...c.manifest,
      enabled: !this.disabled.has(c.manifest.id),
    }));
  }

  async resolveForInput(
    input: CaptureInput,
    preferredConnectorId?: string
  ): Promise<ContentConnector | null> {
    if (preferredConnectorId) {
      const explicit = this.get(preferredConnectorId);
      if (!explicit) {
        throw new Error(`Connector "${preferredConnectorId}" not found or disabled.`);
      }
      return explicit;
    }

    for (const connector of this.connectors.values()) {
      if (this.disabled.has(connector.manifest.id)) continue;
      if (await connector.canHandle(input)) {
        return connector;
      }
    }
    return null;
  }

  getPolicyForConnector(connectorId: string): DataPolicy | undefined {
    return this.connectors.get(connectorId)?.manifest.dataPolicy;
  }
}
