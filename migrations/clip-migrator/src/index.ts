import { parseSingleFileHtml } from '@pkh/connectors';
import { sha256Hex } from '@pkh/domain';

export interface ClipInventoryItem {
  oldKey: string;
  fileName: string;
  fileSize: number;
  sha256: string;
  originalUrl: string | 'unknown';
  title: string;
  normalizedText: string;
  migrationId: string;
  uploadedAt?: string;
}

export interface MigrationVerificationReport {
  totalInventory: number;
  totalImported: number;
  missingKeys: string[];
  shaMismatches: Array<{ oldKey: string; expected: string; actual: string }>;
  passed: boolean;
}

/**
 * Progressive migration helper for clip.shameless.top (Step 1-3: Read-only inventory & normalization).
 * Never mutates or deletes original R2 objects.
 */
export async function analyzeLegacySingleFile(params: {
  oldKey: string;
  fileName: string;
  html: string;
  uploadedAt?: string;
}): Promise<ClipInventoryItem> {
  const parsed = parseSingleFileHtml(params.html);
  const sha256 = await sha256Hex(params.html);
  const originalUrl = parsed.originalUrl ?? 'unknown';
  const migrationId = await sha256Hex(
    `${params.oldKey}|${sha256}|${originalUrl}`
  );

  return {
    oldKey: params.oldKey,
    fileName: params.fileName,
    fileSize: new TextEncoder().encode(params.html).byteLength,
    sha256,
    originalUrl,
    title: parsed.title,
    normalizedText: parsed.text,
    migrationId,
    uploadedAt: params.uploadedAt,
  };
}

/**
 * Step 5: Integrity verification comparing legacy inventory against imported PKH records.
 */
export function verifyMigrationIntegrity(
  inventory: ClipInventoryItem[],
  importedByOldKey: Map<string, { sha256: string }>
): MigrationVerificationReport {
  const missingKeys: string[] = [];
  const shaMismatches: Array<{ oldKey: string; expected: string; actual: string }> =
    [];

  for (const item of inventory) {
    const imported = importedByOldKey.get(item.oldKey);
    if (!imported) {
      missingKeys.push(item.oldKey);
    } else if (imported.sha256 !== item.sha256) {
      shaMismatches.push({
        oldKey: item.oldKey,
        expected: item.sha256,
        actual: imported.sha256,
      });
    }
  }

  return {
    totalInventory: inventory.length,
    totalImported: importedByOldKey.size,
    missingKeys,
    shaMismatches,
    passed: missingKeys.length === 0 && shaMismatches.length === 0,
  };
}
