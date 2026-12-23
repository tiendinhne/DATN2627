import { afterEach, describe, expect, it, vi } from 'vitest';
import { S3ObjectStorageAdapter } from './s3-object-storage.adapter.js';

// Ký URL chạy hoàn toàn trên máy (không gọi mạng) → env + credentials giả là đủ
function build() {
  vi.stubEnv('AWS_REGION', 'ap-southeast-2');
  vi.stubEnv('S3_BUCKET', 'test-bucket');
  vi.stubEnv('AWS_ACCESS_KEY_ID', 'AKIATESTKEY');
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test-secret');
  return new S3ObjectStorageAdapter();
}

// Đọc header Content-Disposition mà S3 sẽ trả (tham số response-content-disposition của URL đã ký)
async function dispositionOf(mimeType: string, fileName: string) {
  const url = await build().createDownloadUrl({ key: 'chat/a', mimeType, fileName });
  return new URL(url).searchParams.get('response-content-disposition');
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('S3ObjectStorageAdapter.createDownloadUrl', () => {
  // URL S3 khác origin với trang → trình duyệt bỏ qua thuộc tính download của <a>; ảnh ký inline thì tab
  // chuyển sang xem ảnh (bị văng khỏi cuộc họp). Ký attachment: nút tải tải file, <img> vẫn hiển thị
  // (đo bằng Chrome thật 2026-12-23)
  it('ảnh và file khác → luôn attachment, giữ tên file UTF-8', async () => {
    for (const [mimeType, fileName] of [
      ['image/png', 'ảnh lớp.png'],
      ['application/pdf', 'bài tập.pdf'],
    ]) {
      expect(await dispositionOf(mimeType, fileName)).toBe(
        `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      );
    }
  });
});
