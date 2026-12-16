"use client";

import React, { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ThemeProvider } from "@/context/ThemeContext";
import { AuthProvider, useAuth } from "@/context/auth.context";

function AuthRouteGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { token, isLoading } = useAuth();
  const protectedRoots = ["/dashboard", "/rooms", "/meetings", "/profile", "/settings", "/join"];
  const requiresAuth = protectedRoots.some(
    (root) => pathname === root || pathname.startsWith(`${root}/`),
  );

  useEffect(() => {
    if (requiresAuth && !isLoading && !token) {
      const returnUrl = pathname.startsWith("/join/")
        ? `?returnUrl=${encodeURIComponent(pathname)}`
        : "";
      router.replace(`/login${returnUrl}`);
    }
  }, [isLoading, pathname, requiresAuth, router, token]);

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