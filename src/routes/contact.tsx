import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { MapPin, Phone, Mail, Instagram, MessageCircle, AlertCircle } from "lucide-react";
import { site, weeklyRhythm } from "@/data/site";
import { ContactFormSchema, isSafeExternalHttpUrl } from "@/lib/validation";
import { buildBreadcrumbJsonLd, buildSeoHead, resolveSiteUrl } from "@/lib/seo";

export const Route = createFileRoute("/contact")({
  head: () =>
    buildSeoHead({
      title: "Contact & Join Us — St. Thomas Mar Thoma Yuvajana Sakhyam, Pattor",
      description:
        "Contact St. Thomas Mar Thoma Youths Union (Yuvajana Sakhyam), Pattoor, Thiruvananthapuram (695035) — Sunday timings, phone, WhatsApp, and inquiry form.",
      path: "/contact",
      keywords:
        "St. Thomas Mar Thoma Church Pattoor Address, Join Yuvajana Sakhyam Pattoor, Thiruvananthapuram Youth Fellowship Contact",
      jsonLd: [
        buildBreadcrumbJsonLd([
          { name: "Home", path: "/" },
          { name: "Contact & Join Us", path: "/contact" },
        ]),
        {
          "@context": "https://schema.org",
          "@type": "ContactPage",
          name: `Contact & Join Us — ${site.name}, ${site.place}`,
          url: resolveSiteUrl("/contact"),
          mainEntity: {
            "@type": "Church",
            name: `St. Thomas Mar Thoma Church, Pattoor`,
            telephone: site.phone,
            email: site.email,
            address: {
              "@type": "PostalAddress",
              streetAddress: "St. Thomas Mar Thoma Church, Pattoor, Vanchiyoor P.O.",
              addressLocality: "Thiruvananthapuram",
              addressRegion: "Kerala",
              postalCode: "695035",
              addressCountry: "IN",
            },
          },
        },
      ],
    }),
  component: ContactPage,
});

function ContactPage() {
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const fd = new FormData(e.currentTarget);
    const parsed = ContactFormSchema.safeParse({
      name: String(fd.get("name") ?? ""),
      contact: String(fd.get("contact") ?? ""),
      message: String(fd.get("message") ?? ""),
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Please check the fields and try again.");
      return;
    }
    setSent(true);
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-5 sm:py-16">
      <h1 className="font-serif text-3xl text-foreground sm:text-4xl">Join us</h1>
      <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
        Come for the Sunday service and stay back for our meeting, or send us a message and
        someone from the committee will get back to you.
      </p>

      <div className="mt-10 grid gap-10 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-7">
          {sent ? (
            <div className="py-10 text-center">
              <h2 className="font-serif text-2xl text-card-foreground">Thank you</h2>
              <p className="mt-3 text-sm text-muted-foreground">
                Your message has been noted. A committee member will contact you soon.
              </p>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="mt-6 text-sm text-primary hover:underline"
              >
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {formError && (
                <p className="flex items-center gap-1.5 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {formError}
                </p>
              )}
              <div>
                <label htmlFor="name" className="text-sm text-foreground">
                  Your name
                </label>
                <input
                  id="name"
                  name="name"
                  required
                  maxLength={100}
                  className="mt-2 w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                />
              </div>
              <div>
                <label htmlFor="contact" className="text-sm text-foreground">
                  Phone or email
                </label>
                <input
                  id="contact"
                  name="contact"
                  required
                  maxLength={120}
                  className="mt-2 w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                />
              </div>
              <div>
                <label htmlFor="message" className="text-sm text-foreground">
                  Message
                </label>
                <textarea
                  id="message"
                  name="message"
                  rows={5}
                  required
                  maxLength={2000}
                  className="mt-2 w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm text-foreground outline-none focus:border-primary"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-full bg-primary px-6 py-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                Send message
              </button>
            </form>
          )}
        </div>

        <div className="space-y-8">
          <div>
            <h2 className="font-serif text-2xl text-foreground">Where to find us</h2>
            <div className="mt-4 space-y-3 text-sm text-muted-foreground">
              <p className="flex gap-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                {site.address}
              </p>
              <p className="flex gap-3">
                <Phone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                {site.phone}
              </p>
              <p className="flex gap-3">
                <Mail className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                {site.email}
              </p>
            </div>
            <div className="mt-5 flex gap-3">
              {isSafeExternalHttpUrl(site.instagram) && (
                <a
                  href={site.instagram}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-xs text-foreground hover:border-primary hover:text-primary"
                >
                  <Instagram className="h-4 w-4" /> Instagram
                </a>
              )}
              {isSafeExternalHttpUrl(site.whatsapp) && (
                <a
                  href={site.whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-xs text-foreground hover:border-primary hover:text-primary"
                >
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-secondary/50 p-6">
            <h3 className="font-serif text-lg text-foreground">Weekly timings</h3>
            <ul className="mt-4 space-y-3 text-sm text-muted-foreground">
              {weeklyRhythm.map((slot) => (
                <li key={slot.title} className="flex justify-between gap-4">
                  <span>{slot.title}</span>
                  <span className="text-foreground">
                    {slot.day} {slot.time}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <p className="text-xs text-muted-foreground">
            Address, phone and social links are placeholders for now — send us the real ones
            and they will be updated.
          </p>
        </div>
      </div>
    </div>
  );
}
