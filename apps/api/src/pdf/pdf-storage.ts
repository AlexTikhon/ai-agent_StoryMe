import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { throwIfAborted } from '../common/provider-execution';
import {
  cloudBodyToBuffer,
  cloudStorageOperation,
  DEFAULT_STORAGE_OPERATION_TIMEOUT_MS,
} from '../storage/cloud-storage-operation';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import {
  claimArtifactBasePath,
  type ClaimArtifactNamespace,
  type PublishedPdfNamespace,
} from '../agent/generation-artifact-namespace';
import type {
  ClaimArtifactDeleteOutcome,
  ClaimArtifactListPage,
  ClaimArtifactListParams,
} from '../agent/claim-artifact-key';
import {
  deleteLocalClaimArtifacts,
  listLocalClaimArtifacts,
} from '../agent/claim-artifact-local-walk';
import { deleteCloudClaimArtifacts, listCloudClaimArtifacts } from '../agent/claim-artifact-cloud';
import {
  deleteCloudBookArtifactPrefixes,
  deleteLocalBookArtifactRoots,
  type BookArtifactDeletionResult,
} from '../storage/book-artifact-deletion';

const TMP_ROOT = resolve(__dirname, '..', '..', 'tmp');

export interface PreviewPdfResult {
  buffer: Buffer;
  contentType: 'application/pdf';
  filename: string;
}

/**
 * Storage boundary for generated PDF previews. Every driver (local disk today;
 * S3/R2 later) implements this contract so callers (BooksService, controllers)
 * never branch on which backend is active.
 */
export interface PdfStorage {
  /** Which driver this instance is — surfaced read-only for diagnostics (never a secret/path). */
  readonly driver: 'local' | 's3' | 'r2';
  savePreviewPdf(bookId: string, buffer: Buffer): Promise<{ url: string; path?: string }>;
  getPreviewPdf(bookId: string): Promise<PreviewPdfResult | null>;
  /** Cheap existence check that avoids reading the file into memory. */
  previewPdfExists(bookId: string, signal?: AbortSignal): Promise<boolean>;
  /**
   * Claim-scoped counterparts to the three legacy methods above (Phase B,
   * Slice B2 — see claimPreviewPdfKey below). Not yet called by any
   * production path: BooksService/GenerationRunCoordinator still read/write
   * only the legacy positional methods. Accepting `ClaimArtifactNamespace`
   * (never the legacy union) makes "no silent legacy fallback" a compile-time
   * guarantee for these three methods specifically.
   */
  saveClaimPreviewPdf(
    bookId: string,
    namespace: ClaimArtifactNamespace,
    buffer: Buffer,
    signal?: AbortSignal,
  ): Promise<{ url: string; path?: string }>;
  getClaimPreviewPdf(
    bookId: string,
    namespace: ClaimArtifactNamespace,
  ): Promise<PreviewPdfResult | null>;
  claimPreviewPdfExists(
    bookId: string,
    namespace: ClaimArtifactNamespace,
    signal?: AbortSignal,
  ): Promise<boolean>;
  /**
   * Idempotently removes one exact claim PDF. A missing object is success; any
   * other failure propagates. Callers verify with claimPreviewPdfExists.
   */
  deleteClaimPreviewPdf(bookId: string, namespace: ClaimArtifactNamespace): Promise<void>;

  /**
   * Phase C — lists raw, driver-native keys of every claim-scoped PDF this
   * driver holds (scoped to the "books/" claim root; never the legacy
   * "books/<bookId>/storybook.pdf" or "previews/" positional keys — see
   * listLocalClaimArtifacts's own doc comment). Bounded to one page per
   * call; `nextCursor` is opaque and must be passed back verbatim to
   * continue. Used exclusively by ClaimArtifactCleanupService.
   */
  listClaimArtifacts(params: ClaimArtifactListParams): Promise<ClaimArtifactListPage>;

  /**
   * Deletes an exact set of raw keys previously returned by
   * listClaimArtifacts, one outcome per key so a partial batch failure stays
   * observable and the caller can retry just the failed keys on a later
   * pass.
   */
  deleteClaimArtifacts(keys: readonly string[]): Promise<ClaimArtifactDeleteOutcome[]>;
  /** Slice 6C: explicit hard-delete scope, including legacy and claim objects. */
  deleteBookArtifacts(bookId: string): Promise<BookArtifactDeletionResult>;
}

export const PDF_STORAGE_TOKEN = 'PDF_STORAGE';

/** bookId is embedded directly into filesystem paths, so it must never contain path separators or traversal sequences. */
function validateBookId(bookId: string): void {
  if (!/^[\w-]+$/.test(bookId)) {
    throw new Error(`Invalid bookId for PDF storage: "${bookId}"`);
  }
}

/**
 * Local filesystem implementation.
 * Output path: <api-root>/tmp/books/<bookId>/storybook.pdf
 * Not served as a static file — only readable via getPreviewPdf(), which
 * BooksService.getPreviewPdfBuffer() calls after an ownership check (see
 * GET /api/books/:id/pdf/preview). The `url` returned here is stored on
 * Book.previewPdfUrl purely as a "PDF exists" marker for BookDto/diagnostics;
 * it is not, and must not become, a fetchable HTTP route.
 */
export class LocalPdfStorage implements PdfStorage {
  readonly driver = 'local' as const;

  /** `root` is overridable so tests can use a real, disposable directory. */
  constructor(private readonly root: string = TMP_ROOT) {}

  private legacyPath(bookId: string): string {
    return join(this.root, 'books', bookId, 'storybook.pdf');
  }

  /** claimPreviewPdfKey already validates bookId + namespace before returning a key. */
  private claimPath(bookId: string, namespace: ClaimArtifactNamespace): string {
    return join(this.root, ...claimPreviewPdfKey(bookId, namespace).split('/'));
  }

  private async writePdfFile(
    path: string,
    buffer: Buffer,
    signal?: AbortSignal,
  ): Promise<{ path: string }> {
    throwIfAborted(signal);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, buffer, { signal });
    return { path };
  }

  private async readPdfFile(path: string, filename: string): Promise<PreviewPdfResult | null> {
    if (!existsSync(path)) return null;
    const buffer = await readFile(path);
    return { buffer, contentType: 'application/pdf', filename };
  }

  async savePreviewPdf(bookId: string, buffer: Buffer): Promise<{ url: string; path?: string }> {
    validateBookId(bookId);
    const { path } = await this.writePdfFile(this.legacyPath(bookId), buffer);
    return { url: `/files/books/${bookId}/storybook.pdf`, path };
  }

  async getPreviewPdf(bookId: string): Promise<PreviewPdfResult | null> {
    validateBookId(bookId);
    return this.readPdfFile(this.legacyPath(bookId), `storyme-preview-${bookId}.pdf`);
  }

  async previewPdfExists(bookId: string, signal?: AbortSignal): Promise<boolean> {
    throwIfAborted(signal);
    validateBookId(bookId);
    return existsSync(this.legacyPath(bookId));
  }

  async saveClaimPreviewPdf(
    bookId: string,
    namespace: ClaimArtifactNamespace,
    buffer: Buffer,
    signal?: AbortSignal,
  ): Promise<{ url: string; path?: string }> {
    const key = claimPreviewPdfKey(bookId, namespace);
    const { path } = await this.writePdfFile(this.claimPath(bookId, namespace), buffer, signal);
    return { url: `/files/${key}`, path };
  }

  async getClaimPreviewPdf(
    bookId: string,
    namespace: ClaimArtifactNamespace,
  ): Promise<PreviewPdfResult | null> {
    return this.readPdfFile(this.claimPath(bookId, namespace), `storyme-preview-${bookId}.pdf`);
  }

  async claimPreviewPdfExists(
    bookId: string,
    namespace: ClaimArtifactNamespace,
    signal?: AbortSignal,
  ): Promise<boolean> {
    throwIfAborted(signal);
    return existsSync(this.claimPath(bookId, namespace));
  }

  async deleteClaimPreviewPdf(bookId: string, namespace: ClaimArtifactNamespace): Promise<void> {
    try {
      await unlink(this.claimPath(bookId, namespace));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
  }

  async listClaimArtifacts(params: ClaimArtifactListParams): Promise<ClaimArtifactListPage> {
    const booksRoot = join(this.root, 'books');
    return listLocalClaimArtifacts(booksRoot, '', params);
  }

  async deleteClaimArtifacts(keys: readonly string[]): Promise<ClaimArtifactDeleteOutcome[]> {
    return deleteLocalClaimArtifacts(this.root, keys);
  }

  async deleteBookArtifacts(bookId: string): Promise<BookArtifactDeletionResult> {
    validateBookId(bookId);
    return deleteLocalBookArtifactRoots(this.root, [['books', bookId]]);
  }
}

export interface CloudPdfStorageConfig {
  driver: 's3' | 'r2';
  bucket: string;
  region: string;
  operationTimeoutMs?: number;
  endpoint?: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
}

export function objectKey(bookId: string): string {
  return `previews/${bookId}/storyme-preview-${bookId}.pdf`;
}

/**
 * Claim-scoped counterpart to objectKey (Phase B, Slice B1 — see
 * generation-artifact-namespace.ts). Not yet used by any production write or
 * read path: LocalPdfStorage/CloudPdfStorage still key purely by bookId, and
 * this slice does not change that. Embeds the claiming run's exact (runId,
 * fencingVersion), not just runId, so two different deliveries of the same
 * GenerationRun can never write to the same PDF object.
 */
export function claimPreviewPdfKey(bookId: string, namespace: ClaimArtifactNamespace): string {
  validateBookId(bookId);
  return `${claimArtifactBasePath(bookId, namespace)}/storyme-preview-${bookId}.pdf`;
}

/**
 * Reads the exact published PDF for a book, dispatching on the discriminated
 * `PublishedPdfNamespace` (see resolvePublishedPdfNamespace) instead of a
 * boolean `useLegacy` flag — every production PDF read path (Phase B, Slice
 * B4) goes through this rather than branching on the namespace shape itself.
 * Never falls back to the legacy key when a claim namespace is present but
 * its object is missing — a `null` result there means "not found", not
 * "try somewhere else".
 */
export async function getPublishedPreviewPdf(
  storage: PdfStorage,
  bookId: string,
  namespace: PublishedPdfNamespace,
): Promise<PreviewPdfResult | null> {
  if (namespace.kind === 'not_ready') return null;
  if (namespace.kind === 'legacy') return storage.getPreviewPdf(bookId);
  return storage.getClaimPreviewPdf(bookId, namespace);
}

/** Existence-check counterpart to getPublishedPreviewPdf — see its doc comment. */
export async function publishedPreviewPdfExists(
  storage: PdfStorage,
  bookId: string,
  namespace: PublishedPdfNamespace,
  ...options: [signal?: AbortSignal]
): Promise<boolean> {
  if (namespace.kind === 'not_ready') return false;
  if (namespace.kind === 'legacy') return storage.previewPdfExists(bookId, ...options);
  return storage.claimPreviewPdfExists(bookId, namespace, ...options);
}

/** True for the S3-shaped "object not found" errors returned by GetObject/HeadObject. */
function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: unknown }).name;
  if (name === 'NoSuchKey' || name === 'NotFound') return true;
  const statusCode = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
  return statusCode === 404;
}

/**
 * S3-compatible object storage driver (AWS S3 or Cloudflare R2). Object layout:
 * previews/<bookId>/storyme-preview-<bookId>.pdf
 */
export class CloudPdfStorage implements PdfStorage {
  readonly driver: 's3' | 'r2';
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly operationTimeoutMs: number;

  constructor(config: CloudPdfStorageConfig) {
    this.driver = config.driver;
    this.bucket = config.bucket;
    this.operationTimeoutMs = config.operationTimeoutMs ?? DEFAULT_STORAGE_OPERATION_TIMEOUT_MS;
    this.client = new S3Client({
      region: config.region,
      ...(config.endpoint ? { endpoint: config.endpoint } : {}),
      forcePathStyle: config.forcePathStyle ?? Boolean(config.endpoint),
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  private async putPdfObject(key: string, buffer: Buffer, signal?: AbortSignal): Promise<void> {
    await cloudStorageOperation(this.operationTimeoutMs, signal, (abortSignal) =>
      this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: buffer,
          ContentType: 'application/pdf',
        }),
        { abortSignal },
      ),
    );
  }

  private async getPdfObject(key: string, filename: string): Promise<PreviewPdfResult | null> {
    try {
      return await cloudStorageOperation(
        this.operationTimeoutMs,
        undefined,
        async (abortSignal) => {
          const result = await this.client.send(
            new GetObjectCommand({ Bucket: this.bucket, Key: key }),
            { abortSignal },
          );
          const buffer = await cloudBodyToBuffer(result.Body, abortSignal);
          return { buffer, contentType: 'application/pdf', filename };
        },
      );
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  private async pdfObjectExists(key: string, signal?: AbortSignal): Promise<boolean> {
    try {
      await cloudStorageOperation(this.operationTimeoutMs, signal, (abortSignal) =>
        this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }), { abortSignal }),
      );
      return true;
    } catch (err) {
      if (isNotFoundError(err)) return false;
      throw err;
    }
  }

  async savePreviewPdf(bookId: string, buffer: Buffer): Promise<{ url: string; path?: string }> {
    validateBookId(bookId);
    const key = objectKey(bookId);
    await this.putPdfObject(key, buffer);
    return { url: key };
  }

  async getPreviewPdf(bookId: string): Promise<PreviewPdfResult | null> {
    validateBookId(bookId);
    return this.getPdfObject(objectKey(bookId), `storyme-preview-${bookId}.pdf`);
  }

  async previewPdfExists(bookId: string, signal?: AbortSignal): Promise<boolean> {
    validateBookId(bookId);
    return this.pdfObjectExists(objectKey(bookId), signal);
  }

  async saveClaimPreviewPdf(
    bookId: string,
    namespace: ClaimArtifactNamespace,
    buffer: Buffer,
    signal?: AbortSignal,
  ): Promise<{ url: string; path?: string }> {
    const key = claimPreviewPdfKey(bookId, namespace);
    await this.putPdfObject(key, buffer, signal);
    return { url: key };
  }

  async getClaimPreviewPdf(
    bookId: string,
    namespace: ClaimArtifactNamespace,
  ): Promise<PreviewPdfResult | null> {
    const key = claimPreviewPdfKey(bookId, namespace);
    return this.getPdfObject(key, `storyme-preview-${bookId}.pdf`);
  }

  async claimPreviewPdfExists(
    bookId: string,
    namespace: ClaimArtifactNamespace,
    signal?: AbortSignal,
  ): Promise<boolean> {
    return this.pdfObjectExists(claimPreviewPdfKey(bookId, namespace), signal);
  }

  async deleteClaimPreviewPdf(bookId: string, namespace: ClaimArtifactNamespace): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: claimPreviewPdfKey(bookId, namespace),
      }),
    );
  }

  async listClaimArtifacts(params: ClaimArtifactListParams): Promise<ClaimArtifactListPage> {
    return listCloudClaimArtifacts(this.client, this.bucket, 'books/', params);
  }

  async deleteClaimArtifacts(keys: readonly string[]): Promise<ClaimArtifactDeleteOutcome[]> {
    return deleteCloudClaimArtifacts(this.client, this.bucket, keys);
  }

  async deleteBookArtifacts(bookId: string): Promise<BookArtifactDeletionResult> {
    validateBookId(bookId);
    return deleteCloudBookArtifactPrefixes(this.client, this.bucket, [
      `previews/${bookId}/`,
      `books/${bookId}/`,
    ]);
  }
}

const CLOUD_REQUIRED_VARS = [
  'PDF_STORAGE_BUCKET',
  'PDF_STORAGE_REGION',
  'PDF_STORAGE_ACCESS_KEY_ID',
  'PDF_STORAGE_SECRET_ACCESS_KEY',
] as const;

/**
 * Reads and validates the PDF_STORAGE_* env vars required for the s3/r2
 * drivers. `driverEnvVarName` only affects error-message wording — pass
 * "IMAGE_STORAGE_DRIVER" when a caller reuses these same PDF_STORAGE_*
 * credentials for image asset storage (see ../images/image-asset-storage.ts)
 * so the error names the var the caller actually set.
 */
export function readCloudConfig(
  driver: 's3' | 'r2',
  env: NodeJS.ProcessEnv,
  driverEnvVarName = 'PDF_STORAGE_DRIVER',
): CloudPdfStorageConfig {
  const missing: string[] = CLOUD_REQUIRED_VARS.filter((key) => !env[key]);
  const endpoint = env['PDF_STORAGE_ENDPOINT'];
  // R2 has no default endpoint the SDK can infer, unlike S3.
  if (driver === 'r2' && !endpoint) missing.push('PDF_STORAGE_ENDPOINT');
  if (missing.length > 0) {
    throw new Error(
      `${driverEnvVarName} "${driver}" requires the following environment variable(s): ${missing.join(', ')}`,
    );
  }
  const forcePathStyleRaw = env['PDF_STORAGE_FORCE_PATH_STYLE'];
  const timeout = env['STORAGE_OPERATION_TIMEOUT_MS'];
  const operationTimeoutMs = Number(timeout ?? DEFAULT_STORAGE_OPERATION_TIMEOUT_MS);
  if (
    !Number.isInteger(operationTimeoutMs) ||
    operationTimeoutMs < 1 ||
    operationTimeoutMs > 2_147_483_647
  ) {
    throw new Error(
      'STORAGE_OPERATION_TIMEOUT_MS must be a positive integer no greater than 2147483647.',
    );
  }
  return {
    driver,
    bucket: env['PDF_STORAGE_BUCKET']!,
    region: env['PDF_STORAGE_REGION']!,
    ...(timeout !== undefined && { operationTimeoutMs }),
    ...(endpoint ? { endpoint } : {}),
    accessKeyId: env['PDF_STORAGE_ACCESS_KEY_ID']!,
    secretAccessKey: env['PDF_STORAGE_SECRET_ACCESS_KEY']!,
    forcePathStyle: forcePathStyleRaw ? forcePathStyleRaw === 'true' : Boolean(endpoint),
  };
}

/**
 * Refuses to let the standalone generation-worker process (`apps/api/src/worker.ts`)
 * boot in production with `PDF_STORAGE_DRIVER=local`. The worker and the API
 * run as separate containers/processes on every recommended deploy target
 * (see `docs/deployment-readiness.md`), so a PDF `LocalPdfStorage` writes to
 * the worker's own filesystem is invisible to the API's — generation reports
 * `complete` (the write succeeded, locally), but every subsequent
 * preview/download request 404s with "PDF file not found in storage" because
 * the API's container never had the file. Call this before booting the
 * worker's Nest application context so the failure is a clear, immediate
 * boot error instead of a silent per-book 404 discovered later.
 */
export function assertPdfStorageSupportsWorker(env: NodeJS.ProcessEnv = process.env): void {
  const driver = env['PDF_STORAGE_DRIVER'] ?? 'local';
  if (env['NODE_ENV'] === 'production' && driver === 'local') {
    throw new Error(
      'PDF_STORAGE_DRIVER=local cannot be used by the generation worker in production: ' +
        'the worker and the API run as separate processes/containers on every recommended ' +
        'deploy target, so a PDF the worker saves to its own local filesystem is never visible ' +
        'to the API, and every preview/download request will 404. Set PDF_STORAGE_DRIVER=s3 or ' +
        '=r2 (plus PDF_STORAGE_BUCKET, PDF_STORAGE_REGION, PDF_STORAGE_ACCESS_KEY_ID, ' +
        'PDF_STORAGE_SECRET_ACCESS_KEY, and PDF_STORAGE_ENDPOINT for r2) on both the api and ' +
        'worker services — see docs/deployment-readiness.md.',
    );
  }
}

/**
 * Returns the configured PdfStorage implementation.
 * Supported drivers: local (default), s3, r2.
 */
export function createPdfStorage(
  driver = 'local',
  env: NodeJS.ProcessEnv = process.env,
): PdfStorage {
  if (driver === 'local') return new LocalPdfStorage();
  if (driver === 's3' || driver === 'r2') {
    return new CloudPdfStorage(readCloudConfig(driver, env));
  }
  throw new Error(
    `PDF_STORAGE_DRIVER "${driver}" is not implemented yet. Supported drivers: local, s3, r2`,
  );
}
