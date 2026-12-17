import {
  sha256Hex,
  type AnnotationEntity,
  type ArtifactEntity,
  type CaptureJobEntity,
  type ContentEntity,
  type ContentRelationEntity,
  type InteractionEntity,
  type OutboxEvent,
  type SourceEntity,
  type TagEntity,
} from '@pkh/domain';
import type { CaptureInput, ConnectorRegistry } from '@pkh/connector-sdk';
import { createDefaultConnectorRegistry } from '@pkh/connectors';
import {
  evaluatePolicy,
  filterAllowedByPolicy,
} from '@pkh/policy-engine';

export interface CaptureOptions {
  ownerId: string;
  connectorId?: string;
  captureMethod?: string;
  idempotencyKey?: string;
  input: CaptureInput;
  r2Bucket?: R2Bucket;
}

export interface ContentDetail {
  content: ContentEntity;
  sources: SourceEntity[];
  interactions: InteractionEntity[];
  artifacts: ArtifactEntity[];
  annotations: AnnotationEntity[];
  tags: TagEntity[];
}

export class PKHCoreService {
  readonly registry: ConnectorRegistry;
  private readonly contents = new Map<string, ContentEntity>();
  private readonly activeHashIndex = new Map<string, string>(); // `${ownerId}:${hash}` -> contentId
  private readonly sources = new Map<string, SourceEntity[]>();
  private readonly captures = new Map<string, CaptureJobEntity>();
  private readonly idempotencyIndex = new Map<string, string>(); // `${ownerId}:${key}` -> captureId
  private readonly interactions = new Map<string, InteractionEntity[]>();
  private readonly artifacts = new Map<string, ArtifactEntity[]>();
  private readonly annotations = new Map<string, AnnotationEntity[]>();
  private readonly tags = new Map<string, TagEntity>();
  private readonly contentTags = new Map<string, Set<string>>();
  private readonly relations: ContentRelationEntity[] = [];
  private readonly outbox: OutboxEvent[] = [];

  constructor(registry?: ConnectorRegistry) {
    this.registry = registry ?? createDefaultConnectorRegistry();
  }

  async capture(opts: CaptureOptions): Promise<CaptureJobEntity> {
    const now = new Date().toISOString();

    if (opts.idempotencyKey) {
      const existingCaptureId = this.idempotencyIndex.get(
        `${opts.ownerId}:${opts.idempotencyKey}`
      );
      if (existingCaptureId) {
        const existing = this.captures.get(existingCaptureId);
        if (existing) return existing;
      }
    }

    const connector = await this.registry.resolveForInput(
      opts.input,
      opts.connectorId
    );
    if (!connector) {
      throw new Error('No registered connector can handle this capture input.');
    }

    const captureId = crypto.randomUUID();
    const job: CaptureJobEntity = {
      id: captureId,
      ownerId: opts.ownerId,
      connectorId: connector.manifest.id,
      captureMethod: opts.captureMethod ?? 'api',
      idempotencyKey: opts.idempotencyKey,
      status: 'extracting',
      deduplicated: false,
      capturedAt: now,
    };
    this.captures.set(captureId, job);

    try {
      const raw = await connector.capture(opts.input);
      job.status = 'normalizing';
      const normalized = await connector.normalize(raw);

      job.status = 'deduplicating';
      const hashInput = [
        normalized.contentType,
        normalized.source.platform,
        normalized.source.externalId ?? normalized.source.originalUrl ?? '',
        (normalized.text ?? '').trim().slice(0, 2000),
      ].join('|');
      const contentHash = await sha256Hex(hashInput);
      const hashKey = `${opts.ownerId}:${contentHash}`;

      let contentId = this.activeHashIndex.get(hashKey);
      let deduplicated = false;

      if (contentId && this.contents.has(contentId)) {
        deduplicated = true;
      } else {
        contentId = crypto.randomUUID();
        const entity: ContentEntity = {
          id: contentId,
          ownerId: opts.ownerId,
          contentType: normalized.contentType,
          title: normalized.title,
          normalizedText: normalized.text,
          language: normalized.language,
          publishedAt: normalized.publishedAt ?? null,
          contentHash,
          canonicalUrl: normalized.source.originalUrl,
          policyId: connector.manifest.dataPolicy.policyId,
          policy: connector.manifest.dataPolicy,
          metadata: normalized.metadata,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        this.contents.set(contentId, entity);
        this.activeHashIndex.set(hashKey, contentId);

        this.emitOutbox(contentId, 'content.created', {
          contentType: entity.contentType,
          policyId: entity.policyId,
          connectorId: connector.manifest.id,
        });

        // Only request AI enrichment if Policy Engine permits summarization or embedding
        const canSummarize = evaluatePolicy(entity.policy, 'summarize').allowed;
        const canEmbed = evaluatePolicy(entity.policy, 'embedding').allowed;
        if (canSummarize || canEmbed) {
          this.emitOutbox(contentId, 'content.enrichment.requested', {
            summarize: canSummarize,
            embed: canEmbed,
            policyId: entity.policyId,
          });
        }
      }

      // Always record Source (a single Content can be discovered multiple times)
      const source: SourceEntity = {
        id: crypto.randomUUID(),
        contentId,
        platform: normalized.source.platform,
        externalId: normalized.source.externalId,
        originalUrl: normalized.source.originalUrl,
        authorId: normalized.source.authorId,
        authorName: normalized.source.authorName,
        authorUsername: normalized.source.authorUsername,
        originalMetadata: {},
        firstSeenAt: now,
      };
      const existingSources = this.sources.get(contentId) ?? [];
      const alreadyHasSource = existingSources.some(
        (s) =>
          s.platform === source.platform &&
          s.externalId === source.externalId &&
          s.originalUrl === source.originalUrl
      );
      if (!alreadyHasSource) {
        existingSources.push(source);
        this.sources.set(contentId, existingSources);
      }

      // Record separated Interaction event if present
      if (normalized.interaction) {
        const list = this.interactions.get(contentId) ?? [];
        list.push({
          id: crypto.randomUUID(),
          contentId,
          platform: normalized.source.platform,
          interactionType: normalized.interaction.type,
          occurredAt: normalized.interaction.occurredAt,
          observedAt: now,
          status: normalized.interaction.status,
          sourceEventId: normalized.interaction.sourceEventId,
          metadata: {},
        });
        this.interactions.set(contentId, list);
      }

      // Persist Original Artifact (to R2 when bound & policy allows remote_storage)
      if (normalized.artifact) {
        const sha256 = await sha256Hex(normalized.artifact.content);
        const storageKey = `artifacts/${opts.ownerId}/${contentId}/${sha256}.${normalized.artifact.artifactType}`;
        const canRemote = evaluatePolicy(
          connector.manifest.dataPolicy,
          'remote_storage'
        ).allowed;

        if (opts.r2Bucket && canRemote) {
          await opts.r2Bucket.put(storageKey, normalized.artifact.content, {
            httpMetadata: { contentType: normalized.artifact.mimeType },
          });
        }

        const list = this.artifacts.get(contentId) ?? [];
        list.push({
          id: crypto.randomUUID(),
          contentId,
          artifactType: normalized.artifact.artifactType,
          storageProvider: opts.r2Bucket && canRemote ? 'cloudflare_r2' : 'local',
          storageKey,
          mimeType: normalized.artifact.mimeType,
          fileSize: new TextEncoder().encode(normalized.artifact.content).byteLength,
          sha256,
          version: list.length + 1,
          createdAt: now,
        });
        this.artifacts.set(contentId, list);
      }

      job.contentId = contentId;
      job.sourceId = source.id;
      job.deduplicated = deduplicated;
      job.status = 'completed';
      job.completedAt = new Date().toISOString();

      if (opts.idempotencyKey) {
        this.idempotencyIndex.set(`${opts.ownerId}:${opts.idempotencyKey}`, captureId);
      }

      return job;
    } catch (err) {
      job.status = 'failed';
      job.errorMessage = (err as Error).message;
      job.completedAt = new Date().toISOString();
      throw err;
    }
  }

  getCapture(id: string): CaptureJobEntity | undefined {
    return this.captures.get(id);
  }

  listContents(filters: {
    platform?: string;
    contentType?: string;
    tag?: string;
    limit?: number;
  } = {}): ContentDetail[] {
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));
    const list: ContentDetail[] = [];

    for (const content of this.contents.values()) {
      if (content.deletedAt) continue;
      if (filters.contentType && content.contentType !== filters.contentType) {
        continue;
      }
      const sources = this.sources.get(content.id) ?? [];
      if (
        filters.platform &&
        !sources.some((s) => s.platform === filters.platform)
      ) {
        continue;
      }
      const tags = this.getTagsForContent(content.id);
      if (
        filters.tag &&
        !tags.some((t) => t.name.toLowerCase() === filters.tag!.toLowerCase())
      ) {
        continue;
      }
      list.push(this.buildDetail(content));
    }

    return list
      .sort((a, b) => b.content.createdAt.localeCompare(a.content.createdAt))
      .slice(0, limit);
  }

  getContent(id: string): ContentDetail | null {
    const content = this.contents.get(id);
    if (!content || content.deletedAt) return null;
    return this.buildDetail(content);
  }

  softDeleteContent(id: string): boolean {
    const content = this.contents.get(id);
    if (!content || content.deletedAt) return false;
    content.deletedAt = new Date().toISOString();
    // Free up partial unique hash index so future re-capture works cleanly
    this.activeHashIndex.delete(`${content.ownerId}:${content.contentHash}`);
    this.emitOutbox(id, 'content.deleted', {});
    return true;
  }

  searchFullText(query: string, filters: { platform?: string; tag?: string; limit?: number } = {}) {
    const q = query.trim().toLowerCase();
    const candidates = this.listContents({
      platform: filters.platform,
      tag: filters.tag,
      limit: 500,
    });

    const matches = candidates.filter((d) => {
      if (!q) return true;
      const haystack = [
        d.content.title ?? '',
        d.content.normalizedText ?? '',
        d.tags.map((t) => t.name).join(' '),
        d.annotations.map((a) => `${a.text ?? ''} ${a.quotedText ?? ''}`).join(' '),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    return matches.slice(0, filters.limit ?? 20);
  }

  /**
   * Policy-aware semantic/RAG search:
   * Automatically filters out any content whose DataPolicy prohibits `rag` or `embedding`
   * (such as WeRead Official Agent API content).
   */
  searchSemantic(query: string, limit = 20) {
    const activeContents = Array.from(this.contents.values()).filter(
      (c) => !c.deletedAt
    );
    const { allowed, blockedCount } = filterAllowedByPolicy(
      activeContents,
      'rag'
    );

    const q = query.trim().toLowerCase();
    const matched = allowed
      .filter((c) => {
        const hay = `${c.title ?? ''} ${c.normalizedText ?? ''}`.toLowerCase();
        return q
          .split(/\s+/)
          .filter(Boolean)
          .some((tok) => hay.includes(tok));
      })
      .slice(0, limit)
      .map((c) => this.buildDetail(c));

    return {
      results: matched,
      policyFilteredCount: blockedCount,
    };
  }

  createAnnotation(params: {
    contentId: string;
    annotationType?: 'note' | 'highlight' | 'quote';
    text?: string;
    quotedText?: string;
    location?: Record<string, unknown>;
  }): AnnotationEntity {
    if (!this.contents.has(params.contentId)) {
      throw new Error(`Content ${params.contentId} not found.`);
    }
    const now = new Date().toISOString();
    const ann: AnnotationEntity = {
      id: crypto.randomUUID(),
      contentId: params.contentId,
      annotationType: params.annotationType ?? 'note',
      text: params.text,
      quotedText: params.quotedText,
      location: params.location ?? {},
      createdAt: now,
      updatedAt: now,
    };
    const list = this.annotations.get(params.contentId) ?? [];
    list.push(ann);
    this.annotations.set(params.contentId, list);
    return ann;
  }

  listAnnotations(contentId?: string): AnnotationEntity[] {
    if (contentId) return this.annotations.get(contentId) ?? [];
    return Array.from(this.annotations.values()).flat();
  }

  createTag(ownerId: string, name: string, color = '#3b82f6'): TagEntity {
    const existing = Array.from(this.tags.values()).find(
      (t) => t.ownerId === ownerId && t.name.toLowerCase() === name.toLowerCase()
    );
    if (existing) return existing;
    const tag: TagEntity = {
      id: crypto.randomUUID(),
      ownerId,
      name: name.trim(),
      color,
      createdAt: new Date().toISOString(),
    };
    this.tags.set(tag.id, tag);
    return tag;
  }

  attachTag(contentId: string, tagId: string): void {
    const set = this.contentTags.get(contentId) ?? new Set<string>();
    set.add(tagId);
    this.contentTags.set(contentId, set);
  }

  listTags(): TagEntity[] {
    return Array.from(this.tags.values());
  }

  listRelations(contentId?: string): ContentRelationEntity[] {
    if (!contentId) return [...this.relations];
    return this.relations.filter(
      (r) => r.fromContentId === contentId || r.toContentId === contentId
    );
  }

  getOutboxEvents(): OutboxEvent[] {
    return [...this.outbox];
  }

  exportAll() {
    return {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      contents: this.listContents({ limit: 10000 }),
      tags: this.listTags(),
      relations: this.relations,
    };
  }

  private getTagsForContent(contentId: string): TagEntity[] {
    const ids = this.contentTags.get(contentId);
    if (!ids) return [];
    return Array.from(ids)
      .map((id) => this.tags.get(id))
      .filter((t): t is TagEntity => Boolean(t));
  }

  private buildDetail(content: ContentEntity): ContentDetail {
    return {
      content,
      sources: this.sources.get(content.id) ?? [],
      interactions: this.interactions.get(content.id) ?? [],
      artifacts: this.artifacts.get(content.id) ?? [],
      annotations: this.annotations.get(content.id) ?? [],
      tags: this.getTagsForContent(content.id),
    };
  }

  private emitOutbox(
    aggregateId: string,
    eventType: OutboxEvent['eventType'],
    payload: Record<string, unknown>
  ) {
    this.outbox.push({
      eventId: crypto.randomUUID(),
      aggregateId,
      eventType,
      schemaVersion: 1,
      payload,
      occurredAt: new Date().toISOString(),
      publishedAt: null,
    });
  }
}
