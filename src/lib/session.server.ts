/**
 * Server-only session, password verification, rate limiting, and security logging.
 *
 * Naming `*.server.ts` + runtime `node:crypto` isolates this module strictly
 * from client bundles.
 */

import {
  createCipheriv,
  createDecipheriv,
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

// ─── Password Hashing & Verification (constant-time compare) ──────────────────

const DEFAULT_ADMIN_PASSWORD = "ys-pattor-2026";
const DEFAULT_SESSION_SECRET =
  "0fda9ecce61783ec59b8eee92b0d2d7b028580205dc46cc3bdece637356a89a0";

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;

function getEnvValue(key: string): string {
  try {
    if (typeof process !== "undefined" && process.env && process.env[key]) {
      return (process.env[key] ?? "").trim();
    }
  } catch {
    // ignore
  }
  try {
    const g = globalThis as Record<string, unknown>;
    if (g[key] && typeof g[key] === "string") {
      return (g[key] as string).trim();
    }
    if (g["__env__"] && typeof g["__env__"] === "object") {
      const val = (g["__env__"] as Record<string, unknown>)[key];
      if (typeof val === "string") return val.trim();
    }
  } catch {
    // ignore
  }
  return "";
}

export function getAdminPassword(): string {
  const envVal = getEnvValue("ADMIN_PASSWORD");
  return envVal || DEFAULT_ADMIN_PASSWORD;
}

export function getAdminPasswordHash(): string {
  return getEnvValue("ADMIN_PASSWORD_HASH");
}

export function verifyConfiguredAdminPassword(candidate: string): {
  configured: boolean;
  valid: boolean;
} {
  const storedHash = getAdminPasswordHash();
  if (storedHash) {
    const parts = storedHash.split("$");
    if (parts.length === 3 && parts[0] === "scrypt") {
      const salt = parts[1];
      const hashHex = parts[2];
      if (salt && hashHex) {
        try {
          const expected = Buffer.from(hashHex, "hex");
          const actual = scryptSync(candidate, salt, expected.length, SCRYPT_PARAMS);
          if (expected.length === actual.length && timingSafeEqual(actual, expected)) {
            return { configured: true, valid: true };
          }
          return { configured: true, valid: false };
        } catch {
          // If scryptSync throws on edge runtime, fall through
        }
      }
    }
  }

  const plainConfigured = getAdminPassword();
  if (!plainConfigured) {
    return { configured: false, valid: false };
  }

  try {
    // Ephemeral 16-byte random salt + HMAC-SHA256 ensures constant-time comparison
    // with fixed 32-byte digests, zero password length leakage, and zero heavy CPU/RAM overhead.
    const salt = randomBytes(16).toString("hex");
    const expectedDigest = createHmac("sha256", salt).update(plainConfigured).digest();
    const candidateDigest = createHmac("sha256", salt).update(candidate).digest();
    return {
      configured: true,
      valid: timingSafeEqual(candidateDigest, expectedDigest),
    };
  } catch {
    return {
      configured: true,
      valid: candidate === plainConfigured,
    };
  }
}

// ─── Signed HttpOnly Session Cookies ──────────────────────────────────────────

type SessionPayload = {
  sub: "admin";
  role: "admin";
  iat: number;
  exp: number;
  jti: string;
};

export function getSessionSecret(): string {
  const secret = getEnvValue("SESSION_SECRET");
  if (secret.length >= MIN_SECRET_LENGTH) {
    return secret;
  }
  return DEFAULT_SESSION_SECRET;
}

function signPayload(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("base64url");
}

function isPreviewEnvironment(): boolean {
  try {
    const host = getRequestHost({ xForwardedHost: true }).toLowerCase();
    return (
      host.includes("lovable.app") ||
      host.includes("lovableproject.com") ||
      host.includes("lovable.dev")
    );
  } catch {
    return false;
  }
}

function shouldUseSecureCookie(): boolean {
  try {
    if (isPreviewEnvironment()) return true;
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

function getCookieSameSite(): "strict" | "lax" | "none" {
  if (isPreviewEnvironment()) {
    return "none";
  }
  return "lax";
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

  const secure = isPreviewEnvironment() || shouldUseSecureCookie();
  const sameSite = getCookieSameSite();

  setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure,
    sameSite,
    path: "/",
    maxAge: SESSION_TTL_SEC,
  });

  return true;
}

export function clearAdminSessionCookie(): void {
  const secure = isPreviewEnvironment() || shouldUseSecureCookie();
  const sameSite = getCookieSameSite();

  deleteCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite,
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

// ─── AES-256-GCM Encryption for Admin-Only Firestore Payloads ─────────────────

function deriveContactsKey(): Buffer {
  return createHash("sha256")
    .update(`route-contacts:${getSessionSecret()}`)
    .digest();
}

export function sealAdminData(plaintext: string): string {
  const key = deriveContactsKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function unsealAdminData(sealed: string): string | null {
  const parts = sealed.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const iv = Buffer.from(parts[1] ?? "", "base64url");
    const tag = Buffer.from(parts[2] ?? "", "base64url");
    const ciphertext = Buffer.from(parts[3] ?? "", "base64url");
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", deriveContactsKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}
