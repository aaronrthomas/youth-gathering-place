import { createFileRoute } from "@tanstack/react-router";
import { execom } from "@/data/site";
import { buildBreadcrumbJsonLd, buildExecomJsonLd, buildSeoHead } from "@/lib/seo";

export const Route = createFileRoute("/execom")({
  head: () =>
    buildSeoHead({
      title: "Executive Committee (Execom) — St. Thomas Mar Thoma Yuvajana Sakhyam, Pattor",
      description:
        "Meet the parish clergy and elected Executive Committee office bearers leading St. Thomas Mar Thoma Youths Union (Yuvajana Sakhyam), Pattor.",
      path: "/execom",
      keywords:
        "Yuvajana Sakhyam Pattor Execom, St. Thomas Mar Thoma Church Pattor Vicar, Youth Committee Pattor",
      jsonLd: [
        buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Executive Committee", path: "/execom" },
        ]),
        buildExecomJsonLd(),
      ],
    }),
  component: ExecomPage,
});

function initials(name: string) {
  return name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function ExecomPage() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-5 sm:py-16">
      <h1 className="font-serif text-3xl text-foreground sm:text-4xl">Executive committee</h1>
      <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
        Members elected by the fellowship to plan our meetings, lead worship and coordinate
        the year's programmes.
      </p>

      <div className="mt-10 grid items-stretch gap-5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
        {execom.map((m, i) => (
          <article
            key={`${m.role}-${i}`}
            className="flex flex-col rounded-2xl border border-border bg-card p-6 text-center transition-shadow hover:shadow-lg"
          >
            <div className="mx-auto h-20 w-20 overflow-hidden rounded-2xl border border-primary/30 bg-primary/10 sm:h-24 sm:w-24">
              {m.photo ? (
                <img
                  src={m.photo}
                  alt={m.name}
                  className="h-full w-full object-cover object-top"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center font-serif text-2xl text-primary">
                  {initials(m.name)}
                </div>
              )}
            </div>
            <h2 className="mt-4 font-serif text-lg text-card-foreground">{m.name}</h2>
            <p className="mt-1 text-xs uppercase tracking-[0.2em] text-primary">{m.role}</p>
            {m.note && <p className="mt-2 text-sm text-muted-foreground">{m.note}</p>}
          </article>
        ))}
      </div>
    </div>
  );
}
