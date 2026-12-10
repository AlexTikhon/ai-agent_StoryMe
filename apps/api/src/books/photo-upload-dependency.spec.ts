import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

it('resolves the patched Multer from the Nest upload interceptor and API', () => {
  const apiRequire = createRequire(import.meta.url);
  const interceptorRequire = createRequire(
    apiRequire.resolve('@nestjs/platform-express/multer/interceptors/file.interceptor'),
  );

  expect(interceptorRequire('multer/package.json').version).toBe('2.5.0');
  expect(interceptorRequire.resolve('multer')).toBe(apiRequire.resolve('multer'));
});
