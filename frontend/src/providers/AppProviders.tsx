"use client";

import React, { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ThemeProvider } from "@/context/ThemeContext";
import { AuthProvider, useAuth } from "@/context/auth.context";

function AuthRouteGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { token, isLoading, loggedOut } = useAuth();
  const protectedRoots = ["/dashboard", "/rooms", "/meetings", "/profile", "/settings", "/join", "/support"];
  const requiresAuth = protectedRoots.some(
    (root) => pathname === root || pathname.startsWith(`${root}/`),
  );

  useEffect(() => {
    if (requiresAuth && !isLoading && !token) {
      // Tự bấm đăng xuất → về trang chủ
      if (loggedOut) {
        router.replace("/");
        return;
      }
      // Chưa đăng nhập → /login, đăng nhập xong quay lại đúng trang đang mở (kể cả query, vd ?roomId=)
      const returnUrl = encodeURIComponent(pathname + window.location.search);
      router.replace(`/login?returnUrl=${returnUrl}`);
    }
  }, [isLoading, loggedOut, pathname, requiresAuth, router, token]);

  if (!requiresAuth) return children;
  if (isLoading || !token) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
      </div>
    );
  }

  return children;
}

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AuthRouteGuard>{children}</AuthRouteGuard>
      </AuthProvider>
    </ThemeProvider>
  );
}