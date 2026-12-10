import { PassThrough } from 'node:stream';
import { S3Client } from '@aws-sdk/client-s3';
import { afterEach, expect, it, vi } from 'vitest';
import { CloudImageAssetStorage } from '../images/image-asset-storage';
import { CloudPdfStorage, type CloudPdfStorageConfig } from '../pdf/pdf-storage';
import { claimNamespace } from '../agent/generation-artifact-namespace';

const config: CloudPdfStorageConfig = {
  driver: 's3',
  bucket: 'fixture',
  region: 'us-east-1',
  endpoint: 'http://127.0.0.1:1',
  accessKeyId: 'fixture',
  secretAccessKey: 'fixture',
  operationTimeoutMs: 100,
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each(['read', 'response body', 'write'])(
  'bounds a stalled object storage %s with the configured deadline',
  async (operation) => {
    vi.useFakeTimers();
    const body = new PassThrough();
    body.write(Buffer.from('first chunk'));
    const send = vi
      .spyOn(S3Client.prototype, 'send')
      .mockImplementation(() =>
        operation === 'response body' ? Promise.resolve({ Body: body }) : new Promise(() => {}),
      );
    const result =
      operation === 'write'
        ? new CloudPdfStorage(config).saveClaimPreviewPdf(
            'book-1',
            claimNamespace('run-1', 1),
            Buffer.from('fixture'),
          )
        : new CloudImageAssetStorage(config).getImageAsset('book-1/photo');
    const finished = expect(result).rejects.toMatchObject({
      reason: 'storage_failure',
      message: 'Object storage operation timed out.',
    });

    await vi.advanceTimersByTimeAsync(99);
    expect(send.mock.calls[0]?.[1]).toMatchObject({ abortSignal: { aborted: false } });
    await vi.advanceTimersByTimeAsync(1);
    await finished;
    expect(send.mock.calls[0]?.[1]).toMatchObject({ abortSignal: { aborted: true } });
    expect(send).toHaveBeenCalledOnce();
    if (operation === 'response body') expect(body.destroyed).toBe(true);
    body.destroy();
  },
);
