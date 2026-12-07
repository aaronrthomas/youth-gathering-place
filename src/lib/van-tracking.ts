import { doc, type Timestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { supabase } from "@/lib/supabase";

export type MapPoint = { lat: number; lng: number };
export type VanLocation = MapPoint & {
  sessionId: string;
  updatedAt: Timestamp;
};

export type VanLocationRow = {
  van_id: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  speed: number | null;
  updated_at: string;
};

export const CAROL_VAN_ID = "christmas-carol-van";
export const VAN_UPDATE_MS = 10_000;
export const VAN_STALE_MS = 60_000;

export function vanLocationRef(routeId: string) {
  return doc(db, "vanLocations", routeId);
}

export function isMapPoint(point?: MapPoint | null): point is MapPoint {
  return (
    !!point &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}

export function isValidVanLocation(row?: Partial<VanLocationRow> | null): row is VanLocationRow {
  if (!row) return false;
  const { latitude, longitude, updated_at } = row;
  if (
    typeof latitude !== "number" ||
    typeof longitude !== "number" ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 ||
    (latitude === 0 && longitude === 0)
  ) {
    return false;
  }
  const parsedTime = typeof updated_at === "string" ? Date.parse(updated_at) : NaN;
  return Number.isFinite(parsedTime);
}

export async function fetchLatestVanLocation(vanId: string = CAROL_VAN_ID) {
  const { data, error } = await supabase
    .from("van_locations")
    .select("van_id, latitude, longitude, accuracy, speed, updated_at")
    .eq("van_id", vanId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return isValidVanLocation(data) ? data : null;
}

export function parseMapPoint(value: string): MapPoint | undefined {
  const [latitude, longitude, ...extra] = value.split(",").map((part) => part.trim());
  if (!latitude || !longitude || extra.length) return undefined;
  const point = { lat: Number(latitude), lng: Number(longitude) };
  return isMapPoint(point) ? point : undefined;
}

export function estimateTravelMinutes(from: MapPoint, to: MapPoint) {
  const radians = Math.PI / 180;
  const a =
    Math.sin(((to.lat - from.lat) * radians) / 2) ** 2 +
    Math.cos(from.lat * radians) *
      Math.cos(to.lat * radians) *
      Math.sin(((to.lng - from.lng) * radians) / 2) ** 2;
  const distanceKm = 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
  return Math.max(1, Math.ceil(((distanceKm * 1.3) / 25) * 60));
}
