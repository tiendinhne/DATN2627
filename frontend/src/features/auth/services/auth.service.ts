const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export async function register(data: { email: string; username: string; password: string }) {
  const res = await fetch(`${API_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error((await res.json()).message || 'Đăng ký thất bại');
  return res.json(); // { accessToken, user }
}

export async function login(data: { identifier: string; password: string }) {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error((await res.json()).message || 'Sai tài khoản hoặc mật khẩu');
  return res.json(); // { accessToken, user }
}

// Nút "Đăng nhập với Google" chỉ cần redirect thẳng sang backend, không cần fetch
export function loginWithGoogle() {
  window.location.href = `${API_URL}/auth/google`;
}

export async function getCurrentUser(token: string) {
  const res = await fetch(`${API_URL}/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Chưa đăng nhập hoặc token hết hạn');
  return res.json();
}

export async function requestPasswordReset(email: string) {
  const res = await fetch(`${API_URL}/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || 'Không thể gửi email khôi phục');
  }
  return res.json();
}

export async function resetPassword(token: string, newPassword: string) {
  const res = await fetch(`${API_URL}/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, newPassword }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || 'Không thể đặt lại mật khẩu');
  }
}

export async function validatePasswordResetToken(
  token: string,
): Promise<{ valid: boolean; expiresAt: string | null }> {
  const res = await fetch(`${API_URL}/auth/validate-reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || 'Không thể xác minh liên kết');
  }
  return res.json();
}
