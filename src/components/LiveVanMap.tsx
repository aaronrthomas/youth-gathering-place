import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, BusFront, MapPin, Radio } from "lucide-react";
import { onSnapshot } from "firebase/firestore";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { RouteDoc } from "@/components/RouteTracker";
import {
  estimateTravelMinutes,
  isMapPoint,
  VAN_STALE_MS,
  vanLocationRef,
  type MapPoint,
  type VanLocation,
} from "@/lib/van-tracking";

function VanMap({ stops, van }: { stops: RouteDoc["stops"]; van: MapPoint | null }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layers = useRef<LayerGroup | null>(null);
  const fitted = useRef(false);
  const [leaflet, setLeaflet] = useState<typeof import("leaflet")>();
  const [error, setError] = useState(false);
  const [road, setRoad] = useState<{ key: string; points: [number, number][] }>();
  const pins = useMemo(
    () =>
      stops.flatMap((stop, index) =>
        isMapPoint(stop.location) ? [{ ...stop.location, index, visited: stop.visited }] : [],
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
          .setView([8.49, 76.94], 12);
        map.current = instance;
        layers.current = library.layerGroup().addTo(instance);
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
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      layers.current = null;
      fitted.current = false;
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

  useEffect(() => {
    const instance = map.current;
    const overlays = layers.current;
    if (!leaflet || !instance || !overlays) return;
    overlays.clearLayers();
    const points = pins.map(({ lat, lng }) => [lat, lng] as [number, number]);
    const roadPoints = road?.key === routeKey ? road.points : null;
    if (points.length > 1) {
      leaflet
        .polyline(roadPoints ?? points, {
          color: "#6366f1",
          weight: 5,
          opacity: 0.9,
          dashArray: roadPoints ? undefined : "7 9",
        })
        .addTo(overlays);
    }
    for (const pin of pins) {
      leaflet
        .circleMarker([pin.lat, pin.lng], {
          radius: 8,
          color: "#fff",
          weight: 2,
          fillOpacity: 1,
          fillColor: pin.visited ? "#16a34a" : "#64748b",
        })
        .addTo(overlays)
        .bindTooltip(`Stop ${pin.index + 1} · ${pin.visited ? "Visited" : "Upcoming"}`);
    }
    if (van) {
      points.push([van.lat, van.lng]);
      leaflet
        .marker([van.lat, van.lng], {
          zIndexOffset: 1000,
          title: "Carol van",
          icon: leaflet.divIcon({
            className: "",
            iconSize: [36, 36],
            iconAnchor: [18, 18],
            html: '<span class="flex size-9 items-center justify-center rounded-full border-2 border-white bg-indigo-600 text-base shadow-lg">🚐</span>',
          }),
        })
        .addTo(overlays)
        .bindTooltip("Carol van");
    }
    if (!fitted.current && points.length) {
      instance.fitBounds(leaflet.latLngBounds(points), { padding: [35, 35], maxZoom: 16 });
      fitted.current = true;
    }
  }, [leaflet, pins, road, routeKey, van]);

  return (
    <>
      <div
        ref={container}
        aria-label="Carol van and route map"
        className="isolate h-[22rem] rounded-xl bg-slate-100 sm:h-[30rem]"
      />
      {van && (
        <button
          type="button"
          className="mt-2 text-xs font-medium text-primary hover:underline"
          onClick={() => map.current?.setView([van.lat, van.lng], 16)}
        >
          Center on van
        </button>
      )}
      {error && (
        <p role="status" className="text-sm">
          The map could not load.
        </p>
      )}
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted-foreground">
        <span>🟢 Visited</span>
        <span>⚫ Upcoming</span>
        <span>🚐 Carol van</span>
        {pins.length > 1 && (
          <span>
            {road?.key === routeKey ? "Planned driving route" : "Dashed line shows the stop order"}
          </span>
        )}
        {pins.length !== stops.length && (
          <span>
            {pins.length} of {stops.length} stops mapped
          </span>
        )}
      </p>
    </>
  );
}

export function LiveVanMap({ route }: { route: RouteDoc }) {
  const [location, setLocation] = useState<VanLocation | null>(null);
  const [connection, setConnection] = useState<"loading" | "ready" | "error">("loading");
  const [clock, setClock] = useState(Date.now);

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 5000);
    const unsubscribe = onSnapshot(
      vanLocationRef(route.id),
      { includeMetadataChanges: true },
      (snapshot) => {
        const value = snapshot.data() as VanLocation | undefined;
        setLocation(isMapPoint(value) && value.updatedAt ? value : null);
        setConnection(snapshot.metadata.fromCache ? "loading" : "ready");
        setClock(Date.now());
      },
      () => setConnection("error"),
    );
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [route.id]);

  const updatedAt = location?.updatedAt.toMillis();
  const live =
    connection === "ready" && updatedAt !== undefined && clock - updatedAt < VAN_STALE_MS;
  const next = route.stops.find((stop) => !stop.visited);
  const destination = isMapPoint(next?.location)
    ? `${next.location.lat},${next.location.lng}`
    : next?.address && `${next.address}, Pattor, Kerala`;
  const eta =
    live && location && isMapPoint(next?.location)
      ? estimateTravelMinutes(location, next.location)
      : null;

  const arrival =
    eta === null || updatedAt === undefined
      ? null
      : new Date(updatedAt + eta * 60_000).toLocaleTimeString("en-IN", {
          hour: "numeric",
          minute: "2-digit",
          timeZone: "Asia/Kolkata",
        });

  return (
    <section
      aria-labelledby="live-van-title"
      className="overflow-hidden rounded-3xl border border-border bg-card shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-slate-950 px-5 py-5 text-white sm:px-7">
        <div>
          <p className="text-xs text-slate-300">{route.name}</p>
          <h2 id="live-van-title" className="mt-1 flex items-center gap-2 font-serif text-2xl">
            <BusFront size={22} /> Live Van Tracking
          </h2>
        </div>
        <span
          role="status"
          className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${live ? "bg-emerald-400/15 text-emerald-300" : "bg-slate-800 text-slate-200"}`}
        >
          <Radio size={14} />{" "}
          {live ? "Live" : connection === "loading" && !location ? "Connecting" : "Offline"}
        </span>
      </div>
      <div className="grid gap-5 p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="min-w-0">
          <VanMap stops={route.stops} van={live ? location : null} />
        </div>
        <div className="space-y-4 rounded-xl bg-secondary/50 p-4 text-sm">
          <div>
            <h3 className="flex items-center gap-1.5 font-semibold">
              <MapPin size={15} /> Van location
            </h3>
            <p className="mt-1 text-muted-foreground">
              {live && location
                ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`
                : connection === "error"
                  ? "Live updates unavailable"
                  : "No recent GPS signal"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Last updated{" "}
              {updatedAt === undefined
                ? "—"
                : new Date(updatedAt).toLocaleTimeString("en-IN", {
                    hour: "numeric",
                    minute: "2-digit",
                    second: "2-digit",
                    timeZone: "Asia/Kolkata",
                  }) + " IST"}
            </p>
          </div>
          <div className="border-t border-border pt-4">
            <h3 className="font-semibold">Next stop</h3>
            <p className="mt-1 break-words">{next?.name ?? "Round complete"}</p>
            {next && (
              <p className="mt-2 text-xs text-muted-foreground">
                {eta === null
                  ? "ETA unavailable"
                  : `About ${eta} min driving · ${arrival} IST (excludes time at stops)`}
              </p>
            )}
            {destination && (
              <a
                className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                target="_blank"
                rel="noopener noreferrer"
                href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`}
              >
                Directions to next stop <ArrowUpRight size={14} />
              </a>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
