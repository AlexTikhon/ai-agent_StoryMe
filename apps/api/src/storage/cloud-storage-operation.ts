import { addAbortSignal, Readable } from 'node:stream';
import {
  GenerationControlError,
  ProviderCancellationError,
  throwIfAborted,
} from '../common/provider-execution';

export const DEFAULT_STORAGE_OPERATION_TIMEOUT_MS = 30_000;

/** Time-bounds an SDK call and any response consumption performed by the caller. */
export async function cloudStorageOperation<T>(
  timeoutMs: number,
  runSignal: AbortSignal | undefined,
  execute: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  throwIfAborted(runSignal);
  const deadline = new AbortController();
  const signal = runSignal ? AbortSignal.any([runSignal, deadline.signal]) : deadline.signal;
  const timer = setTimeout(() => {
    deadline.abort(
      new GenerationControlError('storage_failure', 'Object storage operation timed out.'),
    );
  }, timeoutMs);

  let onAbort!: () => void;
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () =>
      reject(runSignal?.aborted ? new ProviderCancellationError(runSignal.reason) : signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([
      aborted,
      Promise.resolve().then(() => {
        throwIfAborted(runSignal);
        return execute(signal);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

/** The Node SDK returns a Readable, which must be destroyed even after headers arrived. */
export async function cloudBodyToBuffer(body: unknown, signal: AbortSignal): Promise<Buffer> {
  if (body instanceof Readable) addAbortSignal(signal, body);
  const withByteArray = body as { transformToByteArray?: () => Promise<Uint8Array> };
  if (typeof withByteArray.transformToByteArray === 'function') {
    return Buffer.from(await withByteArray.transformToByteArray());
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Buffer | Uint8Array>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
