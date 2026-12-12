import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import type { PasswordResetMailPort } from '../ports/password-reset-mail.port.js';

@Injectable()
export class SmtpPasswordResetMailAdapter implements PasswordResetMailPort {
  constructor(private config: ConfigService) {}

  async sendResetLink(email: string, token: string): Promise<void> {
    const host = this.config.get<string>('SMTP_HOST');
    const port = Number(this.config.get<string>('SMTP_PORT') || 587);
    const user = this.config.get<string>('SMTP_USER');
    const pass = this.config.get<string>('SMTP_PASS');
    const from = this.config.get<string>('SMTP_FROM') || user;
    const frontendUrl = (this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000')
      .split(',')[0]
      .replace(/\/$/, '');

    if (!host || !user || !pass || !from) {
      throw new Error('SMTP chưa được cấu hình');
    }

    const transport = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
    });
    await transport.sendMail({
      from: { name: 'RusSra Services', address: from },
      to: email,
      subject: 'Đặt lại mật khẩu RusSra',
      text: `Xin chào,\n\nChúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản RusSra của bạn.\n\nĐặt lại mật khẩu tại đây: ${frontendUrl}/reset-password?token=${token}\n\nLiên kết có hiệu lực trong 15 phút. Nếu bạn không yêu cầu thay đổi này, hãy bỏ qua email.\n\nRusSra Services`,
      html: `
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
    });
  }
}
