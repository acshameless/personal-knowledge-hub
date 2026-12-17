import { z } from 'zod';

export const ContentTypeSchema = z.enum([
  'article',
  'social_post',
  'annotation',
  'document',
  'media_asset',
  'webpage',
]);
export type ContentType = z.infer<typeof ContentTypeSchema>;

export const CaptureStatusSchema = z.enum([
  'received',
  'detecting',
  'extracting',
  'normalizing',
  'deduplicating',
  'persisting',
  'completed',
  'partial',
  'failed',
]);
export type CaptureStatus = z.infer<typeof CaptureStatusSchema>;

export const PolicyOperationSchema = z.enum([
  'store_original',
  'remote_storage',
  'local_processing',
  'cloud_processing',
  'summarize',
  'embedding',
  'rag',
  'training',
  'export',
  'mcp_read',
]);
export type PolicyOperation = z.infer<typeof PolicyOperationSchema>;

export const DataPolicySchema = z.object({
  policyId: z.string(),
  allowedOperations: z.array(PolicyOperationSchema),
  prohibitedOperations: z.array(PolicyOperationSchema),
  retentionPolicy: z.string().optional(),
  attributionRequired: z.boolean().default(true),
  requiresUserConsent: z.boolean().default(false),
});
export type DataPolicy = z.infer<typeof DataPolicySchema>;

export interface ContentEntity {
  id: string;
  ownerId: string;
  contentType: ContentType;
  title?: string;
  normalizedText?: string;
  language?: string;
  publishedAt?: string | null;
  contentHash: string;
  canonicalUrl?: string;
  policyId: string;
  policy: DataPolicy;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface SourceEntity {
  id: string;
  contentId: string;
  platform: string;
  externalId?: string;
  originalUrl?: string;
  authorId?: string;
  authorName?: string;
  authorUsername?: string;
  originalMetadata: Record<string, unknown>;
  firstSeenAt: string;
}

export interface CaptureJobEntity {
  id: string;
  ownerId: string;
  sourceId?: string;
  contentId?: string;
  idempotencyKey?: string;
  connectorId: string;
  captureMethod: string;
  status: CaptureStatus;
  deduplicated: boolean;
  capturedAt: string;
  completedAt?: string;
  errorCode?: string;
  errorMessage?: string;
}

export interface InteractionEntity {
  id: string;
  contentId: string;
  platform: string;
  interactionType: 'like' | 'bookmark' | 'favorite' | 'read' | 'highlight';
  occurredAt: string | null;
  observedAt: string;
  status: 'active' | 'inactive' | 'unknown';
  sourceEventId?: string;
  metadata: Record<string, unknown>;
}

export interface ArtifactEntity {
  id: string;
  contentId: string;
  artifactType: string;
  storageProvider: 'cloudflare_r2' | 'local';
  storageKey: string;
  mimeType?: string;
  fileSize?: number;
  sha256: string;
  version: number;
  createdAt: string;
}

export interface AnnotationEntity {
  id: string;
  contentId: string;
  annotationType: 'note' | 'highlight' | 'quote';
  text?: string;
  quotedText?: string;
  location: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface EnrichmentEntity {
  id: string;
  contentId: string;
  enrichmentType: string;
  result: Record<string, unknown>;
  modelName?: string;
  modelVersion?: string;
  promptVersion?: string;
  policyId: string;
  inputHash: string;
  createdAt: string;
}

export interface ContentRelationEntity {
  id: string;
  fromContentId: string;
  toContentId: string;
  relationType: 'cites' | 'supports' | 'contradicts' | 'related_topic' | 'derived_from';
  confidence?: number;
  provenance: Record<string, unknown>;
  createdAt: string;
}

export interface TagEntity {
  id: string;
  ownerId: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface OutboxEvent {
  eventId: string;
  aggregateId: string;
  eventType:
    | 'content.created'
    | 'content.updated'
    | 'content.deleted'
    | 'content.normalized'
    | 'content.enrichment.requested'
    | 'content.enrichment.completed'
    | 'content.indexed'
    | 'connector.sync.started'
    | 'connector.sync.completed'
    | 'connector.sync.failed';
  schemaVersion: number;
  payload: Record<string, unknown>;
  occurredAt: string;
  publishedAt?: string | null;
}

/**
 * WebCrypto SHA-256 hex digest (works in Cloudflare Workers, Browser, and Node 20+).
 */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes =
    typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
