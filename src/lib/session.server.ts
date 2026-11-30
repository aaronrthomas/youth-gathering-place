/**
 * Server-only session, password verification, rate limiting, and security logging.
 *
 * Naming `*.server.ts` + runtime `node:crypto` isolates this module strictly
 * from client bundles.
 */

import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import {
  deleteCookie,
  getCookie,
  getRequestHeader,
  getRequestHost,
  getRequestIP,
  getRequestProtocol,
  setCookie,
} from "@tanstack/react-start/server";

const SESSION_COOKIE_NAME = "ys_admin_session";
const SESSION_TTL_SEC = 60 * 60 * 4; // 4 hours
const MIN_SECRET_LENGTH = 32;

// ─── Structured Security Logger (no PII or secrets) ───────────────────────────

function getClientIpRaw(): string {
  try {
    return (
      getRequestHeader("cf-connecting-ip") ??
      getRequestIP({ xForwardedFor: true }) ??
      "unknown"
    );
  } catch {
    return "unknown";
  }
}

function hashIdentifier(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 12);
}

export function logSecurityEvent(
  level: "info" | "warn" | "error",
  event: string,
  meta: Record<string, string | number | boolean> = {},
): void {
  const payload = JSON.stringify({
    ts: new Date().toISOString(),
    category: "security",
    event,
    ipHash: hashIdentifier(getClientIpRaw()),
    ...meta,
  });
  if (level === "error") {
    console.error(payload);
  } else if (level === "warn") {
    console.warn(payload);
  } else {
    console.info(payload);
  }
}

// ─── Password Hashing & Verification (scrypt + constant-time compare) ─────────

const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;

export function verifyConfiguredAdminPassword(candidate: string): {
  configured: boolean;
  valid: boolean;
} {
  const storedHash = (process.env["ADMIN_PASSWORD_HASH"] ?? "").trim();
  if (storedHash) {
    const parts = storedHash.split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") {
      logSecurityEvent("error", "auth_invalid_hash_format");
      return { configured: false, valid: false };
    }
    const salt = parts[1];
    const hashHex = parts[2];
    if (!salt || !hashHex) {
      return { configured: false, valid: false };
    }
    try {
      const expected = Buffer.from(hashHex, "hex");
      const actual = scryptSync(candidate, salt, expected.length, SCRYPT_PARAMS);
      if (expected.length !== actual.length) return { configured: true, valid: false };
      return { configured: true, valid: timingSafeEqual(actual, expected) };
    } catch {
      return { configured: false, valid: false };
    }
  }

  const plainConfigured = (process.env["ADMIN_PASSWORD"] ?? "").trim();
  if (!plainConfigured) {
    return { configured: false, valid: false };
  }

  // Derive fixed-length scrypt digests with an ephemeral per-check salt so
  // comparison executes in constant time with zero password length leakage.
  const salt = randomBytes(16).toString("hex");
  const expectedDigest = scryptSync(plainConfigured, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS);
  const candidateDigest = scryptSync(candidate, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS);
  return {
    configured: true,
    valid: timingSafeEqual(candidateDigest, expectedDigest),
  };
}

// ─── Signed HttpOnly Session Cookies ──────────────────────────────────────────

type SessionPayload = {
  sub: "admin";
  role: "admin";
  iat: number;
  exp: number;
  jti: string;
};

function getSessionSecret(): string | null {
  const secret = (process.env["SESSION_SECRET"] ?? "").trim();
  if (secret.length >= MIN_SECRET_LENGTH) {
    return secret;
  }
  return null;
}

function signPayload(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("base64url");
}

function shouldUseSecureCookie(): boolean {
  try {
    const proto = getRequestProtocol({ xForwardedProto: true });
    if (proto === "https") return true;
    const host = getRequestHost({ xForwardedHost: true }).toLowerCase();
    const isLocal =
      host.startsWith("localhost") ||
      host.startsWith("127.0.0.1") ||
      host.startsWith("[::1]");
    return !isLocal;
  } catch {
    return process.env["NODE_ENV"] === "production";
  }
}

export function issueAdminSessionCookie(): boolean {
  const secret = getSessionSecret();
  if (!secret) {
    logSecurityEvent("error", "session_secret_missing_or_short");
    return false;
  }

  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: "admin",
    role: "admin",
    iat: now,
    exp: now + SESSION_TTL_SEC,
    jti: randomBytes(16).toString("hex"),
  };

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(encoded, secret);
  const token = `${encoded}.${sig}`;

  setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: shouldUseSecureCookie(),
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_TTL_SEC,
  });

  return true;
}

export function clearAdminSessionCookie(): void {
  deleteCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: shouldUseSecureCookie(),
    sameSite: "strict",
    path: "/",
  });
}

export function verifyAdminSessionCookie(): SessionPayload | null {
  const secret = getSessionSecret();
  if (!secret) return null;

  const raw = getCookie(SESSION_COOKIE_NAME);
  if (!raw) return null;

  const dotIdx = raw.indexOf(".");
  if (dotIdx <= 0 || dotIdx >= raw.length - 1) return null;

  const encoded = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);

  const expectedSig = signPayload(encoded, secret);
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as Partial<SessionPayload>;
    const now = Math.floor(Date.now() / 1000);
    if (
      parsed.sub !== "admin" ||
      parsed.role !== "admin" ||
      typeof parsed.exp !== "number" ||
      typeof parsed.iat !== "number" ||
      parsed.exp <= now
    ) {
      return null;
    }
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}

export function requireAdminSession(resourceName: string): SessionPayload | null {
  const session = verifyAdminSessionCookie();
  if (!session) {
    logSecurityEvent("warn", "unauthorized_access_attempt", {
      resource: resourceName,
    });
    return null;
  }
  return session;
}

// ─── Bounded Rate Limiter ─────────────────────────────────────────────────────

type BucketRecord = {
  count: number;
  windowStart: number;
  lockedUntil: number;
};

const buckets = new Map<string, BucketRecord>();
const MAX_BUCKETS = 10_000;

function evictExpiredBuckets(now: number, windowMs: number) {
  if (buckets.size < MAX_BUCKETS) return;
  for (const [key, rec] of buckets.entries()) {
    if (now - rec.windowStart > windowMs && now > rec.lockedUntil) {
      buckets.delete(key);
    }
    if (buckets.size < MAX_BUCKETS * 0.8) break;
  }
  if (buckets.size >= MAX_BUCKETS) {
    buckets.clear();
  }
}

export function checkBucketRateLimit(
  namespace: string,
  maxAttempts: number,
  windowMs: number,
  lockoutMs: number,
): { allowed: boolean; retryAfterSec?: number | undefined } {
  const now = Date.now();
  evictExpiredBuckets(now, windowMs);

  const key = `${namespace}:${hashIdentifier(getClientIpRaw())}`;
  const rec = buckets.get(key);

  if (!rec) {
    return { allowed: true };
  }

  if (rec.lockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000)),
    };
  }

  if (now - rec.windowStart > windowMs) {
    buckets.delete(key);
    return { allowed: true };
  }

  if (rec.count >= maxAttempts) {
    rec.lockedUntil = now + lockoutMs;
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil(lockoutMs / 1000)),
    };
  }

  return { allowed: true };
}

export function incrementBucket(namespace: string, windowMs: number): void {
  const now = Date.now();
  const key = `${namespace}:${hashIdentifier(getClientIpRaw())}`;
  const rec = buckets.get(key);

  if (!rec || now - rec.windowStart > windowMs) {
    buckets.set(key, { count: 1, windowStart: now, lockedUntil: 0 });
  } else {
    rec.count += 1;
  }
}

export function resetBucket(namespace: string): void {
  const key = `${namespace}:${hashIdentifier(getClientIpRaw())}`;
  buckets.delete(key);
}
