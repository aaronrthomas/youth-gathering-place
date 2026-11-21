/**
 * SMS Service for TanStack Start
 *
 * Supports SMS providers:
 * 1. Fast2SMS (https://www.fast2sms.com) - Indian numbers (requires one-time ₹100 recharge for API)
 * 2. Twilio (https://www.twilio.com) - Global, free trial with ~$15 free credits on signup
 * 3. Textbelt (https://textbelt.com) - Global, free key 'textbelt' gives 1 free test SMS per day
 */

import { createServerFn } from "@tanstack/react-start";

export type SendSmsInput = {
  phone: string;
  message: string;
  provider?: ("fast2sms" | "textbelt" | "twilio") | undefined;
  apiKey?: string | undefined;
  twilioAccountSid?: string | undefined;
  twilioAuthToken?: string | undefined;
  twilioFromPhone?: string | undefined;
};

export type SendSmsResult = {
  success: boolean;
  provider: string;
  message: string;
  error?: string | undefined;
  details?: string | undefined;
};

export const sendSmsServerFn = createServerFn({ method: "POST" })
  .validator((d: SendSmsInput) => d)
  .handler(async ({ data }): Promise<SendSmsResult> => {
    const {
      phone,
      message,
      provider = "fast2sms",
      apiKey,
      twilioAccountSid,
      twilioAuthToken,
      twilioFromPhone,
    } = data;

    // Extract raw digits
    const digits = phone.replace(/[^0-9]/g, "");
    // Extract last 10 digits for Indian standard
    const clean10Digits = digits.length > 10 ? digits.slice(-10) : digits;

    // ─── 1. Fast2SMS ───────────────────────────────────────────────────────────
    if (provider === "fast2sms") {
      const key =
        apiKey?.trim() ||
        process.env["FAST2SMS_API_KEY"] ||
        process.env["VITE_FAST2SMS_API_KEY"] ||
        "";

      if (!key) {
        return {
          success: false,
          provider: "Fast2SMS",
          message: "Fast2SMS API Key missing",
          error:
            "Please configure your Fast2SMS API key in the Route Tracker SMS Settings or add FAST2SMS_API_KEY to your .env file.",
        };
      }

      if (clean10Digits.length !== 10) {
        return {
          success: false,
          provider: "Fast2SMS",
          message: "Invalid phone number",
          error: `Fast2SMS requires a 10-digit Indian phone number. Received: ${phone}`,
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
            route: "q", // Quick SMS route
            message: message,
            language: "english",
            flash: 0,
            numbers: clean10Digits,
          }),
        });

        const resData = (await response.json()) as {
          return?: boolean;
          message?: string[] | string;
          status_code?: number;
        };

        if (resData.return) {
          return {
            success: true,
            provider: "Fast2SMS",
            message: "SMS sent successfully via Fast2SMS!",
            details: JSON.stringify(resData),
          };
        } else {
          const errMsg = Array.isArray(resData.message)
            ? resData.message.join(", ")
            : typeof resData.message === "string"
            ? resData.message
            : "Failed to send SMS via Fast2SMS";

          // Check for Indian TRAI ₹100 deposit requirement
          let hint = errMsg;
          if (errMsg.includes("100 INR")) {
            hint = `${errMsg} (Fast2SMS requires a one-time ₹100 recharge to unlock API routes. Alternatively, you can use WhatsApp for free, or use a Twilio free trial).`;
          }

          return {
            success: false,
            provider: "Fast2SMS",
            message: "Fast2SMS reported an error",
            error: hint,
            details: JSON.stringify(resData),
          };
        }
      } catch (err) {
        return {
          success: false,
          provider: "Fast2SMS",
          message: "Network error calling Fast2SMS",
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // ─── 2. Twilio (Free Trial: ~$15 Free Credits) ──────────────────────────────
    if (provider === "twilio") {
      const sid =
        twilioAccountSid?.trim() ||
        process.env["TWILIO_ACCOUNT_SID"] ||
        "";
      const token =
        twilioAuthToken?.trim() ||
        process.env["TWILIO_AUTH_TOKEN"] ||
        "";
      const fromNumber =
        twilioFromPhone?.trim() ||
        process.env["TWILIO_FROM_PHONE"] ||
        "";

      if (!sid || !token || !fromNumber) {
        return {
          success: false,
          provider: "Twilio",
          message: "Twilio credentials incomplete",
          error:
            "Please provide Twilio Account SID, Auth Token, and From Phone Number in SMS Settings.",
        };
      }

      const internationalPhone = phone.startsWith("+")
        ? phone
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
          `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
          {
            method: "POST",
            headers: {
              Authorization: `Basic ${auth}`,
              "Content-Type": "application/x-www-form-urlencoded",
            },
            body: bodyParams.toString(),
          }
        );

        const resData = (await response.json()) as {
          sid?: string;
          status?: string;
          error_message?: string;
          message?: string;
        };

        if (response.ok && resData.sid) {
          return {
            success: true,
            provider: "Twilio",
            message: `SMS queued successfully via Twilio! (Status: ${resData.status})`,
            details: JSON.stringify(resData),
          };
        } else {
          return {
            success: false,
            provider: "Twilio",
            message: "Twilio error",
            error:
              resData.error_message ||
              resData.message ||
              "Failed to send SMS via Twilio",
            details: JSON.stringify(resData),
          };
        }
      } catch (err) {
        return {
          success: false,
          provider: "Twilio",
          message: "Network error calling Twilio",
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }

    // ─── 3. Textbelt (Free test key: 1 SMS/day) ─────────────────────────────────
    const key =
      apiKey?.trim() ||
      process.env["TEXTBELT_API_KEY"] ||
      process.env["VITE_TEXTBELT_API_KEY"] ||
      "textbelt";

    const internationalPhone = phone.startsWith("+")
      ? phone
      : digits.length === 10
      ? `+91${digits}`
      : `+${digits}`;

    try {
      const response = await fetch("https://textbelt.com/text", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: internationalPhone,
          message: message,
          key: key,
        }),
      });

      const resData = (await response.json()) as {
        success?: boolean;
        error?: string;
        quotaRemaining?: number;
      };

      if (resData.success) {
        return {
          success: true,
          provider: "Textbelt",
          message: `SMS delivered successfully via Textbelt!${
            resData.quotaRemaining !== undefined
              ? ` (Quota remaining: ${resData.quotaRemaining})`
              : ""
          }`,
          details: JSON.stringify(resData),
        };
      } else {
        return {
          success: false,
          provider: "Textbelt",
          message: "Textbelt error",
          error:
            resData.error ||
            "Failed to send SMS via Textbelt. (Note: the free key 'textbelt' allows 1 free SMS per day).",
          details: JSON.stringify(resData),
        };
      }
    } catch (err) {
      return {
        success: false,
        provider: "Textbelt",
        message: "Network error calling Textbelt",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
