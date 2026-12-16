import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PasswordResetMailPort } from '../ports/password-reset-mail.port.js';

@Injectable()
export class BrevoPasswordResetMailAdapter implements PasswordResetMailPort {
  constructor(private config: ConfigService) {}

  async sendResetLink(email: string, token: string): Promise<void> {
    const apiKey = this.config.get<string>('BREVO_API_KEY');
    const from = this.config.get<string>('BREVO_SENDER_EMAIL');
    const frontendUrl = (this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000')
      .split(',')[0]
      .replace(/\/$/, '');

    if (!apiKey || !from) {
      throw new Error('Brevo chưa được cấu hình: cần BREVO_API_KEY và BREVO_SENDER_EMAIL');
    }

    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'RusSra Services', email: from },
        to: [{ email }],
        subject: 'Đặt lại mật khẩu RusSra',
        htmlContent: `
        <div style="margin:0;padding:32px 16px;background:#f4f6fb;font-family:Arial,sans-serif;color:#20283a">
          <div style="max-width:480px;margin:0 auto;padding:32px;background:#fff;border:1px solid #e8ebf2;border-radius:12px">
            <p style="margin:0 0 8px;color:#5968df;font-size:13px;font-weight:700;letter-spacing:1px">RUSSRA</p>
            <h1 style="margin:0 0 16px;font-size:22px">Đặt lại mật khẩu</h1>
            <p style="margin:0 0 24px;color:#596174;font-size:15px;line-height:1.6">Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản RusSra của bạn.</p>
            <p style="margin:0 0 24px">
              <a href="${frontendUrl}/reset-password?token=${token}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#5968df;color:#fff;text-decoration:none;font-size:14px;font-weight:700">Đặt lại mật khẩu</a>
            </p>
            <p style="margin:0 0 12px;color:#596174;font-size:13px;line-height:1.6">Liên kết có hiệu lực trong <strong>15 phút</strong>.</p>
            <p style="margin:0;color:#7a8293;font-size:13px;line-height:1.6">Nếu bạn không yêu cầu thay đổi này, hãy bỏ qua email.</p>
          </div>
          <p style="margin:16px auto 0;text-align:center;color:#8a91a0;font-size:12px">RusSra Services</p>
        </div>
      `,
      }),
    });

    if (!response.ok) {
      throw new Error(`Brevo gửi email reset password thất bại: HTTP ${response.status}`);
    }
  }
}
