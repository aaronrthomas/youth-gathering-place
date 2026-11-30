/**
 * Shared Zod input validation schemas, URL safety checks, and binary image file validation.
 */

import { z } from "zod";

export const EventSchema = z.object({
  id: z.string().min(1).max(64),
  title: z.string().trim().min(1, "Title is required").max(120, "Title max 120 chars"),
  date: z.string().trim().min(1, "Date is required").max(32),
  time: z.string().trim().min(1, "Time is required").max(60),
  place: z.string().trim().min(1, "Venue is required").max(160),
  description: z.string().trim().max(1000, "Description max 1000 chars"),
});

export const WeeklySlotSchema = z.object({
  day: z.string().trim().min(1, "Day is required").max(40),
  time: z.string().trim().min(1, "Time is required").max(40),
  title: z.string().trim().min(1, "Title is required").max(120),
  detail: z.string().trim().max(400),
});

export const StopInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "House / family name is required")
    .max(100, "Name max 100 chars"),
  phone: z
    .string()
    .trim()
    .max(20, "Phone number max 20 chars")
    .refine(
      (v) => v === "" || /^[+\d\s\-()]{7,20}$/.test(v),
      "Enter a valid phone number (digits, spaces, +, -, () only)",
    ),
  address: z.string().trim().max(200, "Address/landmark max 200 chars"),
});

export const RouteInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Route name is required")
    .max(100, "Route name max 100 chars"),
  description: z.string().trim().max(300, "Description max 300 chars"),
});

export const ContactFormSchema = z.object({
  name: z.string().trim().min(2, "Please enter your name").max(100),
  contact: z
    .string()
    .trim()
    .min(5, "Please enter a valid phone number or email")
    .max(120),
  message: z
    .string()
    .trim()
    .min(5, "Please write a short message")
    .max(2000, "Message max 2000 characters"),
});

// ─── Safe Image URL Validation ────────────────────────────────────────────────

export function isSafeImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;

  // Allow safe relative static paths under / (reject protocol-relative // and backslashes)
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\")) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isSafeExternalHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

// ─── Strict Image Upload Validation (MIME + Extension + Magic Bytes) ───────────

export const MAX_IMAGE_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "gif"]);

function matchesMagicBytes(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length < 12) return false;
  if (mime === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/png") {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === "image/gif") {
    const sig = String.fromCharCode(
      bytes[0] ?? 0,
      bytes[1] ?? 0,
      bytes[2] ?? 0,
      bytes[3] ?? 0,
      bytes[4] ?? 0,
      bytes[5] ?? 0,
    );
    return sig === "GIF87a" || sig === "GIF89a";
  }
  if (mime === "image/webp") {
    const riff = String.fromCharCode(
      bytes[0] ?? 0,
      bytes[1] ?? 0,
      bytes[2] ?? 0,
      bytes[3] ?? 0,
    );
    const webp = String.fromCharCode(
      bytes[8] ?? 0,
      bytes[9] ?? 0,
      bytes[10] ?? 0,
      bytes[11] ?? 0,
    );
    return riff === "RIFF" && webp === "WEBP";
  }
  return false;
}

export async function validateImageFile(
  file: File,
): Promise<{ valid: true; ext: string } | { valid: false; error: string }> {
  const safeExt = MIME_TO_EXT[file.type];
  if (!safeExt) {
    return {
      valid: false,
      error: `"${file.name}" has an unsupported format. Allowed: JPEG, PNG, WebP, GIF (SVG is blocked for security).`,
    };
  }

  const nameParts = file.name.toLowerCase().split(".");
  const rawExt = nameParts.length > 1 ? (nameParts[nameParts.length - 1] ?? "") : "";
  if (!ALLOWED_EXTENSIONS.has(rawExt)) {
    return {
      valid: false,
      error: `"${file.name}" must end in .jpg, .jpeg, .png, .webp, or .gif.`,
    };
  }

  if (file.size <= 0) {
    return { valid: false, error: `"${file.name}" is empty.` };
  }

  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    return {
      valid: false,
      error: `"${file.name}" exceeds the 4 MB maximum file size.`,
    };
  }

  // Inspect file header magic bytes to reject spoofed extensions / MIME types
  const headerBuffer = await file.slice(0, 12).arrayBuffer();
  const headerBytes = new Uint8Array(headerBuffer);
  if (!matchesMagicBytes(headerBytes, file.type)) {
    return {
      valid: false,
      error: `"${file.name}" failed image signature verification (file content does not match ${file.type}).`,
    };
  }

  return { valid: true, ext: safeExt };
}
