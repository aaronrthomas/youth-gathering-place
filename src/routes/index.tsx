import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Clock, MapPin, Route as RouteIcon, CheckCircle2 } from "lucide-react";
import { useState, useEffect } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import heroImage from "@/assets/hero-church.jpg";
import { site, execom, formatEventDate } from "@/data/site";
import { useAdminData } from "@/hooks/useAdminData";
import type { RouteDoc } from "@/components/RouteTracker";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "St. Thomas Mar Thoma Youths Union, Pattor" },
      {
        name: "description",
        content:
          "The Christian youth fellowship of St. Thomas Mar Thoma Church, Pattor — Sunday worship, weekly meetings, events and how to join us.",
      },
      { property: "og:title", content: "St. Thomas Mar Thoma Yuvajana Sakhyam, Pattor" },
      {
        property: "og:description",
        content:
          "Sunday worship, weekly meetings and events of the youth fellowship at Pattor.",
      },
    ],
  }),
  component: Home,
});

function Home() {
  const { events, weeklyRhythm: liveRhythm } = useAdminData();
  const [liveRoute, setLiveRoute] = useState<RouteDoc | null>(null);
  const upcoming = events.slice(0, 3);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, "siteData", "routeTracker"), (snap) => {
      if (snap.exists()) {
        const routes = (snap.data()["routes"] as RouteDoc[]) || [];
        const active =
          routes.find((r) => r.stops.length > 0 && r.stops.some((s) => !s.visited)) ||
          routes[0] ||
          null;
        setLiveRoute(active);
      }
    });
    return unsub;
  }, []);

  const routeDoneCount = liveRoute ? liveRoute.stops.filter((s) => s.visited).length : 0;
  const routeTotal = liveRoute ? liveRoute.stops.length : 0;
  const nextStop = liveRoute ? liveRoute.stops.find((s) => !s.visited) : null;

  return (
    <div>
      <section className="relative min-h-[70vh] overflow-hidden sm:min-h-[75vh]">
        <img
          src={heroImage}
          alt="Morning light falling on the wooden pews of the church at Pattor"
          width={1600}
          height={1008}
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-background via-background/85 to-background/30" />
        <div className="relative mx-auto max-w-6xl px-5 py-20 sm:py-32 lg:py-40">
          <p className="text-xs uppercase tracking-[0.35em] text-primary">
            {site.place} · Mar Thoma Parish
          </p>
          <h1 className="mt-4 max-w-2xl font-serif text-3xl leading-tight text-foreground sm:mt-5 sm:text-5xl lg:text-6xl">
            {site.name}
          </h1>
          <p className="mt-4 max-w-xl text-sm text-muted-foreground sm:mt-5 sm:text-base lg:text-lg">
            {site.tagline}. We gather every Sunday for worship, stay back for our
            fellowship meeting, and serve the neighbourhood around Pattor through the year.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link
              to="/contact"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              Get in touch <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/events"
              className="inline-flex items-center justify-center gap-2 rounded-full border border-border bg-background/70 px-6 py-3 text-sm font-medium text-foreground transition-colors hover:border-primary hover:text-primary"
            >
              See what's coming up
            </Link>
            {liveRoute && (
              <Link
                to="/tracker"
                className="inline-flex items-center justify-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-6 py-3 text-sm font-medium text-primary transition-colors hover:bg-primary/20"
              >
                <RouteIcon className="h-4 w-4" /> Live Route Map
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Live Route Tracker Banner if route has stops */}
      {liveRoute && routeTotal > 0 && (
        <section className="border-b border-primary/20 bg-primary/5 py-3.5 px-4 sm:px-6">
          <div className="mx-auto flex max-w-6xl flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="relative flex h-3 w-3 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-green-500" />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
                  Live Visitation in Progress
                </p>
                <p className="text-xs sm:text-sm font-medium text-foreground truncate">
                  {liveRoute.name} — <strong>{routeDoneCount}</strong> of <strong>{routeTotal}</strong> homes visited
                  {nextStop ? ` · Next: ${nextStop.name}` : " · Complete! 🎉"}
                </p>
              </div>
            </div>
            <Link
              to="/tracker"
              className="inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition shadow-sm"
            >
              Open Live Map <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </section>
      )}

      <section className="border-y border-border bg-secondary/50">
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-12 sm:grid-cols-2 sm:gap-8 sm:py-14 lg:grid-cols-3">
          {liveRhythm.map((slot) => (
            <div key={slot.title}>
              <p className="text-xs uppercase tracking-[0.25em] text-primary">
                {slot.day} · {slot.time}
              </p>
              <h3 className="mt-2 font-serif text-xl text-foreground">{slot.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{slot.detail}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-serif text-3xl text-foreground">Upcoming gatherings</h2>
          <Link to="/events" className="text-sm text-primary hover:underline">
            All events
          </Link>
        </div>
        <div className="mt-8 grid gap-6 sm:grid-cols-2 md:grid-cols-3">
          {upcoming.map((ev) => (
            <article
              key={ev.id}
              className="rounded-2xl border border-border bg-card p-6 transition-shadow hover:shadow-lg"
            >
              <p className="text-xs uppercase tracking-[0.2em] text-primary">
                {formatEventDate(ev.date)}
              </p>
              <h3 className="mt-3 font-serif text-xl text-card-foreground">{ev.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{ev.description}</p>
              <div className="mt-4 space-y-1 text-xs text-muted-foreground">
                <p className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-primary" /> {ev.time}
                </p>
                <p className="flex items-center gap-2">
                  <MapPin className="h-3.5 w-3.5 text-primary" /> {ev.place}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="border-t border-border bg-secondary/40">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-16 sm:py-20 md:grid-cols-2 md:gap-10">
          <div>
            <h2 className="font-serif text-3xl text-foreground">Who we are</h2>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              The Yuvajana Sakhyam is the youth wing of our parish — students, working
              young people and newly married members who share worship, study and service.
              Meetings follow the Sunday service, and everyone from the parish and around
              Pattor is welcome to join us.
            </p>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              Through the year we lead Youth Sunday, run Bible study and quiz programmes,
              organise camps and take part in charity work across the ward.
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-8">
            <h3 className="font-serif text-xl text-card-foreground">
              This year's executive committee
            </h3>
            <ul className="mt-5 space-y-2 text-sm text-muted-foreground">
              {execom.slice(0, 5).map((m) => (
                <li key={m.role} className="flex justify-between gap-4 border-b border-border/60 pb-2">
                  <span>{m.role}</span>
                  <span className="text-foreground">{m.name}</span>
                </li>
              ))}
            </ul>
            <Link
              to="/execom"
              className="mt-6 inline-flex items-center gap-2 text-sm text-primary hover:underline"
            >
              Meet the full committee <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
