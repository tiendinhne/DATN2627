"use client";

import { AlertCircle, Check, Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { requestPasswordReset } from "../services/auth.service";

export function ForgotPasswordForm({
  onNavigate,
}: {
  onNavigate?: (page: string) => void;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const handleLogin = () => {
    if (onNavigate) {
      onNavigate("login");
    } else {
      router.push("/login");
    }
  };

  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        setError("");
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          setError("Email không hợp lệ");
          return;
        }
        setLoading(true);
        try {
          await requestPasswordReset(email);
          setSent(true);
        } catch (err) {
          setError(err instanceof Error ? err.message : "Không thể gửi email khôi phục");
        } finally {
          setLoading(false);
        }
      }}
      className={`auth-form forgot-form${sent ? " submitted" : ""}`}
    >
      <div className="forgot-icon">
        <Mail size={25} />
      </div>
      <p className="eyebrow">KHÔI PHỤC TÀI KHOẢN</p>
      <h1>Quên mật khẩu?</h1>
      <p>
        Nhập email đã đăng ký. Chúng tôi sẽ gửi cho bạn liên kết đặt lại mật khẩu.
      </p>
      {error && (
          <div
            role="alert"
            className="mb-4 flex items-center gap-2 rounded-md bg-red-50 px-3 py-2"
          >
            <AlertCircle size={16} className="shrink-0 text-red-500" />
            <p className="text-xs font-medium text-red-700">{error}</p>
          </div>
        )}
      <div className="forgot-fields">
        <label>
          Địa chỉ email
          <input
            type="email"
            placeholder="an.nguyen@example.com"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <button className="button primary large w-full" type="submit" disabled={loading}>
          {loading ? "Đang gửi..." : "Gửi liên kết khôi phục"}
        </button>
      </div>
      <div className="forgot-success">
        <span>
          <Check size={20} />
        </span>
        <div>
          <strong>Kiểm tra hộp thư của bạn</strong>
          <p>
            Liên kết khôi phục đã được gửi. Liên kết có hiệu lực trong 15 phút.
          </p>
        </div>
      </div>
      <p className="register-link">
        Đã nhớ mật khẩu?{" "}
        <button type="button" onClick={handleLogin}>
          Đăng nhập
        </button>
      </p>
    </form>
  );
}

export default ForgotPasswordForm;
