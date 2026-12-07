import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Compass,
  ExternalLink,
  Gauge,
  LocateFixed,
  MapPin,
  Radio,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import type { LayerGroup, Map as LeafletMap, Marker } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { RouteDoc } from "@/components/RouteTracker";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import {
  CAROL_VAN_ID,
  estimateTravelMinutes,
  fetchLatestVanLocation,
  isMapPoint,
  isValidVanLocation,
  VAN_STALE_MS,
  type MapPoint,
  type VanLocationRow,
} from "@/lib/van-tracking";

const DEFAULT_CENTER: [number, number] = [9.217, 76.647];
const VAN_MARKER_HTML = `
  <div style="position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:44px;">
    <span style="position:absolute;inset:2px;border-radius:9999px;background:rgba(153,27,27,0.18);"></span>
    <span style="position:relative;display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:9999px;background:#8b1e24;border:2.5px solid #fef3c7;box-shadow:0 4px 12px rgba(0,0,0,0.28);color:#fff;">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M10 17h4V5H2v12h3"/>
        <path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1"/>
        <circle cx="7.5" cy="17.5" r="2.5"/>
        <circle cx="17.5" cy="17.5" r="2.5"/>
      </svg>
    </span>
    <span style="position:absolute;top:-2px;right:-2px;display:flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:9999px;background:#166534;border:1.5px solid #fff;font-size:9px;color:#fef3c7;font-weight:700;">★</span>
  </div>
`;

function VanMap({
  stops,
  van,
  hasLiveFix,
}: {
  stops: RouteDoc["stops"];
  van: MapPoint | null;
  hasLiveFix: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const stopsLayer = useRef<LayerGroup | null>(null);
  const vanMarker = useRef<Marker | null>(null);
  const animFrame = useRef<number | null>(null);
  const lastCenteredVan = useRef(false);
  const fittedStops = useRef(false);
  const [leaflet, setLeaflet] = useState<typeof import("leaflet")>();
  const [mapError, setMapError] = useState(false);
  const [road, setRoad] = useState<{ key: string; points: [number, number][] }>();

  const pins = useMemo(
    () =>
      stops.flatMap((stop, index) =>
        isMapPoint(stop.location)
          ? [{ ...stop.location, index, name: stop.name, visited: stop.visited }]
          : [],
      ),
    [stops],
  );
  const routeKey = pins.map((point) => `${point.lng},${point.lat}`).join(";");

  useEffect(() => {
    let cancelled = false;
    void import("leaflet")
      .then((library) => {
        if (cancelled || !container.current) return;
        const instance = library
          .map(container.current, { scrollWheelZoom: false })
          .setView(DEFAULT_CENTER, 13);
        map.current = instance;
        stopsLayer.current = library.layerGroup().addTo(instance);
        library
          .tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
            maxZoom: 19,
          })
          .addTo(instance);
        setLeaflet(library);
      })
      .catch(() => {
        if (!cancelled) setMapError(true);
      });

    return () => {
      cancelled = true;
      if (animFrame.current !== null) {
        cancelAnimationFrame(animFrame.current);
        animFrame.current = null;
      }
      vanMarker.current?.remove();
      vanMarker.current = null;
      map.current?.remove();
      map.current = null;
      stopsLayer.current = null;
      lastCenteredVan.current = false;
      fittedStops.current = false;
    };
  }, []);

  useEffect(() => {
    if (routeKey.split(";").length < 2) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    void fetch(
      `https://routing.openstreetmap.de/routed-car/route/v1/driving/${routeKey}?overview=full&geometries=geojson`,
      { signal: controller.signal },
    )
      .then(async (response) => {
        if (!response.ok) return;
        const result = await response.json();
        const coordinates = result.routes?.[0]?.geometry?.coordinates;
        if (!controller.signal.aborted && Array.isArray(coordinates) && coordinates.length > 1) {
          setRoad({
            key: routeKey,
            points: coordinates.map(([lng, lat]: [number, number]) => [lat, lng]),
          });
        }
      })
      .catch(() => {})
      .finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [routeKey]);

  // Draw route stops independently so live GPS updates never flicker route overlays.
  useEffect(() => {
    const instance = map.current;
    const overlays = stopsLayer.current;
    if (!leaflet || !instance || !overlays) return;
    overlays.clearLayers();

    const points = pins.map(({ lat, lng }) => [lat, lng] as [number, number]);
    const roadPoints = road?.key === routeKey ? road.points : null;
    if (points.length > 1) {
      leaflet
        .polyline(roadPoints ?? points, {
          color: "#8b1e24",
          weight: 4,
          opacity: 0.75,
          dashArray: roadPoints ? undefined : "7 9",
        })
        .addTo(overlays);
    }

    for (const pin of pins) {
      leaflet
        .circleMarker([pin.lat, pin.lng], {
          radius: 7,
          color: "#fff",
          weight: 2,
          fillOpacity: 1,
          fillColor: pin.visited ? "#166534" : "#64748b",
        })
        .addTo(overlays)
        .bindTooltip(`Stop ${pin.index + 1}: ${pin.name} · ${pin.visited ? "Visited" : "Upcoming"}`);
    }

    if (!fittedStops.current && !lastCenteredVan.current && points.length > 0) {
      instance.fitBounds(leaflet.latLngBounds(points), { padding: [36, 36], maxZoom: 16 });
      fittedStops.current = true;
    }
  }, [leaflet, pins, road, routeKey]);

  // Create, smoothly animate, or remove the custom Christmas Carol van marker.
  useEffect(() => {
    const instance = map.current;
    if (!leaflet || !instance) return;

    if (!van || !hasLiveFix) {
      if (animFrame.current !== null) {
        cancelAnimationFrame(animFrame.current);
        animFrame.current = null;
      }
      vanMarker.current?.remove();
      vanMarker.current = null;
      return;
    }

    const targetLatLng = leaflet.latLng(van.lat, van.lng);

    if (!vanMarker.current) {
      vanMarker.current = leaflet
        .marker(targetLatLng, {
          zIndexOffset: 1000,
          title: "Christmas Carol Van",
          icon: leaflet.divIcon({
            className: "",
            iconSize: [44, 44],
            iconAnchor: [22, 22],
            html: VAN_MARKER_HTML,
          }),
        })
        .addTo(instance)
        .bindTooltip("Christmas Carol Van · Live");

      if (!lastCenteredVan.current) {
        if (pins.length > 0) {
          const bounds = leaflet.latLngBounds([
            [van.lat, van.lng],
            ...pins.map((p) => [p.lat, p.lng] as [number, number]),
          ]);
          instance.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
        } else {
          instance.setView(targetLatLng, 16, { animate: true });
        }
        lastCenteredVan.current = true;
      }
      return;
    }

    const startLatLng = vanMarker.current.getLatLng();
    if (startLatLng.lat === targetLatLng.lat && startLatLng.lng === targetLatLng.lng) {
      return;
    }

    if (animFrame.current !== null) {
      cancelAnimationFrame(animFrame.current);
    }

    const durationMs = 750;
    const startTime = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      const lat = startLatLng.lat + (targetLatLng.lat - startLatLng.lat) * eased;
      const lng = startLatLng.lng + (targetLatLng.lng - startLatLng.lng) * eased;
      vanMarker.current?.setLatLng([lat, lng]);
      if (progress < 1) {
        animFrame.current = requestAnimationFrame(step);
      } else {
        animFrame.current = null;
      }
    };

    animFrame.current = requestAnimationFrame(step);
  }, [leaflet, van, hasLiveFix, pins]);

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl border border-border bg-secondary/40">
        <div
          ref={container}
          aria-label="Live Christmas Carol van OpenStreetMap"
          className="isolate h-[23rem] w-full sm:h-[30rem] lg:h-[34rem]"
        />
        {van && hasLiveFix && (
          <button
            type="button"
            onClick={() => map.current?.setView([van.lat, van.lng], 16, { animate: true })}
            className="absolute bottom-3 right-3 z-[400] inline-flex items-center gap-1.5 rounded-full border border-border bg-card/95 px-3.5 py-2 text-xs font-semibold text-foreground shadow-md backdrop-blur transition hover:border-primary hover:text-primary"
          >
            <LocateFixed className="h-3.5 w-3.5 text-primary" />
            Center on Van
          </button>
        )}
      </div>

      {mapError && (
        <p role="alert" className="text-xs text-destructive">
          Unable to load OpenStreetMap tiles. Please refresh to try again.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#8b1e24] ring-2 ring-amber-200" />
          Christmas Carol Van
        </span>
        {pins.length > 0 && (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-green-700" />
              Visited stop
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-500" />
              Upcoming stop
            </span>
          </>
        )}
      </div>
    </div>
  );
}

export function LiveVanMap({ route = null }: { route?: RouteDoc | null }) {
  const [vanRow, setVanRow] = useState<VanLocationRow | null>(null);
  const [connection, setConnection] = useState<"loading" | "ready" | "error">("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [retryCount, setRetryCount] = useState(0);

  const loadInitial = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setConnection("error");
      setErrorMessage("Live tracking backend is not configured yet.");
      return;
    }

    try {
      const latest = await fetchLatestVanLocation(CAROL_VAN_ID);
      setVanRow(latest);
      setConnection("ready");
      setErrorMessage(null);
      setClock(Date.now());
    } catch {
      setConnection("error");
      setErrorMessage("Could not connect to live tracking updates. Please try again.");
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    let active = true;
    let lastRealtimeAt = 0;

    const syncLatest = async () => {
      if (!active) return;
      await loadInitial();
    };

    void syncLatest();

    if (!isSupabaseConfigured) {
      return () => {
        active = false;
        window.clearInterval(timer);
      };
    }

    // Fallback poll ensures the map recovers promptly if a WebSocket message is missed or the tab wakes up.
    const fallbackPoll = window.setInterval(() => {
      if (Date.now() - lastRealtimeAt > 12_000) {
        void syncLatest();
      }
    }, 10_000);

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === "visible") {
        void syncLatest();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityOrOnline);
    window.addEventListener("online", handleVisibilityOrOnline);

    const channel = supabase
      .channel(`van-locations-${CAROL_VAN_ID}-${retryCount}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "van_locations",
          filter: `van_id=eq.${CAROL_VAN_ID}`,
        },
        (payload) => {
          if (!active) return;
          lastRealtimeAt = Date.now();
          if (payload.eventType === "DELETE") {
            setVanRow(null);
            setConnection("ready");
            setErrorMessage(null);
            return;
          }
          const nextRow = payload.new as Partial<VanLocationRow> | undefined;
          if (isValidVanLocation(nextRow)) {
            setVanRow(nextRow);
            setConnection("ready");
            setErrorMessage(null);
            setClock(Date.now());
          }
        },
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === "SUBSCRIBED") {
          setConnection("ready");
          setErrorMessage(null);
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setConnection("error");
          setErrorMessage("Live Realtime connection interrupted. Reconnecting…");
        }
      });

    return () => {
      active = false;
      window.clearInterval(timer);
      window.clearInterval(fallbackPoll);
      document.removeEventListener("visibilitychange", handleVisibilityOrOnline);
      window.removeEventListener("online", handleVisibilityOrOnline);
      void supabase.removeChannel(channel);
    };
  }, [loadInitial, retryCount]);

  const updatedAtMillis = vanRow ? Date.parse(vanRow.updated_at) : undefined;
  const ageMillis = updatedAtMillis !== undefined ? Math.max(0, clock - updatedAtMillis) : null;
  const hasStarted = vanRow !== null && updatedAtMillis !== undefined;
  const isLive =
    connection !== "error" &&
    hasStarted &&
    ageMillis !== null &&
    ageMillis <= VAN_STALE_MS;
  const isTemporarilyUnavailable = hasStarted && ageMillis !== null && ageMillis > VAN_STALE_MS;

  const vanPoint: MapPoint | null =
    isLive && vanRow ? { lat: vanRow.latitude, lng: vanRow.longitude } : null;
  const googleMapsVanUrl =
    isLive && vanRow
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${vanRow.latitude},${vanRow.longitude}`)}`
      : null;

  const stops = route?.stops ?? [];
  const next = stops.find((stop) => !stop.visited);
  const destination = isMapPoint(next?.location)
    ? `${next.location.lat},${next.location.lng}`
    : next?.address && `${next.address}, Pattor, Kerala`;
  const eta =
    isLive && vanPoint && isMapPoint(next?.location)
      ? estimateTravelMinutes(vanPoint, next.location)
      : null;

  const arrival =
    eta === null || updatedAtMillis === undefined
      ? null
      : new Date(updatedAtMillis + eta * 60_000).toLocaleTimeString("en-IN", {
          hour: "numeric",
          minute: "2-digit",
          timeZone: "Asia/Kolkata",
        });

  const formattedTime =
    updatedAtMillis !== undefined
      ? new Date(updatedAtMillis).toLocaleTimeString("en-IN", {
          hour: "numeric",
          minute: "2-digit",
          second: "2-digit",
          timeZone: "Asia/Kolkata",
        }) + " IST"
      : "—";

  const relativeAge =
    ageMillis !== null
      ? ageMillis < 5_000
        ? "Just now"
        : `${Math.floor(ageMillis / 1000)}s ago`
      : null;

  return (
    <section
      aria-labelledby="live-van-title"
      className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-5 py-4 sm:px-7 sm:py-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-primary">
            {route ? route.name : "Christmas Carol GPS Feed"}
          </p>
          <h2
            id="live-van-title"
            className="mt-0.5 font-serif text-2xl font-medium tracking-wide text-foreground sm:text-3xl"
          >
            LIVE CAROL VAN TRACKING
          </h2>
        </div>

        {/* Status Pill & Google Maps Action */}
        <div className="flex flex-wrap items-center gap-2.5">
          {googleMapsVanUrl && (
            <a
              href={googleMapsVanUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90"
            >
              Track Van in Google Maps
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          {connection === "loading" && !hasStarted ? (
            <span
              role="status"
              className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary px-3.5 py-1.5 text-xs font-semibold text-muted-foreground"
            >
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Connecting
            </span>
          ) : connection === "error" ? (
            <span
              role="status"
              className="inline-flex items-center gap-2 rounded-full border border-destructive/30 bg-destructive/10 px-3.5 py-1.5 text-xs font-semibold text-destructive"
            >
              <WifiOff className="h-3.5 w-3.5" />
              Connection Issue
            </span>
          ) : isLive ? (
            <span
              role="status"
              className="inline-flex items-center gap-2 rounded-full border border-emerald-600/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
              </span>
              Live Tracking Active
            </span>
          ) : isTemporarilyUnavailable ? (
            <span
              role="status"
              className="inline-flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-500/10 px-3.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Offline / Unavailable
            </span>
          ) : (
            <span
              role="status"
              className="inline-flex items-center gap-2 rounded-full border border-border bg-secondary px-3.5 py-1.5 text-xs font-semibold text-muted-foreground"
            >
              <Radio className="h-3.5 w-3.5" />
              Standby
            </span>
          )}
        </div>
      </div>

      {/* Prominent Status Banner when not live */}
      {connection === "error" && errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-destructive/20 bg-destructive/5 px-5 py-3 text-xs font-medium text-destructive sm:px-7"
        >
          <span className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0" />
            {errorMessage}
          </span>
          <button
            type="button"
            onClick={() => setRetryCount((c) => c + 1)}
            className="rounded-lg border border-destructive/30 bg-background px-3 py-1 text-xs font-semibold text-destructive transition hover:bg-destructive/10"
          >
            Retry
          </button>
        </div>
      )}

      {connection === "ready" && !hasStarted && (
        <div
          role="status"
          className="flex items-center gap-2.5 border-b border-border bg-secondary/50 px-5 py-3.5 text-xs font-semibold tracking-wide text-foreground sm:px-7"
        >
          <Radio className="h-4 w-4 shrink-0 text-primary" />
          CAROL VAN TRACKING HAS NOT STARTED YET
        </div>
      )}

      {isTemporarilyUnavailable && (
        <div
          role="status"
          className="flex items-center gap-2.5 border-b border-amber-500/30 bg-amber-500/10 px-5 py-3.5 text-xs font-semibold tracking-wide text-amber-900 dark:text-amber-200 sm:px-7"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          LOCATION TEMPORARILY UNAVAILABLE
        </div>
      )}

      {/* Map-first Responsive Grid */}
      <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">
          <VanMap stops={stops} van={vanPoint} hasLiveFix={isLive} />
        </div>

        <aside className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-secondary/35 p-4 text-sm">
          <div className="space-y-4">
            <div>
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Compass className="h-3.5 w-3.5 text-primary" /> Coordinates
              </h3>
              {isLive && vanRow ? (
                <div className="mt-1.5 space-y-1 font-mono text-xs text-foreground">
                  <p>Lat: {vanRow.latitude.toFixed(6)}</p>
                  <p>Lng: {vanRow.longitude.toFixed(6)}</p>
                </div>
              ) : (
                <p className="mt-1.5 text-xs font-medium text-muted-foreground">
                  {isTemporarilyUnavailable
                    ? "LOCATION TEMPORARILY UNAVAILABLE"
                    : !hasStarted && connection === "ready"
                      ? "CAROL VAN TRACKING HAS NOT STARTED YET"
                      : "Waiting for live GPS signal"}
                </p>
              )}
            </div>

            <div className="border-t border-border pt-3.5">
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Clock className="h-3.5 w-3.5 text-primary" /> Last Updated
              </h3>
              <p className="mt-1.5 text-xs font-semibold text-foreground">{formattedTime}</p>
              {relativeAge && (
                <p className="mt-0.5 text-[11px] text-muted-foreground">{relativeAge}</p>
              )}
            </div>

            {isLive && vanRow && (vanRow.speed !== null || vanRow.accuracy !== null) && (
              <div className="border-t border-border pt-3.5">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <Gauge className="h-3.5 w-3.5 text-primary" /> Signal Telemetry
                </h3>
                <div className="mt-1.5 space-y-1 text-xs text-muted-foreground">
                  {vanRow.speed !== null && (
                    <p>Speed: {(vanRow.speed * 3.6).toFixed(1)} km/h</p>
                  )}
                  {vanRow.accuracy !== null && (
                    <p>GPS Accuracy: ±{vanRow.accuracy.toFixed(0)} m</p>
                  )}
                </div>
              </div>
            )}

            {route && (
              <div className="border-t border-border pt-3.5">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5 text-primary" /> Next Stop
                </h3>
                <p className="mt-1.5 break-words text-sm font-medium text-foreground">
                  {next?.name ?? "Round complete"}
                </p>
                {next && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {eta === null
                      ? "ETA available when van is live"
                      : `About ${eta} min driving · ${arrival} IST`}
                  </p>
                )}
                {destination && (
                  <a
                    className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    target="_blank"
                    rel="noopener noreferrer"
                    href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`}
                  >
                    Directions to next stop <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>

          <p className="border-t border-border pt-3 text-[11px] leading-relaxed text-muted-foreground">
            Map updates automatically in real time as the Christmas Carol van travels.
          </p>
        </aside>
      </div>
    </section>
  );
}
