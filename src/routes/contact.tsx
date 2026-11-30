import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import {
  MapPin,
  Phone,
  Mail,
  Instagram,
  MessageCircle,
  AlertCircle,
  Smartphone,
  Send,
  Check,
} from "lucide-react";
import { site, weeklyRhythm } from "@/data/site";
import { ContactFormSchema, isSafeExternalHttpUrl } from "@/lib/validation";

export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [
      { title: "Contact & Join Us — Yuvajana Sakhyam, Pattor" },
      {
        name: "description",
        content:
          "Reach the St. Thomas Mar Thoma Yuvajana Sakhyam at Pattor via WhatsApp, SMS, or message form.",
      },
      { property: "og:title", content: "Contact & Join Us — Yuvajana Sakhyam, Pattor" },
      {
        property: "og:description",
        content: "Get in touch with the youth fellowship at Pattor via WhatsApp, SMS, or message.",
      },
    ],
  }),
  component: ContactPage,
});

function ContactPage() {
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const cleanPhone = site.phone.replace(/[^0-9]/g, "");
  const targetPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

  function buildPayloadText(): string {
    const parts = [
      `Hi St. Thomas Mar Thoma Yuvajana Sakhyam!`,
      `Name: ${name.trim() || "Visitor"}`,
    ];
    if (contact.trim()) parts.push(`Contact: ${contact.trim()}`);
    if (message.trim()) parts.push(`\nMessage:\n${message.trim()}`);
    return parts.join("\n");
  }

  function handleSendWhatsApp() {
    if (!name.trim()) {
      setFormError("Please enter your name before sending via WhatsApp.");
      return;
    }
    setFormError(null);
    const body = buildPayloadText();
    const url = `https://wa.me/${targetPhone}?text=${encodeURIComponent(body)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    setSent(true);
  }

  function handleSendSms() {
    if (!name.trim()) {
      setFormError("Please enter your name before sending via SMS.");
      return;
    }
    setFormError(null);
    const body = buildPayloadText();
    const isIOS = typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent);
    const separator = isIOS ? "&" : "?";
    const url = `sms:+${targetPhone}${separator}body=${encodeURIComponent(body)}`;
    window.location.href = url;
    setSent(true);
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const parsed = ContactFormSchema.safeParse({
      name,
      contact,
      message,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Please check the fields and try again.");
      return;
    }
    setSent(true);
  }

  const directSmsUrl = (() => {
    const isIOS = typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent);
    const separator = isIOS ? "&" : "?";
    return `sms:+${targetPhone}${separator}body=${encodeURIComponent("Hi St. Thomas Mar Thoma Yuvajana Sakhyam! I would like to get in touch.")}`;
  })();

  const directWhatsAppUrl = `https://wa.me/${targetPhone}?text=${encodeURIComponent("Hi St. Thomas Mar Thoma Yuvajana Sakhyam! I would like to get in touch.")}`;

  return (
    <div className="mx-auto max-w-6xl px-4 py-12 sm:px-5 sm:py-16">
      <h1 className="font-serif text-3xl text-foreground sm:text-4xl">Join us & Contact</h1>
      <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
        Come for the Sunday service and stay back for our meeting, or reach out instantly via
        WhatsApp, SMS, or through the message form below.
      </p>

      {/* Instant Direct Messaging Bar */}
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <a
          href={directWhatsAppUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2.5 rounded-2xl border border-green-200 bg-green-50/70 p-4 text-xs font-semibold text-green-800 transition hover:bg-green-100 dark:border-green-800 dark:bg-green-950/30 dark:text-green-300 shadow-sm"
        >
          <MessageCircle className="h-5 w-5 text-green-600" />
          <span>Chat on WhatsApp ({site.phone})</span>
        </a>

        <a
          href={directSmsUrl}
          className="flex items-center justify-center gap-2.5 rounded-2xl border border-primary/20 bg-primary/5 p-4 text-xs font-semibold text-primary transition hover:bg-primary/10 shadow-sm"
        >
          <Smartphone className="h-5 w-5 text-primary" />
          <span>Send Direct SMS ({site.phone})</span>
        </a>

        <a
          href={`tel:${site.phone.replace(/[^0-9+]/g, "")}`}
          className="flex items-center justify-center gap-2.5 rounded-2xl border border-border bg-card p-4 text-xs font-semibold text-foreground transition hover:bg-secondary shadow-sm"
        >
          <Phone className="h-5 w-5 text-muted-foreground" />
          <span>Call Us ({site.phone})</span>
        </a>
      </div>

      <div className="mt-10 grid gap-10 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-7 shadow-sm">
          {sent ? (
            <div className="py-10 text-center">
              <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-green-100 text-green-600 dark:bg-green-950/50">
                <Check className="h-6 w-6" />
              </div>
              <h2 className="font-serif text-2xl text-card-foreground">Message Ready</h2>
              <p className="mt-3 text-sm text-muted-foreground">
                Thank you! If you clicked WhatsApp or SMS, check your app to send. A committee member will contact you soon.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSent(false);
                  setMessage("");
                }}
                className="mt-6 text-sm text-primary hover:underline font-medium"
              >
                Send another message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <h3 className="font-serif text-xl text-foreground font-medium">Send a Message</h3>
              <p className="text-xs text-muted-foreground">
                Type your message below and choose whether to send via WhatsApp, SMS, or through the web.
              </p>

              {formError && (
                <p className="flex items-center gap-1.5 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {formError}
                </p>
              )}

              <div>
                <label htmlFor="name" className="text-xs font-medium text-foreground">
                  Your Name *
                </label>
                <input
                  id="name"
                  name="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Thomas Mathew"
                  required
                  maxLength={100}
                  className="mt-1.5 w-full rounded-xl border border-input bg-background px-4 py-2.5 text-sm text-foreground outline-none ring-ring focus:ring-2"
                />
              </div>

              <div>
                <label htmlFor="contact" className="text-xs font-medium text-foreground">
                  Your Phone Number or Email
                </label>
                <input
                  id="contact"
                  name="contact"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="e.g. +91 98765 43210 or yourname@gmail.com"
                  maxLength={120}
                  className="mt-1.5 w-full rounded-xl border border-input bg-background px-4 py-2.5 text-sm text-foreground outline-none ring-ring focus:ring-2"
                />
              </div>

              <div>
                <label htmlFor="message" className="text-xs font-medium text-foreground">
                  Message *
                </label>
                <textarea
                  id="message"
                  name="message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write your question, prayer request, or note to the youth team…"
                  rows={4}
                  required
                  maxLength={2000}
                  className="mt-1.5 w-full rounded-xl border border-input bg-background p-3 text-sm text-foreground outline-none ring-ring focus:ring-2 resize-none"
                />
              </div>

              {/* ACTION CHOICES: WhatsApp, SMS, or Web Submit */}
              <div className="pt-2 space-y-2">
                <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  Choose how to send:
                </p>

                {/* Option 1: WhatsApp */}
                <button
                  type="button"
                  onClick={handleSendWhatsApp}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-green-700 shadow-sm"
                >
                  <MessageCircle className="h-4 w-4" />
                  <span>Send via WhatsApp (Instant & Free)</span>
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {/* Option 2: SMS */}
                  <button
                    type="button"
                    onClick={handleSendSms}
                    className="flex items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs font-semibold text-primary transition hover:bg-primary/20"
                  >
                    <Smartphone className="h-4 w-4" />
                    <span>Send via SMS</span>
                  </button>

                  {/* Option 3: Web submit */}
                  <button
                    type="submit"
                    className="flex items-center justify-center gap-2 rounded-xl border border-border bg-secondary/60 px-4 py-2.5 text-xs font-medium text-foreground transition hover:bg-secondary"
                  >
                    <Send className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>Send via Web Form</span>
                  </button>
                </div>
              </div>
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
                  className="inline-flex items-center gap-2 rounded-full border border-green-200 bg-green-50 px-4 py-2 text-xs text-green-800 hover:bg-green-100 dark:border-green-800 dark:bg-green-950/40 dark:text-green-300"
                >
                  <MessageCircle className="h-4 w-4 text-green-600" /> WhatsApp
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
        </div>
      </div>
    </div>
  );
}
