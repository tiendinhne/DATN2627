import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrevoPasswordResetMailAdapter } from './brevo-password-reset-mail.adapter.js';

const configValues = {
  BREVO_API_KEY: 'test-api-key',
  BREVO_SENDER_EMAIL: 'no-reply@example.com',
  FRONTEND_URL: 'https://app.example.com/',
};

function build(status = 201, config = configValues) {
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }));
  vi.stubGlobal('fetch', fetchMock);
  const adapter = new BrevoPasswordResetMailAdapter(new ConfigService(config));
  return { adapter, fetchMock };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BrevoPasswordResetMailAdapter', () => {
  it('gửi email reset qua Brevo API với sender và reset link', async () => {
    const { adapter, fetchMock } = build();

    await adapter.sendResetLink('student@example.com', 'a'.repeat(64));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toEqual({
      accept: 'application/json',
      'api-key': 'test-api-key',
      'content-type': 'application/json',
    });

    const body = JSON.parse(String(init?.body));
    expect(body.sender).toEqual({ name: 'RusSra Services', email: 'no-reply@example.com' });
    expect(body.to).toEqual([{ email: 'student@example.com' }]);
    expect(body.subject).toBe('Đặt lại mật khẩu RusSra');
    expect(body.htmlContent).toContain(
      'https://app.example.com/reset-password?token=' + 'a'.repeat(64),
    );
  });

  it('gửi email kích hoạt với link mở trang đăng nhập', async () => {
    const { adapter, fetchMock } = build();

    await adapter.sendActivationLink('student@example.com', 'b'.repeat(64));

    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.to).toEqual([{ email: 'student@example.com' }]);
    expect(body.subject).toBe('Kích hoạt tài khoản RusSra');
    expect(body.htmlContent).toContain('https://app.example.com/login?activate=' + 'b'.repeat(64));
    expect(body.htmlContent).toContain('15 phút');
  });

  it('isConfigured: chỉ true khi có đủ API key và sender', () => {
    expect(build().adapter.isConfigured()).toBe(true);
    expect(build(201, { ...configValues, BREVO_API_KEY: '' }).adapter.isConfigured()).toBe(false);
    expect(build(201, { ...configValues, BREVO_SENDER_EMAIL: '' }).adapter.isConfigured()).toBe(false);
  });

  it('thiếu API key hoặc sender thì báo lỗi và không gọi API', async () => {
    const { adapter, fetchMock } = build(201, {
      BREVO_API_KEY: '',
      BREVO_SENDER_EMAIL: '',
    });

    await expect(adapter.sendResetLink('student@example.com', 'token')).rejects.toThrow(
      'BREVO_API_KEY và BREVO_SENDER_EMAIL',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Brevo từ chối request thì báo lỗi, không coi là gửi thành công', async () => {
    const { adapter } = build(401);

    await expect(adapter.sendResetLink('student@example.com', 'token')).rejects.toThrow(
      'HTTP 401',
    );
  });

  it('lỗi mạng được trả về cho caller', async () => {
    const { adapter, fetchMock } = build();
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));

    await expect(adapter.sendResetLink('student@example.com', 'token')).rejects.toThrow(
      'fetch failed',
    );
  });
});
