/**
 * useAdminData
 *
 * Returns the live version of events, pastEvents, weeklyRhythm and gallery.
 *
 * All data is stored in Firestore so every visitor sees the latest admin
 * edits in real-time across all devices.
 *
 * Gallery images are uploaded to Supabase Storage or Firebase Storage; only download URLs
 * (+ sanitized captions) are stored in Firestore.
 *
 * Security controls on uploads & deletes:
 *   - Strict MIME allowlist (JPEG, PNG, WebP, GIF — blocks SVG XSS)
 *   - Strict extension + binary magic-byte header verification
 *   - Max 4 MB file size enforcement
 *   - Files are renamed to random UUIDs to prevent path traversal & overwriting
 */

import { useState, useEffect } from "react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import {
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject,
} from "firebase/storage";
import { db, storage } from "@/lib/firebase";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { validateImageFile } from "@/lib/validation";
import {
  events as defaultEvents,
  pastEvents as defaultPastEvents,
  weeklyRhythm as defaultWeeklyRhythm,
  type CommunityEvent,
} from "@/data/site";

export type GalleryImage = {
  id: string;
  src: string;   // Storage download URL
  caption: string;
};

export type WeeklySlot = {
  day: string;
  time: string;
  title: string;
  detail: string;
};

const FS = "siteData"; // Firestore collection name
const SAFE_STORAGE_FILENAME_RE = /^[a-zA-Z0-9._-]+$/;

async function writeDoc<T>(docId: string, items: T) {
  await setDoc(doc(db, FS, docId), { items });
}

export function useAdminData() {
  const [events, setEvents] = useState<CommunityEvent[]>(defaultEvents);
  const [pastEvents, setPastEvents] = useState<CommunityEvent[]>(defaultPastEvents);
  const [weeklyRhythm, setWeeklyRhythm] = useState<WeeklySlot[]>(defaultWeeklyRhythm);
  const [gallery, setGallery] = useState<GalleryImage[]>([]);

  useEffect(() => {
    const unsubEvents = onSnapshot(doc(db, FS, "events"), (snap) => {
      setEvents(snap.exists() ? (snap.data()["items"] as CommunityEvent[]) : defaultEvents);
    });

    const unsubPast = onSnapshot(doc(db, FS, "pastEvents"), (snap) => {
      setPastEvents(snap.exists() ? (snap.data()["items"] as CommunityEvent[]) : defaultPastEvents);
    });

    const unsubRhythm = onSnapshot(doc(db, FS, "weeklyRhythm"), (snap) => {
      setWeeklyRhythm(snap.exists() ? (snap.data()["items"] as WeeklySlot[]) : defaultWeeklyRhythm);
    });

    const unsubGallery = onSnapshot(doc(db, FS, "gallery"), (snap) => {
      setGallery(snap.exists() ? (snap.data()["items"] as GalleryImage[]) : []);
    });

    return () => {
      unsubEvents();
      unsubPast();
      unsubRhythm();
      unsubGallery();
    };
  }, []);

  return { events, pastEvents, weeklyRhythm, gallery };
}

/**
 * Validate binary signature, rename file to UUID, upload to Storage, and return metadata.
 */
export async function uploadGalleryImage(
  file: File,
  id: string,
): Promise<GalleryImage> {
  const check = await validateImageFile(file);
  if (!check.valid) {
    throw new Error(check.error);
  }

  // Always rename uploaded files using a cryptographic UUID + validated extension
  const uuid =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${id}-${Date.now()}`;
  const safeFileName = `${uuid}.${check.ext}`;
  const cleanCaption = file.name.replace(/\.[^.]+$/, "").slice(0, 120);

  if (isSupabaseConfigured) {
    const { error: uploadError } = await supabase.storage
      .from("gallery")
      .upload(safeFileName, file, {
        cacheControl: "3600",
        upsert: false,
        contentType: file.type,
      });

    if (uploadError) {
      throw new Error(`Upload failed: ${uploadError.message}`);
    }

    const { data } = supabase.storage.from("gallery").getPublicUrl(safeFileName);

    return {
      id,
      src: data.publicUrl,
      caption: cleanCaption,
    };
  }

  try {
    const storageRef = ref(storage, `gallery/${safeFileName}`);
    await uploadBytes(storageRef, file, { contentType: file.type });
    const src = await getDownloadURL(storageRef);
    return {
      id,
      src,
      caption: cleanCaption,
    };
  } catch {
    throw new Error(
      "Image storage is not configured. Check Supabase or Firebase Storage settings.",
    );
  }
}

/**
 * Safely delete an image from Storage after strictly validating the target URL and basename
 * to prevent path traversal or arbitrary object references.
 */
export async function deleteGalleryImage(src: string): Promise<void> {
  try {
    const parsed = new URL(src);
    if (parsed.protocol !== "https:") return;

    const supabaseMarker = "/storage/v1/object/public/gallery/";
    if (parsed.pathname.includes(supabaseMarker)) {
      const configuredUrl = ((import.meta.env["VITE_SUPABASE_URL"] as string | undefined) || "").trim();
      if (configuredUrl) {
        const expectedHost = new URL(configuredUrl).host;
        if (parsed.host !== expectedHost) return;
      }

      const rawObject = parsed.pathname.split(supabaseMarker)[1] ?? "";
      const decoded = decodeURIComponent(rawObject);
      // Reject directory traversal, slashes, backslashes, or weird characters
      if (
        !decoded ||
        decoded.includes("..") ||
        decoded.includes("/") ||
        decoded.includes("\\") ||
        !SAFE_STORAGE_FILENAME_RE.test(decoded)
      ) {
        return;
      }

      await supabase.storage.from("gallery").remove([decoded]);
      return;
    }

    if (
      parsed.host.endsWith(".firebasestorage.app") ||
      parsed.host === "firebasestorage.googleapis.com"
    ) {
      const fileRef = ref(storage, src);
      await deleteObject(fileRef);
    }
  } catch {
    // Invalid URL or already deleted — ignore safely.
  }
}

export const adminStorage = {
  saveEvents: (data: CommunityEvent[]) => writeDoc("events", data),
  savePastEvents: (data: CommunityEvent[]) => writeDoc("pastEvents", data),
  saveWeeklyRhythm: (data: WeeklySlot[]) => writeDoc("weeklyRhythm", data),
  saveGallery: (data: GalleryImage[]) => writeDoc("gallery", data),
};
