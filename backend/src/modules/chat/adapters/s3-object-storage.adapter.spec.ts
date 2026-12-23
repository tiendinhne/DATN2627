import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { S3ObjectStorageAdapter } from './s3-object-storage.adapter.js';

// Ký presigned URL chạy hoàn toàn offline (không gọi S3) → dùng credential giả để đọc
// Content-Disposition trong query của link
const ENV_KEYS = ['AWS_REGION', 'S3_BUCKET', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'] as const;
const saved: Record<string, string | undefined> = {};

beforeAll(() => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  Object.assign(process.env, {
    AWS_REGION: 'ap-southeast-1',
    S3_BUCKET: 'test-bucket',
    AWS_ACCESS_KEY_ID: 'test-key',
    AWS_SECRET_ACCESS_KEY: 'test-secret',
  });
});

afterAll(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

async function disposition(input: { mimeType: string; download?: boolean }) {
  const adapter = new S3ObjectStorageAdapter();
  const url = await adapter.createDownloadUrl({
    key: 'chat/room/key',
    fileName: 'file name.png',
    ...input,
  });
  adapter.onModuleDestroy();
  return new URL(url).searchParams.get('response-content-disposition') ?? '';
}

describe('S3ObjectStorageAdapter.createDownloadUrl', () => {
  it('ảnh mặc định inline (để hiện xem trước)', async () => {
    expect(await disposition({ mimeType: 'image/png' })).toMatch(/^inline;/);
  });

  it('ảnh với download = true thì attachment → trình duyệt tải luôn', async () => {
    expect(await disposition({ mimeType: 'image/png', download: true })).toMatch(
      /^attachment; filename\*=UTF-8''file%20name\.png$/,
    );
  });

  it('file không phải ảnh luôn attachment', async () => {
    expect(await disposition({ mimeType: 'application/pdf' })).toMatch(/^attachment;/);
  });
});
