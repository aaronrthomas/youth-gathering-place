/**
 * Centralized HTTPS redirect, strict CORS enforcement, and HTTP security headers.
 * Applied in both src/server.ts (runtime fetch entry) and src/start.ts (middleware).
 */

const BASE_CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://firebasestorage.googleapis.com https://firebasestorage.app https://*.supabase.co https://api.qrserver.com",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://*.cloudfunctions.net https://*.supabase.co wss://*.supabase.co",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
];

function isLocalHost(host: string): boolean {
  const lower = host.toLowerCase();
  return (
    lower.startsWith("localhost") ||
    lower.startsWith("127.0.0.1") ||
    lower.startsWith("[::1]")
  );
}

function getAllowedOrigins(requestUrl: URL): Set<string> {
  const allowed = new Set<string>([requestUrl.origin]);
  const envOrigins = (process.env["ALLOWED_ORIGINS"] ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  for (const origin of envOrigins) {
    allowed.add(origin);
  }
  return allowed;
}

/**
 * Enforces HTTPS redirect in production and strict CORS allowlist (never "*").
 * Returns an early Response when a redirect or rejection is required, or null to proceed.
 */
export function enforceHttpsAndCors(request: Request): Response | null {
  const url = new URL(request.url);

  // Prohibit any source map probing
  if (url.pathname.endsWith(".map")) {
    return new Response("Not Found", { status: 404 });
  }

  const host = request.headers.get("x-forwarded-host") ?? url.host;
  const proto =
    request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");

  // 1. Force HTTPS outside localhost
  if (proto === "http" && !isLocalHost(host)) {
    const httpsUrl = new URL(request.url);
    httpsUrl.protocol = "https:";
    httpsUrl.host = host;
    const redirectRes = new Response(null, {
      status: 308,
      headers: {
        Location: httpsUrl.toString(),
        "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
      },
    });
    return redirectRes;
  }

  // 2. Strict CORS origin check
  const origin = request.headers.get("origin");
  if (origin) {
    const effectiveOrigin = new URL(url);
    effectiveOrigin.protocol = proto === "https" ? "https:" : effectiveOrigin.protocol;
    effectiveOrigin.host = host;
    const allowedOrigins = getAllowedOrigins(effectiveOrigin);

    if (!allowedOrigins.has(origin)) {
      // Reject disallowed cross-origin preflight or serverFn/API calls
      if (request.method === "OPTIONS" || url.pathname.startsWith("/_serverFn")) {
        return new Response("Forbidden", { status: 403 });
      }
    } else if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": origin,
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, X-Requested-With",
          "Access-Control-Allow-Credentials": "true",
          "Access-Control-Max-Age": "86400",
          Vary: "Origin",
        },
      });
    }
  }

  return null;
}

/**
 * Attaches strict security headers and scoped CORS headers onto an outgoing Response.
 */
export function withSecurityHeaders(response: Response, request: Request): Response {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? url.host;
  const local = isLocalHost(host);

  const cspDirectives = local
    ? BASE_CSP_DIRECTIVES
    : [...BASE_CSP_DIRECTIVES, "upgrade-insecure-requests"];

  const headers = new Headers(response.headers);
  if (!local) {
    headers.set(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains; preload",
    );
  }
  headers.set("Content-Security-Policy", cspDirectives.join("; "));
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set(
    "Permissions-Policy",
    "geolocation=(), microphone=(), camera=(), payment=(), usb=(), bluetooth=()",
  );
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  headers.set("X-XSS-Protection", "0");

  // Never cache admin pages or server function API responses in shared proxies
  if (
    url.pathname.startsWith("/secru") ||
    url.pathname.startsWith("/admin") ||
    url.pathname.startsWith("/_serverFn")
  ) {
    headers.set("Cache-Control", "no-store, max-age=0");
    headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  }

  // Exact-match CORS header when an allowed Origin header is sent
  const origin = request.headers.get("origin");
  if (origin) {
    const proto =
      request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
    const effectiveOrigin = new URL(url);
    effectiveOrigin.protocol = proto === "https" ? "https:" : effectiveOrigin.protocol;
    effectiveOrigin.host = host;
    const allowedOrigins = getAllowedOrigins(effectiveOrigin);

    if (allowedOrigins.has(origin)) {
      headers.set("Access-Control-Allow-Origin", origin);
      headers.set("Access-Control-Allow-Credentials", "true");
      headers.set("Vary", "Origin");
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
