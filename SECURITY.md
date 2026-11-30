# SECURITY.md — Yuvajana Sakhyam, Pattor

> Last Comprehensive Security Audit: 2026-11-30  
> Lead Security Engineer: Antigravity Application Security  
> Scope: Full codebase audit, hardening, and defense-in-depth posture

---

## 1. Reporting a Vulnerability

If you discover a security issue or vulnerability in this application, **do not create a public GitHub issue**.

- **Security Contact**: `youthsunion@gmail.com`
- **Subject Line**: `[SECURITY VULNERABILITY] <Summary>`
- **Response Commitment**: Initial acknowledgment within 24–48 hours; remediation timeline provided within 5 business days.
- **Coordinated Disclosure**: RFC 9116 security policy published at [/.well-known/security.txt](file:///public/.well-known/security.txt).

---

## 2. Threat Model & Architecture Overview

| Layer | Implementation | Security Control |
|---|---|---|
| **Edge / Gateway** | Cloudflare Workers (Nitro / TanStack Start) | HTTPS forced (308), strict HSTS (`max-age=31536000; preload`), origin validation |
| **HTTP Headers** | `src/lib/security-headers.ts`, `public/_headers` | Strict CSP, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, X-Frame-Options |
| **Authentication** | Server-only scrypt verification + HMAC-SHA256 signed cookies | HttpOnly, SameSite=Strict, Secure cookies (`ys_admin_session`), 4-hour TTL, constant-time compare |
| **Anti-Brute Force** | In-memory bounded bucket rate limiter (`src/lib/session.server.ts`) | 5 failed attempts per 15 min -> 15 min IP lockout; 10,000 bucket cap |
| **CSRF Defense** | `createCsrfMiddleware` (`src/start.ts`) + SameSite=Strict cookies | Applied automatically to all TanStack Start `serverFn` endpoints |
| **Data Validation** | Zod schemas (`src/lib/validation.ts`) | Strict type/length/regex parsing server-side for events, rhythms, stops, routes, contact |
| **File Uploads** | `validateImageFile()` in `validation.ts` + Supabase RLS | Magic-byte binary verification, MIME allowlist (JPEG/PNG/WebP/GIF), 4MB cap, UUID rename |
| **SMS Gateway** | `src/lib/sms.ts` server functions | Admin session cookie mandatory, secrets loaded strictly from server env, 30 SMS/15min rate limit |
| **Public Database** | Firebase Firestore (`firestore.rules`) | Public read allowlist for site data; client writes denied without admin claim |
| **Private Data** | Firestore `privateData/routeContacts` | Parishioner phone numbers separated from public tracker; admin-only rules |
| **Media Storage** | Supabase Storage (`supabase/rls-policies.sql`) & Firebase Storage (`storage.rules`) | Public read; upload restricted to 4MB, safe MIME types, authenticated admin |

---

## 3. Secrets Management & Credential Boundaries

### Public Identifiers (Client-Safe)
The following are intentionally exposed to the browser bundle via `import.meta.env` with `VITE_` prefix:
- `VITE_FIREBASE_*`: Standard public project identifiers required by Firebase Client Web SDK.
- `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`: Public anonymous identifiers for read operations.
*Security note*: These keys grant zero administrative permissions. Security is strictly enforced by Firestore Security Rules and Supabase Row Level Security.

### Confidential Secrets (Server-Only — NEVER prefix with `VITE_`)
The following environment variables are accessed strictly inside server-only execution environments (`src/lib/session.server.ts`, `src/lib/sms.ts`, `src/lib/security-headers.ts`):
- `SESSION_SECRET`: Minimum 32-character high-entropy secret used for HMAC-SHA256 session cookie signing.
- `ADMIN_PASSWORD_HASH`: Scrypt password digest (`scrypt$<salt>$<hex>`).
- `ADMIN_PASSWORD`: Fallback plaintext password if hash is not set (verified via ephemeral salted scrypt).
- `FAST2SMS_API_KEY`: Indian SMS gateway secret.
- `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_PHONE`: Twilio credentials.
- `TEXTBELT_API_KEY`: Textbelt SMS secret.
- `ALLOWED_ORIGINS`: Comma-separated list of allowed web origins for CORS.

---

## 4. Authentication & Authorization

### Session Lifecycle
1. **Login Submission**: Administrator submits credentials to `verifyAdminPassword` server function (`src/lib/auth.ts`).
2. **Rate Limit Inspection**: `checkBucketRateLimit("admin_login")` verifies client IP has not exceeded 5 attempts in 15 minutes.
3. **Password Verification**: Ephemeral-salted scrypt hashing and `crypto.timingSafeEqual` prevent timing attacks and side-channel leakage.
4. **Cookie Issuance**: On success, an HMAC-SHA256 signed `ys_admin_session` cookie is issued with flags:
   - `HttpOnly`: Inaccessible to JavaScript (XSS mitigation).
   - `SameSite=Strict`: Inaccessible on cross-site requests (CSRF mitigation).
   - `Secure`: Transmitted only over HTTPS.
   - `Max-Age`: 14,400 seconds (4 hours).
5. **Session Verification**: `getAdminSessionServerFn` verifies cookie signature and expiration on admin route transitions.
6. **Logout**: `logoutAdminServerFn` terminates session and clears the cookie.

---

## 5. Defense-in-Depth Implementations

### Input Validation & Sanitization (`src/lib/validation.ts`)
- All user inputs are validated through Zod schemas with boundaries on length, format, and character classes.
- Safe URL validators (`isSafeImageUrl`, `isSafeExternalHttpUrl`) block `javascript:`, `data:`, `file:`, `blob:`, and SSRF attempts against loopback/internal CIDRs (`127.0.0.1`, `10.0.0.0/8`, `192.168.0.0/16`, `169.254.169.254`, etc.).

### XSS & Output Encoding
- Zero instances of unescaped HTML or `dangerouslySetInnerHTML`.
- Dynamic style generation in `chart.tsx` sanitizes IDs and color codes against strict alphanumeric hex regex patterns before rendering inside `<style>` blocks.
- External links employ `rel="noopener noreferrer"` to prevent window opener hijacking.

### Secure File Uploads
- Client-side and server-side checks verify binary magic bytes (JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF...WEBP`, GIF `GIF8`).
- SVG files are explicitly rejected to prevent SVG-embedded JavaScript XSS attacks.
- Uploaded files are renamed using cryptographically secure UUIDs (`crypto.randomUUID()`) to prevent directory traversal and overwrite attacks.

### HTTP Security Headers
Applied at both Cloudflare Worker runtime and static host configuration (`public/_headers`, `vercel.json`):
- `Content-Security-Policy`: Disallows untrusted scripts; allows only designated Google Fonts, Firebase, Supabase, and QR code domains.
- `Strict-Transport-Security`: `max-age=31536000; includeSubDomains; preload`
- `X-Content-Type-Options`: `nosniff`
- `X-Frame-Options`: `DENY`
- `Referrer-Policy`: `strict-origin-when-cross-origin`
- `Permissions-Policy`: Restricts camera, microphone, geolocation, payment, USB.

### Data Privacy (DPDP Act Compliance)
- Parishioner phone numbers are removed from the public `siteData/routeTracker` Firestore collection.
- Contact numbers are stored in `privateData/routeContacts`, protected by admin-only Firestore rules.

---

## 6. Security Logging & Observability

Structured, zero-PII security logging is implemented in `src/lib/session.server.ts`:
- **Logged Events**: `auth_login_success`, `auth_failed_login`, `auth_rate_limited`, `auth_logout`, `unauthorized_access_attempt`, `sms_rate_limited`, `sms_send_failed`.
- **Privacy Preservation**: Client IP addresses are hashed using SHA-256 and truncated to 12 hex characters. Passwords, phone numbers, and API tokens are never written to logs.

---

## 7. Operator Manual Actions & Deployment Guide

To complete full production lockdown, the operator must execute the following actions:

### Step 1: Deploy Firestore Security Rules
Run via Firebase CLI or paste [firestore.rules](file:///firestore.rules) into the Firebase Console (**Firestore Database** -> **Rules** -> **Publish**):
```bash
firebase deploy --only firestore:rules
```

### Step 2: Deploy Firebase Storage Rules
Run via Firebase CLI or paste [storage.rules](file:///storage.rules) into the Firebase Console (**Storage** -> **Rules** -> **Publish**):
```bash
firebase deploy --only storage
```

### Step 3: Apply Supabase Storage RLS Policies
Copy the SQL from [supabase/rls-policies.sql](file:///supabase/rls-policies.sql) and execute it in your **Supabase Dashboard** -> **SQL Editor** -> **Run**.

### Step 4: Configure Production Secrets in Hosting Dashboard
In your Cloudflare Pages / Workers or Vercel dashboard, configure the following environment variables:
1. `SESSION_SECRET`: Generate a random 64-char string:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. `ADMIN_PASSWORD`: A new strong administrative password (rotate the previous test password).
3. `FAST2SMS_API_KEY` (if using Fast2SMS): Gateway API key.
4. `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_PHONE` (if using Twilio).
5. `TEXTBELT_API_KEY` (if using Textbelt).
6. `ALLOWED_ORIGINS`: Your production domain URL (e.g., `https://youth-gathering-place.pages.dev`).

---

## 8. Prioritized List of Remaining Risks

| Risk Level | Finding | Impact | Recommended Long-Term Remediation |
|---|---|---|---|
| **Medium** | **In-Memory Rate Limiter on Serverless** | Worker cold starts or multiple edge instances have independent in-memory rate limiter maps. | Migrate `checkBucketRateLimit` from in-memory Map to **Cloudflare KV** or **Upstash Redis** if distributed brute-force protection is required. |
| **Medium** | **Single-Factor Password Authentication** | Admin access relies on a single shared secret without multi-factor authentication (MFA). | Integrate Firebase Authentication or OAuth 2.0 with TOTP/WebAuthn for administrative users. |
| **Low** | **Git History Secret Exposure** | Previous commit history in git contained `.env.example` placeholders. (Project rules prevent history rewriting on Lovable sync). | All secrets must be rotated immediately in production dashboards. Existing repositories should never reuse passwords found in history. |
| **Low** | **CSP `unsafe-inline` for Hydration Styles** | TanStack Start SSR hydration requires `unsafe-inline` styles in CSP. | Implement cryptographic nonces for style tags once supported upstream by the SSR framework. |

---

## 9. Incident Response Playbook

In the event of suspected unauthorized administrative access:

1. **Immediate Revocation**: Change `SESSION_SECRET` in the production environment. This immediately invalidates all existing active admin session cookies across all browsers.
2. **Password Rotation**: Update `ADMIN_PASSWORD` in the environment variables and trigger an immediate redeployment.
3. **Audit Trail**: Check Cloudflare Worker logs for `auth_failed_login` or `unauthorized_access_attempt` events.
4. **Database Lock**: If necessary, set `allow write: if false;` on `siteData/{docId}` in `firestore.rules` to freeze all write operations.
