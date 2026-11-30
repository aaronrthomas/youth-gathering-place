/**
 * SMS Service for TanStack Start (Admin-Only Server Functions)
 *
 * Security controls:
 * 1. Requires verified HttpOnly admin session cookie (prevents unauthorized quota drain).
 * 2. Rate-limited per caller (max 30 SMS per 15 min window).
 * 3. Validates inputs strictly with Zod.
 * 4. Reads provider API keys/tokens strictly from server environment variables
 *    — NEVER trusts API credentials sent from client code or Firestore.
 * 5. Enforces 10s upstream timeout and hides raw upstream/stack details from clients.
 */

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const PhoneSchema = z
  .string()
  .trim()
  .min(7, "Phone number is too short")
  .max(20, "Phone number is too long")
  .regex(/^[+\d\s\-()]+$/, "Phone must contain only digits, spaces, +, -, or ()");

const MessageSchema = z
  .string()
  .transform((s) => s.replace(/\0/g, "").trim())
  .pipe(z.string().min(1, "Message cannot be empty").max(1000, "Message max 1000 chars"));

const SendSmsSchema = z.object({
  phone: PhoneSchema,
  message: MessageSchema,
  provider: z.enum(["fast2sms", "textbelt", "twilio"]).optional(),
});

export type SendSmsInput = z.infer<typeof SendSmsSchema>;

export type SendSmsResult = {
  success: boolean;
  provider: string;
  message: string;
  error?: string | undefined;
};

export type SmsProviderStatus = {
  authenticated: boolean;
  fast2sms: boolean;
  twilio: boolean;
  textbelt: boolean;
};

const SMS_RATE_LIMIT = 30;
const SMS_WINDOW_MS = 15 * 60 * 1000;
const SMS_LOCKOUT_MS = 15 * 60 * 1000;
const TWILIO_SID_RE = /^AC[a-f0-9]{32}$/i;

export const getSmsProviderStatusServerFn = createServerFn({
  method: "GET",
}).handler(async (): Promise<SmsProviderStatus> => {
  const { requireAdminSession } = await import("./session.server");
  const session = requireAdminSession("sms_status");
  if (!session) {
    return {
      authenticated: false,
      fast2sms: false,
      twilio: false,
      textbelt: false,
    };
  }

  const fast2sms = Boolean((process.env["FAST2SMS_API_KEY"] ?? "").trim());
  const sid = (process.env["TWILIO_ACCOUNT_SID"] ?? "").trim();
  const token = (process.env["TWILIO_AUTH_TOKEN"] ?? "").trim();
  const from = (process.env["TWILIO_FROM_PHONE"] ?? "").trim();
  const twilio = Boolean(TWILIO_SID_RE.test(sid) && token && from);
  const textbelt = Boolean((process.env["TEXTBELT_API_KEY"] ?? "textbelt").trim());

  return {
    authenticated: true,
    fast2sms,
    twilio,
    textbelt,
  };
});

export const sendSmsServerFn = createServerFn({ method: "POST" })
  .validator((d: unknown) => {
    const parsed = SendSmsSchema.safeParse(d);
    if (!parsed.success) {
      throw new Error(parsed.error.issues[0]?.message ?? "Invalid SMS request");
    }
    return parsed.data;
  })
  .handler(async ({ data }): Promise<SendSmsResult> => {
    const {
      checkBucketRateLimit,
      incrementBucket,
      logSecurityEvent,
      requireAdminSession,
    } = await import("./session.server");

    // 1. Authorization check — NEVER allow unauthenticated SMS sends
    const session = requireAdminSession("send_sms");
    if (!session) {
      return {
        success: false,
        provider: data.provider ?? "fast2sms",
        message: "Unauthorized",
        error: "Admin authentication is required to send SMS notifications.",
      };
    }

    // 2. Rate limiting to protect SMS credits/quota
    const rl = checkBucketRateLimit(
      "send_sms",
      SMS_RATE_LIMIT,
      SMS_WINDOW_MS,
      SMS_LOCKOUT_MS,
    );
    if (!rl.allowed) {
      logSecurityEvent("warn", "sms_rate_limited");
      return {
        success: false,
        provider: data.provider ?? "fast2sms",
        message: "Rate limit exceeded",
        error: `Too many SMS requests. Please wait ${rl.retryAfterSec ?? 900} seconds before trying again.`,
      };
    }
    incrementBucket("send_sms", SMS_WINDOW_MS);

    const { phone, message, provider = "fast2sms" } = data;
    const digits = phone.replace(/[^0-9]/g, "");
    const clean10Digits = digits.length > 10 ? digits.slice(-10) : digits;

    // ─── 1. Fast2SMS ───────────────────────────────────────────────────────────
    if (provider === "fast2sms") {
      const key = (process.env["FAST2SMS_API_KEY"] ?? "").trim();
      if (!key) {
        return {
          success: false,
          provider: "Fast2SMS",
          message: "Fast2SMS not configured",
          error:
            "Set FAST2SMS_API_KEY in server environment variables (without VITE_ prefix).",
        };
      }

      if (clean10Digits.length !== 10) {
        return {
          success: false,
          provider: "Fast2SMS",
          message: "Invalid phone number",
          error: "Fast2SMS requires a 10-digit Indian phone number.",
        };
      }

      try {
        const response = await fetch("https://www.fast2sms.com/dev/bulkV2", {
          method: "POST",
          headers: {
            authorization: key,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            route: "q",
            message,
            language: "english",
            flash: 0,
            numbers: clean10Digits,
          }),
          signal: AbortSignal.timeout(10_000),
        });

        const resData = (await response.json()) as {
          return?: boolean;
          message?: string[] | string;
        };

        if (resData.return) {
          return {
            success: true,
            provider: "Fast2SMS",
            message: "SMS sent successfully via Fast2SMS!",
          };
        }

        const errMsg = Array.isArray(resData.message)
          ? resData.message.join(", ")
          : typeof resData.message === "string"
            ? resData.message
            : "Provider rejected the SMS request.";

        logSecurityEvent("warn", "sms_provider_error", {
          provider: "fast2sms",
          status: response.status,
        });

        const hint = errMsg.includes("100 INR")
          ? "Fast2SMS requires a one-time ₹100 recharge to unlock API routes. Alternatively, use WhatsApp for free or a Twilio free trial."
          : "SMS delivery was declined by Fast2SMS. Check provider account status.";

        return {
          success: false,
          provider: "Fast2SMS",
          message: "Fast2SMS reported an error",
          error: hint,
        };
      } catch (err) {
        console.error("[sms] Fast2SMS request error:", err instanceof Error ? err.message : "unknown");
        return {
          success: false,
          provider: "Fast2SMS",
          message: "SMS gateway error",
          error: "Could not reach Fast2SMS right now. Try WhatsApp or retry later.",
        };
      }
    }

    // ─── 2. Twilio ─────────────────────────────────────────────────────────────
    if (provider === "twilio") {
      const sid = (process.env["TWILIO_ACCOUNT_SID"] ?? "").trim();
      const token = (process.env["TWILIO_AUTH_TOKEN"] ?? "").trim();
      const fromNumber = (process.env["TWILIO_FROM_PHONE"] ?? "").trim();

      if (!TWILIO_SID_RE.test(sid) || !token || !fromNumber) {
        return {
          success: false,
          provider: "Twilio",
          message: "Twilio not configured",
          error:
            "Set valid TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_PHONE in server environment variables.",
        };
      }

      const internationalPhone = phone.startsWith("+")
        ? `+${digits}`
        : digits.length === 10
          ? `+91${digits}`
          : `+${digits}`;

      try {
        const auth =
          typeof Buffer !== "undefined"
            ? Buffer.from(`${sid}:${token}`).toString("base64")
            : btoa(`${sid}:${token}`);

        const bodyParams = new URLSearchParams({
          To: internationalPhone,
          From: fromNumber,
          Body: message,
        });

        const response = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
          {
            method: "POST",
            headers: {
              Authorization: `Basic ${auth}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: bodyParams.toString(),
            signal: AbortSignal.timeout(10_000),
          },
        );

        const resData = (await response.json()) as {
          sid?: string;
          status?: string;
        };

        if (response.ok && resData.sid) {
          return {
            success: true,
            provider: "Twilio",
            message: `SMS queued via Twilio (${resData.status ?? "queued"}).`,
          };
        }

        logSecurityEvent("warn", "sms_provider_error", {
          provider: "twilio",
          status: response.status,
        });

        return {
          success: false,
          provider: "Twilio",
          message: "Twilio error",
          error: "Twilio declined the request. Verify server configuration and destination number.",
        };
      } catch (err) {
        console.error("[sms] Twilio request error:", err instanceof Error ? err.message : "unknown");
        return {
          success: false,
          provider: "Twilio",
          message: "SMS gateway error",
          error: "Could not reach Twilio right now. Try WhatsApp or retry later.",
        };
      }
    }

    // ─── 3. Textbelt ───────────────────────────────────────────────────────────
    const key = (process.env["TEXTBELT_API_KEY"] ?? "textbelt").trim();
    const internationalPhone = phone.startsWith("+")
      ? `+${digits}`
      : digits.length === 10
        ? `+91${digits}`
        : `+${digits}`;

    try {
      const response = await fetch("https://textbelt.com/text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: internationalPhone,
          message,
          key,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      const resData = (await response.json()) as {
        success?: boolean;
        quotaRemaining?: number;
      };

      if (resData.success) {
        return {
          success: true,
          provider: "Textbelt",
          message: `SMS delivered via Textbelt!${
            resData.quotaRemaining !== undefined
              ? ` (Quota remaining: ${resData.quotaRemaining})`
              : ""
          }`,
        };
      }

      logSecurityEvent("warn", "sms_provider_error", {
        provider: "textbelt",
        status: response.status,
      });

      return {
        success: false,
        provider: "Textbelt",
        message: "Textbelt error",
        error:
          "Textbelt could not deliver the message (free 'textbelt' key allows 1 test SMS/day).",
      };
    } catch (err) {
      console.error("[sms] Textbelt request error:", err instanceof Error ? err.message : "unknown");
      return {
        success: false,
        provider: "Textbelt",
        message: "SMS gateway error",
        error: "Could not reach Textbelt right now. Try WhatsApp or retry later.",
      };
    }
  });
