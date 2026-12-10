import { validateImage } from '../images/validated-image';
import { AgentStep } from '@prisma/client';
import type { BookLayout, BookLayoutEntry } from '@book/types';
import { buildImageBufferResolver, type ImageAssetStorage } from '../images/image-asset-storage';
import { renderStorybookPdf, type ImageBufferResolver } from '../pdf/pdf-renderer';
import type { PdfStorage } from '../pdf/pdf-storage';
import type { ClaimArtifactNamespace } from './generation-artifact-namespace';
import type { GenerationStage } from './generation-stage';
import { throwIfAborted } from '../common/provider-execution';

interface StageLogger {
  log(message: string): void;
  error(message: string): void;
}

export interface PdfPublicationStageInput {
  readonly bookId: string;
  readonly bookLayout: BookLayout;
  readonly namespace: ClaimArtifactNamespace;
  readonly imageAssetStorage: ImageAssetStorage;
  readonly pdfStorage: PdfStorage;
  readonly logger: StageLogger;
  readonly artifactManifest?: Record<string, unknown>;
  readonly signal?: AbortSignal | undefined;
}

export interface PdfPublicationStageOutput {
  readonly previewPdfUrl: string;
}

function describeEntry(entry: BookLayoutEntry): string {
  return entry.kind === 'page' && entry.pageNumber != null
    ? `page ${entry.pageNumber}`
    : entry.kind;
}

/**
 * Refuses to render placeholders in place of planned illustrations.
 */
async function assertAllImagesResolved(
  logger: StageLogger,
  bookId: string,
  layout: BookLayout,
  resolveImageBuffer: ImageBufferResolver,
  artifactManifest?: Record<string, unknown>,
): Promise<void> {
  const missing: string[] = [];

  for (const entry of layout.entries) {
    if (!entry.imageBlock) continue;
    const label = describeEntry(entry);
    const buffer = resolveImageBuffer(entry.imageBlock, entry);
    const decoded = await validateImage(buffer);
    const assetLabel = entry.kind === 'page' ? `page_${entry.pageNumber}` : entry.kind;
    const confirmed = artifactManifest?.[assetLabel] as { sha256?: string } | undefined;
    if (!buffer || !decoded || (artifactManifest && confirmed?.sha256 !== decoded.sha256)) {
      logger.error(
        `Missing generated illustration for ${label} (entry ${entry.id}, book ${bookId}) — no bytes found in image storage.`,
      );
      missing.push(label);
    } else {
      logger.log(
        `Resolved illustration for ${label} (entry ${entry.id}, book ${bookId}): ${entry.imageBlock.imageUrl}, ${buffer.length} bytes.`,
      );
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Cannot render PDF for book ${bookId}: missing generated illustration(s) for ${missing.join(', ')}. ` +
        'Check the image_gen step logs above for provider/storage errors.',
    );
  }
}

export class PdfPublicationStage implements GenerationStage<
  PdfPublicationStageInput,
  PdfPublicationStageOutput
> {
  readonly step = AgentStep.pdf_render;

  async execute({
    bookId,
    bookLayout,
    namespace,
    imageAssetStorage,
    pdfStorage,
    logger,
    artifactManifest,
    signal,
  }: PdfPublicationStageInput): Promise<PdfPublicationStageOutput> {
    const resolveImageBuffer = await buildImageBufferResolver(
      imageAssetStorage,
      bookId,
      bookLayout.entries,
      namespace,
      signal,
    );
    await assertAllImagesResolved(logger, bookId, bookLayout, resolveImageBuffer, artifactManifest);
    throwIfAborted(signal);
    logger.log(
      `Rendering PDF for book ${bookId}: ${bookLayout.entries.length} pages — ${bookLayout.entries.map(describeEntry).join(', ')}.`,
    );
    const buffer = await renderStorybookPdf(bookLayout, { resolveImageBuffer, strict: true });
    logger.log(`PDF rendered for book ${bookId}: ${buffer.length} bytes.`);
    // Claim-scoped storage is intentionally not publication: the coordinator
    // publishes this URL only after the attempt wins its terminal fencing
    // transaction. A stale attempt can therefore leave only an orphaned claim
    // artifact, never overwrite the visible book PDF.
    throwIfAborted(signal);
    const saved = await pdfStorage.saveClaimPreviewPdf(bookId, namespace, buffer, signal);
    return { previewPdfUrl: saved.url };
  }
}

export const pdfPublicationStage = new PdfPublicationStage();
