"use client";

import {
  AlertCircle,
  ArrowRight,
  Check,
  CircleCheck,
  CircleX,
  KeyRound,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  resetPassword,
  validatePasswordResetToken,
} from "../services/auth.service";

type PageState = "checking" | "valid" | "expired" | "error" | "done";

export function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [pageState, setPageState] = useState<PageState>("checking");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    let expiryTimer: number | undefined;
    if (!token) {
      setPageState("expired");
      return () => {
        active = false;
      };
    }

    validatePasswordResetToken(token)
      .then(({ valid, expiresAt }) => {
        if (!active) return;
        const remainingMs = expiresAt ? new Date(expiresAt).getTime() - Date.now() : 0;
        if (!valid || remainingMs <= 0) {
          setPageState("expired");
          return;
        }
        setPageState("valid");
        expiryTimer = window.setTimeout(() => setPageState("expired"), remainingMs);
      })
      .catch(() => {
        if (active) setPageState("error");
      });

    return () => {
      active = false;
      if (expiryTimer) window.clearTimeout(expiryTimer);
    };
  }, [token, retryCount]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");

    if (password.length < 6) {
      setError("Mật khẩu phải có ít nhất 6 ký tự");
      return;
    }
    if (password !== confirmPassword) {
      setError("Mật khẩu xác nhận không khớp");
      return;
    }

    setIsSubmitting(true);
    try {
      await resetPassword(token, password);
      setPageState("done");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Không thể đặt lại mật khẩu";
      if (message.includes("Liên kết khôi phục")) {
        setPageState("expired");
      } else {
        setError(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const retryValidation = () => {
    setPageState("checking");
    setRetryCount((count) => count + 1);
  };

  if (pageState === "checking") {
    return (
      <section className="auth-form reset-password-form" aria-live="polite">
        <div className="reset-password-status-icon is-checking">
          <LoaderCircle size={25} className="animate-spin" />
        </div>
        <p className="eyebrow">BẢO MẬT TÀI KHOẢN</p>
        <h1>Đang xác minh liên kết</h1>
        <p>Vui lòng đợi trong giây lát.</p>
      </section>
    );
  }

  if (pageState === "expired") {
    return (
      <section className="auth-form reset-password-form">
        <div className="reset-password-status-icon is-expired">
          <CircleX size={25} />
        </div>
        <p className="eyebrow">BẢO MẬT TÀI KHOẢN</p>
        <h1>Liên kết không còn hiệu lực</h1>
        <p>
          Liên kết đã hết hạn hoặc đã được sử dụng. Hãy yêu cầu một liên kết mới
          để tiếp tục.
        </p>
        <Link className="button primary large w-full reset-password-action" href="/forgot-password">
          Gửi liên kết mới <ArrowRight size={17} />
        </Link>
        <Link className="reset-password-secondary" href="/login">
          Quay lại đăng nhập
        </Link>
      </section>
    );
  }

  if (pageState === "error") {
    return (
      <section className="auth-form reset-password-form">
        <div className="reset-password-status-icon is-expired">
          <AlertCircle size={25} />
        </div>
        <p className="eyebrow">BẢO MẬT TÀI KHOẢN</p>
        <h1>Chưa thể xác minh liên kết</h1>
        <p>Đã xảy ra lỗi kết nối. Hãy thử xác minh lại.</p>
        <button className="button primary large w-full" type="button" onClick={retryValidation}>
          Thử lại
        </button>
      </section>
    );
  }

  if (pageState === "done") {
    return (
      <section className="auth-form reset-password-form">
        <div className="reset-password-status-icon is-success">
          <CircleCheck size={25} />
        </div>
        <p className="eyebrow">BẢO MẬT TÀI KHOẢN</p>
        <h1>Mật khẩu đã được cập nhật</h1>
        <p>Mật khẩu mới đã sẵn sàng. Đăng nhập lại để tiếp tục sử dụng RusSra.</p>
        <button
          className="button primary large w-full"
          type="button"
          onClick={() => router.push("/login")}
        >
          Đến trang đăng nhập <ArrowRight size={17} />
        </button>
      </section>
    );
  }

  return (
    <section className="auth-form reset-password-form">
      <div className="reset-password-status-icon is-valid">
        <ShieldCheck size={25} />
      </div>
      <p className="eyebrow">BẢO MẬT TÀI KHOẢN</p>
      <h1>Tạo mật khẩu mới</h1>
      <p>Chọn mật khẩu mạnh mà bạn chưa sử dụng cho tài khoản RusSra.</p>
      <form className="reset-password-fields" onSubmit={handleSubmit}>
        <label>
          Mật khẩu mới
          <span className="reset-password-input">
            <KeyRound size={17} />
            <input
              type="password"
              autoComplete="new-password"
              minLength={6}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </span>
        </label>
        <label>
          Xác nhận mật khẩu
          <span className="reset-password-input">
            <Check size={17} />
            <input
              type="password"
              autoComplete="new-password"
              minLength={6}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </span>
        </label>
        <p className="reset-password-hint">Mật khẩu cần có ít nhất 6 ký tự.</p>
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-md bg-red-50 px-3 py-2"
          >
            <AlertCircle size={16} className="shrink-0 text-red-500" />
            <p className="text-xs font-medium text-red-700">{error}</p>
          </div>
        )}
        <button
          className="button primary large w-full reset-password-action"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
          {!isSubmitting && <ArrowRight size={17} />}
        </button>
      </form>
    </section>
  );
}
