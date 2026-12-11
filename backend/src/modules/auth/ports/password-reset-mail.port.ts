export interface PasswordResetMailPort {
  sendResetLink(email: string, token: string): Promise<void>;
}

export const PASSWORD_RESET_MAIL = 'PASSWORD_RESET_MAIL';
