import { events, execom, site, weeklyRhythm } from "@/data/site";

const DEFAULT_KEYWORDS = [
  "St. Thomas Mar Thoma Youths Union",
  "St. Thomas Mar Thoma Youths Union Pattoor",
  "St. Thomas Mar Thoma Yuvajana Sakhyam",
  "St. Thomas Mar Thoma Yuvajana Sakhyam Pattoor",
  "Yuvajana Sakhyam Pattor",
  "Yuvajana Sakhyam Pattoor",
  "St. Thomas Mar Thoma Church Pattor",
  "St. Thomas Mar Thoma Syrian Church Pattoor",
  "Pattor Church Youth",
  "Pattoor Thiruvananthapuram Church Youth",
  "Mar Thoma Youth Fellowship Trivandrum Kerala",
  "Live Carol Van Tracker Pattor",
  "Live Carol Van Tracker Pattoor",
  "STMYU Pattor",
  "STMYS Pattoor",
].join(", ");

const DEFAULT_SITE_ORIGIN = "https://stmyspattoor.vercel.app";

export function getConfiguredSiteOrigin(): string {
  const fromVite =
    typeof import.meta !== "undefined" && import.meta.env
      ? ((import.meta.env["VITE_SITE_URL"] as string | undefined) || "").trim()
      : "";
  const fromProc =
    typeof process !== "undefined" && process.env
      ? (process.env["VITE_SITE_URL"] || process.env["SITE_URL"] || "").trim()
      : "";
  const raw = fromVite || fromProc;
  if (raw && /^https?:\/\//i.test(raw)) {
    return raw.replace(/\/+$/, "");
  }
  return DEFAULT_SITE_ORIGIN;
}

export function resolveSiteUrl(path: string, explicitOrigin?: string): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const origin = explicitOrigin?.replace(/\/+$/, "") || getConfiguredSiteOrigin();
  return origin ? `${origin}${cleanPath}` : cleanPath;
}

export function buildOrganizationJsonLd(origin?: string) {
  const baseUrl = origin?.replace(/\/+$/, "") || getConfiguredSiteOrigin() || undefined;
  const imageUrl = resolveSiteUrl("/og-image.jpg", baseUrl);

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["Organization", "Church"],
        "@id": baseUrl ? `${baseUrl}/#organization` : "#organization",
        name: `${site.name}, ${site.place}`,
        alternateName: [
          "St. Thomas Mar Thoma Youths Union, Pattoor",
          "St. Thomas Mar Thoma Yuvajana Sakhyam, Pattor",
          "St. Thomas Mar Thoma Yuvajana Sakhyam, Pattoor",
          "STMYU Pattor",
          "STMYS Pattoor",
        ],
        description: `${site.tagline}. Christian youth fellowship of St. Thomas Mar Thoma Syrian Church, Pattoor (Pattor), Thiruvananthapuram, Kerala — Sunday worship, weekly Yuvajana Sakhyam meetings, community service, and live Christmas carol van tracking.`,
        url: baseUrl || "/",
        logo: resolveSiteUrl("/favicon.svg", baseUrl),
        image: imageUrl,
        email: site.email,
        telephone: site.phone,
        sameAs: [site.instagram],
        address: {
          "@type": "PostalAddress",
          streetAddress: "St. Thomas Mar Thoma Church, Pattoor, Vanchiyoor P.O.",
          addressLocality: "Thiruvananthapuram",
          addressRegion: "Kerala",
          postalCode: "695035",
          addressCountry: "IN",
        },
        openingHoursSpecification: [
          {
            "@type": "OpeningHoursSpecification",
            dayOfWeek: "Sunday",
            opens: "08:30",
            closes: "12:30",
          },
          {
            "@type": "OpeningHoursSpecification",
            dayOfWeek: "Wednesday",
            opens: "19:00",
            closes: "20:30",
          },
        ],
      },
      {
        "@type": "WebSite",
        "@id": baseUrl ? `${baseUrl}/#website` : "#website",
        name: `${site.name}, ${site.place}`,
        alternateName: "Yuvajana Sakhyam, Pattor",
        url: baseUrl || "/",
        publisher: {
          "@id": baseUrl ? `${baseUrl}/#organization` : "#organization",
        },
        inLanguage: "en-IN",
      },
    ],
  };
}

export function buildBreadcrumbJsonLd(
  items: { name: string; path: string }[],
  origin?: string,
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: resolveSiteUrl(item.path, origin),
    })),
  };
}

export function buildEventsJsonLd(origin?: string) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `Upcoming Events — ${site.name}, ${site.place}`,
    itemListElement: events.map((ev, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: {
        "@type": "Event",
        name: ev.title,
        startDate: ev.date,
        description: ev.description,
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        eventStatus: "https://schema.org/EventScheduled",
        location: {
          "@type": "Place",
          name: ev.place,
          address: {
            "@type": "PostalAddress",
            streetAddress: "Pattoor, Vanchiyoor P.O.",
            addressLocality: "Thiruvananthapuram",
            addressRegion: "Kerala",
            postalCode: "695035",
            addressCountry: "IN",
          },
        },
        organizer: {
          "@type": "Organization",
          name: `${site.name}, ${site.place}`,
          url: resolveSiteUrl("/", origin),
        },
      },
    })),
  };
}

export function buildExecomJsonLd(origin?: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: `${site.name}, ${site.place}`,
    url: resolveSiteUrl("/execom", origin),
    member: execom.map((m) => ({
      "@type": "Person",
      name: m.name,
      jobTitle: m.role,
      ...(m.photo ? { image: resolveSiteUrl(m.photo, origin) } : {}),
    })),
  };
}

export function buildHomeFaqJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [
      {
        "@type": "Question",
        name: `When does ${site.name}, ${site.place} meet?`,
        acceptedAnswer: {
          "@type": "Answer",
          text: weeklyRhythm
            .map((w) => `${w.title}: ${w.day} at ${w.time} (${w.detail})`)
            .join(" "),
        },
      },
      {
        "@type": "Question",
        name: `Where is St. Thomas Mar Thoma Church, Pattor located?`,
        acceptedAnswer: {
          "@type": "Answer",
          text: site.address,
        },
      },
      {
        "@type": "Question",
        name: "How can parish families track the live Christmas Carol van?",
        acceptedAnswer: {
          "@type": "Answer",
          text: "Visitors can open the Live Route Tracker (/tracker) on the website to see the Christmas Carol van's real-time GPS location on an interactive OpenStreetMap along with visited and upcoming stops.",
        },
      },
    ],
  };
}

export function buildSeoHead({
  title,
  description,
  path,
  keywords,
  ogImage = "/og-image.jpg",
  ogType = "website",
  origin,
  jsonLd,
}: {
  title: string;
  description: string;
  path: string;
  keywords?: string;
  ogImage?: string;
  ogType?: "website" | "article";
  origin?: string;
  jsonLd?: Record<string, unknown> | Record<string, unknown>[];
}) {
  const canonicalUrl = resolveSiteUrl(path, origin);
  const imageUrl = resolveSiteUrl(ogImage, origin);
  const schemas = Array.isArray(jsonLd) ? jsonLd : jsonLd ? [jsonLd] : [];

  return {
    meta: [
      { title },
      { name: "description", content: description },
      {
        name: "keywords",
        content: keywords ? `${keywords}, ${DEFAULT_KEYWORDS}` : DEFAULT_KEYWORDS,
      },
      {
        name: "robots",
        content:
          "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
      },
      { property: "og:site_name", content: `${site.name}, ${site.place}` },
      { property: "og:locale", content: "en_IN" },
      { property: "og:type", content: ogType },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: canonicalUrl },
      { property: "og:image", content: imageUrl },
      {
        property: "og:image:alt",
        content: `${site.name}, ${site.place} — St. Thomas Mar Thoma Church`,
      },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: imageUrl },
    ],
    links: [{ rel: "canonical", href: canonicalUrl }],
    scripts: schemas.map((schema) => ({
      type: "application/ld+json",
      children: JSON.stringify(schema),
    })),
  };
}
