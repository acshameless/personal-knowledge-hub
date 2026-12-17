import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const contents = pgTable('contents', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id').notNull(),
  contentType: text('content_type').notNull(),
  title: text('title'),
  normalizedText: text('normalized_text'),
  language: text('language'),
  publishedAt: timestamp('published_at', { withTimezone: true }),
  contentHash: text('content_hash').notNull(),
  canonicalUrl: text('canonical_url'),
  policyId: text('policy_id').notNull().default('default_standard'),
  aiPolicy: jsonb('ai_policy').notNull().default({}),
  metadata: jsonb('metadata').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const sources = pgTable('sources', {
  id: uuid('id').primaryKey().defaultRandom(),
  contentId: uuid('content_id')
    .notNull()
    .references(() => contents.id, { onDelete: 'cascade' }),
  platform: text('platform').notNull(),
  externalId: text('external_id'),
  originalUrl: text('original_url'),
  authorId: text('author_id'),
  authorName: text('author_name'),
  authorUsername: text('author_username'),
  originalMetadata: jsonb('original_metadata').notNull().default({}),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
});

export const captures = pgTable('captures', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id').notNull(),
  sourceId: uuid('source_id').references(() => sources.id, { onDelete: 'set null' }),
  contentId: uuid('content_id').references(() => contents.id, { onDelete: 'set null' }),
  idempotencyKey: text('idempotency_key'),
  connectorId: text('connector_id').notNull(),
  captureMethod: text('capture_method').notNull(),
  status: text('status').notNull().default('received'),
  capturedAt: timestamp('captured_at', { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  errorCode: text('error_code'),
  errorMessage: text('error_message'),
});

export const interactions = pgTable('interactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  contentId: uuid('content_id')
    .notNull()
    .references(() => contents.id, { onDelete: 'cascade' }),
  platform: text('platform').notNull(),
  interactionType: text('interaction_type').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }),
  observedAt: timestamp('observed_at', { withTimezone: true }).notNull().defaultNow(),
  status: text('status').notNull().default('active'),
  sourceEventId: text('source_event_id'),
  metadata: jsonb('metadata').notNull().default({}),
});

export const artifacts = pgTable('artifacts', {
  id: uuid('id').primaryKey().defaultRandom(),
  contentId: uuid('content_id')
    .notNull()
    .references(() => contents.id, { onDelete: 'cascade' }),
  artifactType: text('artifact_type').notNull(),
  storageProvider: text('storage_provider').notNull().default('cloudflare_r2'),
  storageKey: text('storage_key').notNull(),
  mimeType: text('mime_type'),
  fileSize: bigint('file_size', { mode: 'number' }),
  sha256: text('sha256').notNull(),
  version: integer('version').notNull().default(1),
  metadata: jsonb('metadata').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const annotations = pgTable('annotations', {
  id: uuid('id').primaryKey().defaultRandom(),
  contentId: uuid('content_id')
    .notNull()
    .references(() => contents.id, { onDelete: 'cascade' }),
  annotationType: text('annotation_type').notNull().default('note'),
  text: text('text'),
  quotedText: text('quoted_text'),
  location: jsonb('location').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const enrichments = pgTable('enrichments', {
  id: uuid('id').primaryKey().defaultRandom(),
  contentId: uuid('content_id')
    .notNull()
    .references(() => contents.id, { onDelete: 'cascade' }),
  enrichmentType: text('enrichment_type').notNull(),
  result: jsonb('result').notNull(),
  modelName: text('model_name'),
  modelVersion: text('model_version'),
  promptVersion: text('prompt_version'),
  policyId: text('policy_id').notNull(),
  inputHash: text('input_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const contentRelations = pgTable('content_relations', {
  id: uuid('id').primaryKey().defaultRandom(),
  fromContentId: uuid('from_content_id')
    .notNull()
    .references(() => contents.id, { onDelete: 'cascade' }),
  toContentId: uuid('to_content_id')
    .notNull()
    .references(() => contents.id, { onDelete: 'cascade' }),
  relationType: text('relation_type').notNull(),
  confidence: real('confidence'),
  provenance: jsonb('provenance').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tags = pgTable('tags', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id').notNull(),
  name: text('name').notNull(),
  color: text('color').notNull().default('#3b82f6'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const contentTags = pgTable(
  'content_tags',
  {
    contentId: uuid('content_id')
      .notNull()
      .references(() => contents.id, { onDelete: 'cascade' }),
    tagId: uuid('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.contentId, table.tagId] })]
);

export const outboxEvents = pgTable('outbox_events', {
  eventId: uuid('event_id').primaryKey().defaultRandom(),
  aggregateId: uuid('aggregate_id').notNull(),
  eventType: text('event_type').notNull(),
  schemaVersion: integer('schema_version').notNull().default(1),
  payload: jsonb('payload').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  publishedAt: timestamp('published_at', { withTimezone: true }),
});

export const mcpAuditLogs = pgTable('mcp_audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: text('client_id').notNull(),
  toolName: text('tool_name').notNull(),
  arguments: jsonb('arguments').notNull().default({}),
  resultCount: integer('result_count'),
  policyBlocked: boolean('policy_blocked').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
