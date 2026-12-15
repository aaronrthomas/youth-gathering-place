import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, useEffect, useMemo } from "react";
import {
  MapPin,
  CheckCircle2,
  Clock,
  Search,
  Route as RouteIcon,
  Home,
  Check,
  ChevronRight,
  Sparkles,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
} from "lucide-react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { site } from "@/data/site";
import { LiveVanMap } from "@/components/LiveVanMap";
import type { RouteDoc } from "@/components/RouteTracker";
import { buildBreadcrumbJsonLd, buildSeoHead, resolveSiteUrl } from "@/lib/seo";

export const Route = createFileRoute("/tracker")({
  head: () =>
    buildSeoHead({
      title: `Live Carol Van & Route Tracker — ${site.name}, ${site.place}`,
      description: `Track the St. Thomas Mar Thoma Church, ${site.place} Christmas Carol van live on an interactive map, view visited homes, and see which stop is next in real time.`,
      path: "/tracker",
      keywords:
        "Live Carol Van Tracker Pattor, Christmas Carol Van GPS Pattor, St. Thomas Mar Thoma Carol Route",
      jsonLd: [
        buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Live Carol Van & Route Tracker", path: "/tracker" },
        ]),
        {
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: `Live Carol Van & Route Tracker — ${site.name}, ${site.place}`,
          applicationCategory: "NavigationApplication",
          operatingSystem: "All",
          url: resolveSiteUrl("/tracker"),
          description:
            "Real-time Christmas Carol van GPS tracking and parish house visitation progress map for St. Thomas Mar Thoma Church, Pattor.",
        },
      ],
    }),
  component: PublicTrackerPage,
});

const FS = "siteData";
const DOC_ROUTES = "routeTracker";

function PublicTrackerPage() {
  const [routes, setRoutes] = useState<RouteDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    const unsub = onSnapshot(doc(db, FS, DOC_ROUTES), (snap) => {
      const data = snap.exists() ? (snap.data()["routes"] as RouteDoc[]) : [];
      setRoutes(data);
      if (data.length > 0 && !selectedRouteId) {
        // Automatically select the first active route or first route
        const active = data.find((r) => r.stops.some((s) => !s.visited)) || data[0];
        if (active) setSelectedRouteId(active.id);
      }
      setLoading(false);
    }, () => {
      setLoadError(true);
      setLoading(false);
    });
    return unsub;
  }, [selectedRouteId]);

  const activeRoute = useMemo(() => {
    return routes.find((r) => r.id === selectedRouteId) || routes[0] || null;
  }, [routes, selectedRouteId]);

  const stats = useMemo(() => {
    if (!activeRoute) return { total: 0, done: 0, pct: 0, nextIdx: -1, currentStop: null, nextStop: null };
    const total = activeRoute.stops.length;
    const done = activeRoute.stops.filter((s) => s.visited).length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const nextIdx = activeRoute.stops.findIndex((s) => !s.visited);
    const lastVisitedIdx = [...activeRoute.stops].reverse().findIndex((s) => s.visited);
    const currentStop = lastVisitedIdx >= 0 ? activeRoute.stops[activeRoute.stops.length - 1 - lastVisitedIdx] : null;
    const nextStop = nextIdx >= 0 ? activeRoute.stops[nextIdx] : null;
    return { total, done, pct, nextIdx, currentStop, nextStop };
  }, [activeRoute]);

  const filteredStops = useMemo(() => {
    if (!activeRoute) return [];
    if (!searchQuery.trim()) return activeRoute.stops;
    const q = searchQuery.toLowerCase();
    return activeRoute.stops.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.address && s.address.toLowerCase().includes(q))
    );
  }, [activeRoute, searchQuery]);

  return (
    <div className="min-h-screen bg-background pb-20">
      {/* Hero Header */}
      <section className="border-b border-border bg-gradient-to-b from-primary/10 via-background to-background py-10 sm:py-16">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
              <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
              Live Visitation Tracker
            </span>
            <span className="text-xs text-muted-foreground">
              Updates in real-time as team visits homes
            </span>
          </div>

          <h1 className="mt-3 font-serif text-3xl font-normal text-foreground sm:text-5xl">
            Route Map & Live Progress
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground sm:text-base">
            Track our youth team's progress across member homes in {site.place}. See which houses have been visited, who is up next, and where the team is right now.
          </p>

          {/* Route selector if multiple routes exist */}
          {routes.length > 1 && (
            <div className="mt-6 flex flex-wrap gap-2">
              {routes.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRouteId(r.id)}
                  className={`rounded-xl px-4 py-2 text-xs font-medium transition ${
                    activeRoute?.id === r.id
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "border border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {r.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
        <div className="space-y-8">
          <LiveVanMap key={activeRoute?.id ?? "christmas-carol-van"} route={activeRoute} />

          {loadError ? (
            <p role="alert" className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
              Could not load house visit list. Reload to try again.
            </p>
          ) : loading ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card py-10 text-center">
              <RefreshCw className="h-5 w-5 animate-spin text-primary" />
              <p className="text-xs text-muted-foreground">Loading route stops…</p>
            </div>
          ) : !activeRoute ? (
            <div className="rounded-3xl border border-dashed border-border p-10 text-center">
              <RouteIcon className="mx-auto mb-3 h-10 w-10 text-muted-foreground/30" />
              <h3 className="font-serif text-xl text-foreground">No House Visit List Published</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                The live Christmas Carol van map above updates automatically whenever the van is on the road.
              </p>
              <div className="mt-5">
                <Link
                  to="/"
                  className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                >
                  Return to Home
                </Link>
              </div>
            </div>
          ) : (
            <>
              {/* Live Status Summary Card */}
            <div className="rounded-3xl border border-border bg-card p-5 sm:p-8 shadow-sm">
              <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div>
                  <span className="text-xs uppercase tracking-widest text-primary font-semibold">
                    Current Route
                  </span>
                  <h2 className="font-serif text-2xl font-medium text-foreground sm:text-3xl">
                    {activeRoute.name}
                  </h2>
                  {activeRoute.description && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {activeRoute.description}
                    </p>
                  )}
                </div>

                {/* Next house beacon */}
                {stats.nextStop ? (
                  <div className="flex items-center gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:p-5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md animate-pulse">
                      <Home className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-primary font-bold">
                        Visiting Next
                      </p>
                      <h4 className="font-serif text-lg font-medium text-foreground">
                        {stats.nextStop.name}
                      </h4>
                      {stats.nextStop.address && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1">
                          <MapPin className="h-3 w-3" /> {stats.nextStop.address}
                        </p>
                      )}
                    </div>
                  </div>
                ) : stats.total > 0 && stats.pct === 100 ? (
                  <div className="flex items-center gap-3 rounded-2xl border border-green-200 bg-green-50/70 p-4 text-green-800 dark:border-green-800 dark:bg-green-950/30 dark:text-green-300">
                    <CheckCircle2 className="h-8 w-8 text-green-600 shrink-0" />
                    <div>
                      <h4 className="font-serif text-base font-medium">All Visits Completed!</h4>
                      <p className="text-xs">All {stats.total} homes have been visited on this route.</p>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Progress Bar & Counts */}
              <div className="mt-8 pt-6 border-t border-border">
                <div className="mb-2 flex items-center justify-between text-xs sm:text-sm font-medium">
                  <span className="text-foreground">
                    <strong>{stats.done}</strong> of <strong>{stats.total}</strong> homes visited
                  </span>
                  <span className="text-primary font-bold">{stats.pct}% Complete</span>
                </div>
                <div className="h-3 overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-700 ease-out"
                    style={{ width: `${stats.pct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Find my home search */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="font-serif text-2xl text-foreground">
                Route Stops & Map Trail
              </h3>
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search family name or area…"
                  className="w-full rounded-xl border border-border bg-card py-2 pl-9 pr-4 text-xs text-foreground outline-none ring-ring transition focus:ring-2"
                />
              </div>
            </div>

            {/* Interactive Visual Route Trail */}
            <div className="relative space-y-4 before:absolute before:bottom-6 before:left-5 before:top-6 before:w-0.5 before:bg-border/70 sm:before:left-7">
              {filteredStops.map((stop, i) => {
                const originalIndex = activeRoute.stops.findIndex((s) => s.id === stop.id);
                const isNext = originalIndex === stats.nextIdx;
                const isVisited = stop.visited;
                const isUpcoming = !stop.visited && !isNext;

                return (
                  <div
                    key={stop.id}
                    className={`relative flex items-start gap-4 sm:gap-6 rounded-2xl border p-4 sm:p-5 transition ${
                      isVisited
                        ? "border-green-200/80 bg-green-50/40 dark:border-green-900/60 dark:bg-green-950/15"
                        : isNext
                        ? "border-primary/40 bg-primary/5 ring-2 ring-primary/20 shadow-md"
                        : "border-border bg-card hover:border-border/80"
                    }`}
                  >
                    {/* Visual node pin on path */}
                    <div
                      className={`relative z-10 flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-2xl text-xs sm:text-sm font-bold shadow-sm transition-transform ${
                        isVisited
                          ? "bg-green-600 text-white"
                          : isNext
                          ? "bg-primary text-primary-foreground scale-105 ring-4 ring-primary/20"
                          : "bg-secondary text-muted-foreground border border-border"
                      }`}
                    >
                      {isVisited ? (
                        <Check className="h-4 w-4 sm:h-5 sm:w-5 stroke-[2.5]" />
                      ) : (
                        originalIndex + 1
                      )}
                    </div>

                    {/* Content Details */}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4
                          className={`font-serif text-base sm:text-lg font-medium ${
                            isVisited
                              ? "text-muted-foreground line-through"
                              : "text-foreground"
                          }`}
                        >
                          {stop.name}
                        </h4>

                        {/* Status Badges */}
                        {isVisited && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-0.5 text-[11px] font-semibold text-green-800 dark:bg-green-900/40 dark:text-green-300">
                            <CheckCircle2 className="h-3 w-3" /> Visited
                          </span>
                        )}
                        {isNext && (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-bold text-primary-foreground animate-pulse shadow-sm">
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                            Up Next
                          </span>
                        )}
                        {isUpcoming && originalIndex > stats.nextIdx && stats.nextIdx >= 0 && (
                          <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground font-medium">
                            {originalIndex - stats.nextIdx === 1
                              ? "1 stop away"
                              : `${originalIndex - stats.nextIdx} stops away`}
                          </span>
                        )}
                      </div>

                      {/* Address / Landmark */}
                      {stop.address && (
                        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <MapPin className="h-3.5 w-3.5 text-primary shrink-0" />
                          <span>{stop.address}</span>
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                              `${stop.address}, Pattor, Kerala`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ml-1 text-[11px] text-primary hover:underline inline-flex items-center gap-0.5"
                          >
                            Map <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </div>
                      )}

                      {/* Visited Timestamp */}
                      {isVisited && stop.visitedAt && (
                        <p className="mt-1.5 flex items-center gap-1 text-xs text-green-700 dark:text-green-400 font-medium">
                          <Clock className="h-3 w-3" />
                          Visited at{" "}
                          {new Date(stop.visitedAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}

              {filteredStops.length === 0 && (
                <div className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                  No houses matched "{searchQuery}".
                </div>
              )}
            </div>

            {/* Parishioner Note & Privacy notice */}
            <div className="rounded-2xl border border-border bg-secondary/30 p-4 text-xs text-muted-foreground flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
              <span>
                Personal contact numbers are kept private for family safety. Only the visiting team can access telephone alerts through the admin portal.
              </span>
            </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
