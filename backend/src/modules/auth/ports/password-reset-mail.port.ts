export interface PasswordResetMailPort {
  // false = môi trường chưa cấu hình gửi email → đăng ký xong dùng được ngay, không cần kích hoạt
  isConfigured(): boolean;
  sendResetLink(email: string, token: string): Promise<void>;
  sendActivationLink(email: string, token: string): Promise<void>;
}

export const PASSWORD_RESET_MAIL = 'PASSWORD_RESET_MAIL';
