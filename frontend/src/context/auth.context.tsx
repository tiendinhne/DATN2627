'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { completeAvatarUpload, createAvatarUpload } from '@/services/user.service';
import { API_BASE_URL as API_URL } from '@/services/api';

export interface User {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
}

// Kết quả đăng ký. activationRequired: chưa có phiên, phải mở link trong email rồi đăng nhập.
// emailSent false: backend chưa gửi được email (đăng nhập lại để gửi lại)
export interface RegisterResult {
  activationRequired?: boolean;
  emailSent?: boolean;
}

export interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  // true sau khi người dùng tự bấm đăng xuất → guard đưa về trang chủ thay vì /login
  loggedOut: boolean;
  updateDisplayName: (displayName: string) => Promise<void>;
  updateAvatar: (file: File) => Promise<void>;
  login: (identifier: string, password: string, activationToken?: string) => Promise<void>;
  register: (email: string, username: string, displayName: string, password: string) => Promise<RegisterResult>;
  logout: () => Promise<void>;
  loginWithGoogle: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Làm mới access token trước khi hết hạn 60 giây
const REFRESH_BEFORE_MS = 60_000;

// Thời điểm hết hạn (ms) đọc từ payload của JWT — chỉ để hẹn giờ làm mới, không dùng để xác thực
function tokenExpiresAt(token: string): number {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return payload.exp * 1000;
  } catch {
    return 0;
  }
}

type Session = { accessToken: string; user: User };

// Lỗi tạm thời (mạng, 5xx khi backend đang rút / LB chưa bỏ instance) → chờ rồi thử lại
const REFRESH_RETRY_MS = 2_000;
// Lúc tải trang: thử thêm 1 lần rồi mới coi như chưa đăng nhập (spinner tối đa thêm ~2 s)
const INITIAL_REFRESH_ATTEMPTS = 2;

// Đổi cookie refresh lấy access token mới.
// 4xx (401: không có cookie, hết hạn, bị thu hồi) → null = phiên không còn hợp lệ.
// Lỗi mạng / 5xx → ném lỗi: phiên có thể vẫn hợp lệ, KHÔNG được coi là đăng xuất.
async function requestRefresh(): Promise<Session | null> {
  const res = await fetch(`${API_URL}/auth/refresh`, { method: 'POST', credentials: 'include' });
  if (res.status >= 500) throw new Error(`Refresh lỗi tạm thời ${res.status}`);
  return res.ok ? await res.json() : null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Access token (15 phút) chỉ giữ trong memory (ADR-023, PROJECT_CONTEXT §5), không localStorage.
// Refresh token nằm trong cookie httpOnly do backend đặt → mọi request auth phải gửi kèm cookie.
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loggedOut, setLoggedOut] = useState(false);

  // Áp kết quả làm mới vào state; null → coi như chưa đăng nhập
  const applySession = useCallback((session: Session | null) => {
    setToken(session?.accessToken ?? null);
    setUser(session?.user ?? null);
  }, []);

  const updateDisplayName = async (displayName: string) => {
    if (!token) {
      throw new Error('Phiên đăng nhập không hợp lệ');
    }

    const response = await fetch(`${API_URL}/auth/me`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      credentials: 'include',
      body: JSON.stringify({ displayName }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      const message = Array.isArray(error.message) ? error.message.join(', ') : error.message;
      throw new Error(message || 'Không thể cập nhật tên hiển thị');
    }

    const updatedUser: User = await response.json();
    setUser(updatedUser);
  };

  const updateAvatar = async (file: File) => {
    if (!token) throw new Error('Phiên đăng nhập không hợp lệ');

    const created = await createAvatarUpload(token, {
      originalName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    });
    let uploadResponse: Response;
    try {
      uploadResponse = await fetch(created.upload.url, {
        method: created.upload.method,
        headers: created.upload.headers,
        body: file,
      });
    } catch {
      throw new Error(
        'Không kết nối được máy chủ lưu ảnh. Kiểm tra CORS S3 cho origin hiện tại và cho phép PUT.',
      );
    }
    if (!uploadResponse.ok) {
      throw new Error(`Không tải được ảnh lên máy chủ (S3 ${uploadResponse.status})`);
    }

    const updatedUser = await completeAvatarUpload(token, created.fileId);
    setUser(updatedUser);
  };

  // Mỗi lần tải trang (kể cả F5) lấy access token từ cookie refresh.
  // Dev Strict Mode gọi 2 lần cùng một cookie → backend cho lần sau đi qua nhờ ân hạn 10 giây.
  // Lỗi tạm thời thì thử lại (vẫn hiện spinner) thay vì đẩy ngay về /login.
  useEffect(() => {
    const restore = async () => {
      for (let attempt = 1; attempt <= INITIAL_REFRESH_ATTEMPTS; attempt++) {
        try {
          return await requestRefresh();
        } catch {
          if (attempt < INITIAL_REFRESH_ATTEMPTS) await sleep(REFRESH_RETRY_MS);
        }
      }
      return null; // backend vẫn không trả lời → coi như chưa đăng nhập
    };
    restore()
      .then(applySession)
      .finally(() => setIsLoading(false));
  }, [applySession]);

  // Hẹn giờ làm mới trước khi hết hạn. Khi tab được mở lại thì kiểm ngay
  useEffect(() => {
    if (!token) return;
    const expiresAt = tokenExpiresAt(token);
    if (!expiresAt) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    // Lỗi tạm thời → giữ token hiện tại (còn ~60 s) và thử lại; chỉ 4xx mới xoá phiên
    const refresh = () =>
      requestRefresh()
        // Effect đã dọn (logout đặt token = null) → bỏ kết quả về muộn, không khôi phục phiên đã đăng xuất
        .then((session) => {
          if (!stopped) applySession(session);
        })
        .catch(() => {
          clearTimeout(timer); // chỉ giữ 1 hẹn giờ thử lại (refresh có thể chạy song song từ visibilitychange)
          if (!stopped) timer = setTimeout(refresh, REFRESH_RETRY_MS);
        });
    timer = setTimeout(refresh, Math.max(expiresAt - Date.now() - REFRESH_BEFORE_MS, 0));
    const onVisible = () => {
      if (document.visibilityState === 'visible' && expiresAt - Date.now() < REFRESH_BEFORE_MS) refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [token, applySession]);

  const login = async (identifier: string, password: string, activationToken?: string) => {
    const res = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include', // nhận cookie refresh
      body: JSON.stringify({ identifier, password, activationToken }), // undefined → JSON bỏ qua field
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      const message = Array.isArray(error.message) ? error.message.join(', ') : error.message;
      throw new Error(message || 'Sai tài khoản hoặc mật khẩu');
    }
    const { accessToken, user } = await res.json();
    setToken(accessToken);
    setUser(user);
    setLoggedOut(false);
  };

  const register = async (
    email: string,
    username: string,
    displayName: string,
    password: string,
  ): Promise<RegisterResult> => {
    const res = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include', // nhận cookie refresh
      body: JSON.stringify({ email, username, displayName, password }),
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      const message = Array.isArray(error.message) ? error.message.join(', ') : error.message;
      throw new Error(message || 'Đăng ký thất bại');
    }
    const { activationRequired, emailSent, accessToken, user } = await res.json();
    if (activationRequired) return { activationRequired, emailSent };
    setToken(accessToken);
    setUser(user);
    setLoggedOut(false);
    return {};
  };

  // Backend thu hồi refresh token + xoá cookie (JS không xoá được cookie httpOnly).
  // Lỗi mạng vẫn đăng xuất phía trình duyệt.
  const logout = async () => {
    await fetch(`${API_URL}/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {});
    setLoggedOut(true);
    setToken(null);
    setUser(null);
  };

  const loginWithGoogle = () => {
    window.location.href = `${API_URL}/auth/google`;
  };

  return (
    <AuthContext.Provider
      value={{ user, token, isLoading, loggedOut, updateDisplayName, updateAvatar, login, register, logout, loginWithGoogle }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
