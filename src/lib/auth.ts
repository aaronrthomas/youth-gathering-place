/**
 * Admin Authentication Server Functions
 *
 * Verification, password hashing (scrypt), rate limiting, security logging,
 * and HttpOnly SameSite=Strict cookie issuance all happen strictly on the server.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const AuthInput = z.object({
  password: z.string().min(1, "Password is required").max(128),
});

export type AdminAuthResult =
  | { ok: true }
  | { ok: false; error: string; retryAfterSec?: number | undefined };

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes

export const verifyAdminPassword = createServerFn({ method: "POST" })
  .validator((d: unknown) => {
    const parsed = AuthInput.safeParse(d);
    if (!parsed.success) {
      throw new Error("Invalid login input");
    }
    return parsed.data;
  })
  .handler(async ({ data }): Promise<AdminAuthResult> => {
    const {
      checkBucketRateLimit,
      incrementBucket,
      issueAdminSessionCookie,
      logSecurityEvent,
      resetBucket,
      verifyConfiguredAdminPassword,
    } = await import("./session.server");

    const rl = checkBucketRateLimit(
      "admin_login",
      LOGIN_MAX_ATTEMPTS,
      LOGIN_WINDOW_MS,
      LOGIN_LOCKOUT_MS,
    );

    if (!rl.allowed) {
      logSecurityEvent("warn", "auth_rate_limited");
      const retryAfterSec = rl.retryAfterSec ?? 900;
      return {
        ok: false,
        error: `Too many failed attempts. Please wait ${retryAfterSec} seconds and try again.`,
        retryAfterSec,
      };
    }

    const check = verifyConfiguredAdminPassword(data.password);
    if (!check.configured) {
      logSecurityEvent("error", "auth_not_configured");
      return {
        ok: false,
        error: "Authentication is temporarily unavailable. Contact the site administrator.",
      };
    }

    if (!check.valid) {
      incrementBucket("admin_login", LOGIN_WINDOW_MS);
      logSecurityEvent("warn", "auth_failed_login");
      return { ok: false, error: "Invalid credentials." };
    }

    const cookieIssued = issueAdminSessionCookie();
    if (!cookieIssued) {
      return {
        ok: false,
        error: "Session configuration error. Contact the site administrator.",
      };
    }

    resetBucket("admin_login");
    logSecurityEvent("info", "auth_login_success");
    return { ok: true };
  });

export const getAdminSessionServerFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ authenticated: boolean }> => {
    const { verifyAdminSessionCookie } = await import("./session.server");
    const session = verifyAdminSessionCookie();
    return { authenticated: session !== null };
  },
);

export const logoutAdminServerFn = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ ok: true }> => {
    const { clearAdminSessionCookie, logSecurityEvent } = await import(
      "./session.server"
    );
    clearAdminSessionCookie();
    logSecurityEvent("info", "auth_logout");
    return { ok: true };
  },
);
