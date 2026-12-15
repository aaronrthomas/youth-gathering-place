/**
 * RouteTracker
 *
 * Carol and house visit route manager.
 * Supports team messaging alerts via WhatsApp, SMS, and clipboard integration.
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import {
  MapPin,
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  ChevronUp,
  ChevronDown,
  CheckCircle2,
  Circle,
  MessageSquare,
  RefreshCw,
  Home,
  Route,
  Phone,
  AlertCircle,
  Info,
  Copy,
  Send,
  MessageCircle,
  Settings,
  Zap,
  Loader2,
  ExternalLink,
  Smartphone,
  QrCode,
} from "lucide-react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  getSmsProviderStatusServerFn,
  sendSmsServerFn,
  type SendSmsResult,
  type SmsProviderStatus,
} from "@/lib/sms";
import { LiveVanMap } from "@/components/LiveVanMap";
import {
  decryptRouteContactsServerFn,
  encryptRouteContactsServerFn,
  type RouteContactsMap,
} from "@/lib/route-contacts";
import { parseMapPoint, type MapPoint } from "@/lib/van-tracking";
import { RouteInputSchema, StopInputSchema } from "@/lib/validation";

// ─── Types ───────────────────────────────────────────────────────────────────

export type HouseStop = {
  id: string;
  name: string;        // house name / family name
  phone: string;       // kept private in privateData/routeContacts (empty on public doc)
  address?: string;    // optional short address / landmark
  location?: MapPoint | null;
  visited: boolean;
  visitedAt?: string | undefined;  // ISO timestamp
};

export type RouteDoc = {
  id: string;
  name: string;        // route name e.g. "Ward A Carol Round"
  description?: string;
  createdAt: string;
  stops: HouseStop[];
};

export type SmsProvider = "fast2sms" | "twilio" | "textbelt";

export type SmsSettings = {
  provider: SmsProvider;
  fast2smsApiKey?: string;
  twilioAccountSid?: string;
  twilioAuthToken?: string;
  twilioFromPhone?: string;
  textbeltApiKey?: string;
};

export type NotifyModalData = {
  visitedHouseName: string;
  nextHouseName: string;
  nextHousePhone: string;
  message: string;
};

// ─── Firestore helpers ────────────────────────────────────────────────────────

const FS = "siteData";
const FS_PRIVATE = "privateData";
const DOC_ROUTES = "routeTracker";
const DOC_CONTACTS = "routeContacts";
const DOC_SETTINGS = "smsSettings";

const defaultSmsSettings: SmsSettings = {
  provider: "fast2sms",
  fast2smsApiKey: "",
  twilioAccountSid: "",
  twilioAuthToken: "",
  twilioFromPhone: "",
  textbeltApiKey: "textbelt",
};

function buildContactsMap(routes: RouteDoc[]): RouteContactsMap {
  const contactsMap: RouteContactsMap = {};
  for (const route of routes) {
    const contacts: Record<string, string> = {};
    for (const stop of route.stops) {
      if (stop.phone) contacts[stop.id] = stop.phone;
    }
    contactsMap[route.id] = contacts;
  }
  return contactsMap;
}

async function saveRoutes(routes: RouteDoc[]) {
  const contactsMap = buildContactsMap(routes);
  const publicRoutes = routes.map((route) => ({
    ...route,
    stops: route.stops.map((stop) => ({ ...stop, phone: "" })),
  }));

  const { sealed } = await encryptRouteContactsServerFn({
    data: { contacts: contactsMap },
  });

  await setDoc(doc(db, FS, DOC_ROUTES), {
    routes: publicRoutes,
    encryptedContacts: sealed,
  });

  try {
    await setDoc(doc(db, FS_PRIVATE, DOC_CONTACTS), { contacts: contactsMap });
  } catch {
    // Ignore if privateData rules restrict client writes without Firebase Auth admin claims
  }
}

async function saveSmsSettings(settings: SmsSettings) {
  try {
    if (typeof window !== "undefined") {
      localStorage.setItem("ys_sms_settings", JSON.stringify(settings));
    }
  } catch {
    // Ignore storage unavailability
  }
  try {
    await setDoc(doc(db, FS, DOC_SETTINGS), settings);
  } catch {
    // ignore if write rules are locked
  }
}

function uid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().slice(0, 12);
  }
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

// ─── Messaging helpers ────────────────────────────────────────────────────────

function cleanPhoneForWhatsApp(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, "");
  // If 10 digits (standard Indian number without country code), prepend 91
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

function getSmsUrl(phone: string, body: string): string {
  const cleanPhone = phone.replace(/[^0-9+]/g, "");
  const encoded = encodeURIComponent(body);
  const isIOS = typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent);
  const separator = isIOS ? "&" : "?";
  return `sms:${cleanPhone}${separator}body=${encoded}`;
}

function triggerWhatsApp(phone: string, body: string) {
  const clean = cleanPhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(body);
  window.open(`https://wa.me/${clean}?text=${encoded}`, "_blank", "noopener,noreferrer");
}

function buildNotificationMessage(visitedName: string, nextName: string): string {
  return `Hi ${nextName}! The team from St. Thomas Mar Thoma Yuvajana Sakhyam has just visited ${visitedName}. Your home is next on the route! Please be ready to welcome them. 🙏`;
}

// ─── Main component ───────────────────────────────────────────────────────────

export function RouteTracker() {
  const [rawRoutes, setRawRoutes] = useState<RouteDoc[]>([]);
  const [contactsMap, setContactsMap] = useState<RouteContactsMap>({});
  const [smsSettings, setSmsSettings] = useState<SmsSettings>(() => {
    try {
      if (typeof window !== "undefined") {
        const local = localStorage.getItem("ys_sms_settings");
        if (local) return { ...defaultSmsSettings, ...JSON.parse(local) };
      }
    } catch {
      // Ignore storage unavailability
    }
    return defaultSmsSettings;
  });
  const [providerStatus, setProviderStatus] = useState<SmsProviderStatus>({
    authenticated: false,
    fast2sms: false,
    twilio: false,
    textbelt: false,
  });
  const [loading, setLoading] = useState(true);
  const [activeRouteId, setActiveRouteId] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "detail" | "newRoute">("list");
  const [toast, setToast] = useState("");
  const [notifyModal, setNotifyModal] = useState<NotifyModalData | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const contactsSeqRef = useRef(0);

  // Merge public route stops with private contact phone numbers
  const routes: RouteDoc[] = rawRoutes.map((r) => ({
    ...r,
    stops: r.stops.map((s) => ({
      ...s,
      phone: contactsMap[r.id]?.[s.id] ?? s.phone ?? "",
    })),
  }));

  // ── Firestore subscriptions & server SMS provider status ──
  useEffect(() => {
    let active = true;

    const unsubRoutes = onSnapshot(doc(db, FS, DOC_ROUTES), (snap) => {
      const data = snap.exists() ? snap.data() : undefined;
      setRawRoutes(data && Array.isArray(data["routes"]) ? (data["routes"] as RouteDoc[]) : []);
      setLoading(false);

      const sealed = data?.["encryptedContacts"];
      if (typeof sealed === "string" && sealed.length > 0) {
        const seq = ++contactsSeqRef.current;
        void decryptRouteContactsServerFn({ data: { sealed } })
          .then(({ contacts }) => {
            if (active && seq === contactsSeqRef.current) {
              setContactsMap(contacts);
            }
          })
          .catch(() => {
            // Keep current in-memory contacts if server decryption fails transiently
          });
      }
    });

    const unsubContacts = onSnapshot(
      doc(db, FS_PRIVATE, DOC_CONTACTS),
      (snap) => {
        if (snap.exists()) {
          const privateContacts = (snap.data()["contacts"] as RouteContactsMap) ?? {};
          if (Object.keys(privateContacts).length > 0) {
            contactsSeqRef.current += 1;
            setContactsMap(privateContacts);
          }
        }
      },
      () => {
        // Ignore read error if privateData rules are restricted
      },
    );

    const unsubSettings = onSnapshot(
      doc(db, FS, DOC_SETTINGS),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data() as Partial<SmsSettings>;
          setSmsSettings((prev) => ({ ...prev, ...d }));
        }
      },
      () => {
        // Ignore read error if rules lock smsSettings
      },
    );

    getSmsProviderStatusServerFn()
      .then(setProviderStatus)
      .catch(() => { });

    return () => {
      active = false;
      unsubRoutes();
      unsubContacts();
      unsubSettings();
    };
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  }

  const persist = useCallback(async (updated: RouteDoc[]) => {
    contactsSeqRef.current += 1;
    setContactsMap(buildContactsMap(updated));
    setRawRoutes(updated);
    try {
      await saveRoutes(updated);
    } catch {
      showToast("Could not save changes — please check connection and retry.");
    }
  }, []);

  // ── Active route ──
  const activeRoute = routes.find((r) => r.id === activeRouteId) ?? null;

  // ── Handlers ──
  function handleCreateRoute(name: string, description: string) {
    const newRoute: RouteDoc = {
      id: uid(),
      name,
      description,
      createdAt: new Date().toISOString(),
      stops: [],
    };
    const updated = [...routes, newRoute];
    persist(updated);
    setActiveRouteId(newRoute.id);
    setView("detail");
    showToast(`Route "${name}" created ✓`);
  }

  function handleDeleteRoute(routeId: string) {
    if (!confirm("Delete this entire route? This cannot be undone.")) return;
    const updated = routes.filter((r) => r.id !== routeId);
    persist(updated);
    if (activeRouteId === routeId) {
      setActiveRouteId(null);
      setView("list");
    }
    showToast("Route deleted");
  }

  function handleUpdateRoute(routeId: string, patch: Partial<RouteDoc>) {
    const updated = routes.map((r) =>
      r.id === routeId ? { ...r, ...patch } : r
    );
    persist(updated);
  }

  function handleResetRoute(routeId: string) {
    if (!confirm("Reset all visited marks for this route?")) return;
    const updated = routes.map((r) =>
      r.id === routeId
        ? {
          ...r,
          stops: r.stops.map((s) => {
            const { visitedAt: _va, ...rest } = s;
            return { ...rest, visited: false };
          }),
        }
        : r
    );
    persist(updated);
    showToast("Route reset ✓");
  }

  function handleMarkVisited(routeId: string, stopId: string) {
    const route = routes.find((r) => r.id === routeId);
    if (!route) return;

    const stopIdx = route.stops.findIndex((s) => s.id === stopId);
    if (stopIdx < 0) return;

    const currentStop = route.stops[stopIdx];
    if (!currentStop) return;

    // 1. Immediately update state in Firestore
    const updatedStops = route.stops.map((s, i) =>
      i === stopIdx
        ? { ...s, visited: true, visitedAt: new Date().toISOString() }
        : s
    );

    const updatedRoutes = routes.map((r) =>
      r.id === routeId ? { ...r, stops: updatedStops } : r
    );
    persist(updatedRoutes);

    // 2. Find the next unvisited stop after this one
    const nextStop = route.stops.slice(stopIdx + 1).find((s) => !s.visited);

    if (nextStop) {
      const msg = buildNotificationMessage(currentStop.name, nextStop.name);
      if (nextStop.phone) {
        setNotifyModal({
          visitedHouseName: currentStop.name,
          nextHouseName: nextStop.name,
          nextHousePhone: nextStop.phone,
          message: msg,
        });
        showToast(`Marked ${currentStop.name} visited ✓`);
      } else {
        showToast(`Marked ${currentStop.name} visited. Next stop (${nextStop.name}) has no phone number.`);
      }
    } else {
      showToast(`Marked ${currentStop.name} visited. That was the last stop! 🎉`);
    }
  }

  function handleUnmarkVisited(routeId: string, stopId: string) {
    const updated = routes.map((r) =>
      r.id === routeId
        ? {
          ...r,
          stops: r.stops.map((s) => {
            if (s.id !== stopId) return s;
            const { visitedAt: _va, ...rest } = s;
            return { ...rest, visited: false };
          }),
        }
        : r
    );
    persist(updated);
  }

  function handleManualNotify(visitedName: string, nextStop: HouseStop) {
    const msg = buildNotificationMessage(visitedName, nextStop.name);
    setNotifyModal({
      visitedHouseName: visitedName,
      nextHouseName: nextStop.name,
      nextHousePhone: nextStop.phone,
      message: msg,
    });
  }

  // ── Render ──
  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-muted-foreground">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> Loading routes…
      </div>
    );
  }

  return (
    <section>
      {/* Toast */}
      {toast && (
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-primary/10 px-4 py-3 text-sm font-medium text-primary animate-in fade-in">
          <Check className="h-4 w-4 shrink-0" /> {toast}
        </div>
      )}

      {/* LIST VIEW */}
      {view === "list" && (
        <RouteList
          routes={routes}
          onSelect={(id) => { setActiveRouteId(id); setView("detail"); }}
          onDelete={handleDeleteRoute}
          onNew={() => setView("newRoute")}
          onOpenSettings={() => setShowSettingsModal(true)}
        />
      )}

      {/* NEW ROUTE FORM */}
      {view === "newRoute" && (
        <NewRouteForm
          onSave={handleCreateRoute}
          onCancel={() => setView("list")}
        />
      )}

      {/* DETAIL VIEW */}
      {view === "detail" && activeRoute && (
        <RouteDetail
          route={activeRoute}
          onBack={() => setView("list")}
          onMarkVisited={(stopId) => handleMarkVisited(activeRoute.id, stopId)}
          onUnmarkVisited={(stopId) => handleUnmarkVisited(activeRoute.id, stopId)}
          onManualNotify={(visitedName, nextStop) => handleManualNotify(visitedName, nextStop)}
          onUpdateStops={(stops) => handleUpdateRoute(activeRoute.id, { stops })}
          onReset={() => handleResetRoute(activeRoute.id)}
          onDelete={() => handleDeleteRoute(activeRoute.id)}
          onOpenSettings={() => setShowSettingsModal(true)}
        />
      )}

      {/* NOTIFY NEXT HOUSE MODAL */}
      {notifyModal && (
        <NotifyModal
          data={notifyModal}
          smsSettings={smsSettings}
          onClose={() => setNotifyModal(null)}
          onOpenSettings={() => setShowSettingsModal(true)}
        />
      )}

      {/* SMS SETTINGS MODAL */}
      {showSettingsModal && (
        <SmsSettingsModal
          initial={smsSettings}
          providerStatus={providerStatus}
          onSave={async (saved) => {
            setSmsSettings(saved);
            await saveSmsSettings(saved);
            setShowSettingsModal(false);
            showToast("SMS Gateway preference saved ✓");
          }}
          onClose={() => setShowSettingsModal(false)}
        />
      )}
    </section>
  );
}

// ─── Notify Modal ─────────────────────────────────────────────────────────────

function NotifyModal({
  data,
  smsSettings,
  onClose,
  onOpenSettings,
}: {
  data: NotifyModalData;
  smsSettings: SmsSettings;
  onClose: () => void;
  onOpenSettings: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [msg, setMsg] = useState(data.message);
  const [sendingApi, setSendingApi] = useState(false);
  const [apiResult, setApiResult] = useState<SendSmsResult | null>(null);

  const isMobile =
    typeof navigator !== "undefined" &&
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    );

  const smsUrl = getSmsUrl(data.nextHousePhone, msg);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  function handleCopy() {
    navigator.clipboard.writeText(msg);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleCopyPhone() {
    navigator.clipboard.writeText(data.nextHousePhone);
    setCopiedPhone(true);
    setTimeout(() => setCopiedPhone(false), 2000);
  }

  function handleWhatsApp() {
    triggerWhatsApp(data.nextHousePhone, msg);
  }

  async function handleSendApi() {
    if (!data.nextHousePhone || data.nextHousePhone.trim().length < 7) {
      setApiResult({
        success: false,
        provider: smsSettings.provider,
        message: "Missing phone number",
        error: `Please add a valid phone number for ${data.nextHouseName} before sending SMS.`,
      });
      return;
    }

    setSendingApi(true);
    setApiResult(null);

    try {
      const res = await sendSmsServerFn({
        data: {
          phone: data.nextHousePhone,
          message: msg,
          provider: smsSettings.provider,
          apiKey:
            smsSettings.provider === "fast2sms"
              ? smsSettings.fast2smsApiKey
              : smsSettings.provider === "textbelt"
                ? smsSettings.textbeltApiKey
                : undefined,
          twilioAccountSid: smsSettings.twilioAccountSid,
          twilioAuthToken: smsSettings.twilioAuthToken,
          twilioFromPhone: smsSettings.twilioFromPhone,
        },
      });
      setApiResult(res);
    } catch (err) {
      setApiResult({
        success: false,
        provider: smsSettings.provider,
        message: "Request failed",
        error: err instanceof Error ? err.message : "Could not send SMS",
      });
    } finally {
      setSendingApi(false);
    }
  }

  const isFast2Sms100Error =
    apiResult?.error && (apiResult.error.includes("100 INR") || apiResult.error.includes("recharge"));

  const modalContent = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center overflow-hidden bg-black/60 p-3 sm:p-4 backdrop-blur-sm animate-in fade-in">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xl animate-in zoom-in-95">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-primary font-medium text-sm">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-green-500" />
            <span className="truncate">House Visited: {data.visitedHouseName}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-3 rounded-xl border border-border bg-secondary/50 p-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] uppercase tracking-widest text-muted-foreground font-semibold">
              Next Stop to Notify
            </p>
            <button
              type="button"
              onClick={onOpenSettings}
              className="text-xs text-primary hover:underline flex items-center gap-1"
            >
              <Settings className="h-3 w-3" /> SMS API Config
            </button>
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <h3 className="truncate font-serif text-base sm:text-lg text-foreground font-medium">
              {data.nextHouseName}
            </h3>
            <div className="flex shrink-0 items-center gap-1">
              <span className="text-xs font-mono text-primary font-semibold">
                {data.nextHousePhone}
              </span>
              <button
                type="button"
                onClick={handleCopyPhone}
                title="Copy phone number"
                className="rounded p-1 text-muted-foreground hover:bg-card hover:text-foreground transition"
              >
                {copiedPhone ? <Check className="h-3 w-3 text-green-500" /> : <Copy className="h-3 w-3" />}
              </button>
            </div>
          </div>
        </div>

        {/* Message preview / editable */}
        <div className="mb-3">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">
            Notification Message:
          </label>
          <textarea
            rows={2}
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            className="w-full rounded-xl border border-border bg-background p-2.5 text-xs text-foreground outline-none ring-ring transition focus:ring-2 resize-none"
          />
        </div>

        {/* API Result Alert */}
        {apiResult && (
          <div
            className={`mb-3 rounded-xl p-2.5 text-xs border ${apiResult.success
              ? "border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950/40 dark:text-green-200"
              : "border-destructive/20 bg-destructive/10 text-destructive"
              }`}
          >
            <p className="font-semibold flex items-center gap-1.5">
              {apiResult.success ? (
                <Check className="h-4 w-4 shrink-0 text-green-600" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />
              )}
              {apiResult.message}
            </p>
            {apiResult.error && <p className="mt-1 leading-snug">{apiResult.error}</p>}

            {isFast2Sms100Error && (
              <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200">
                <p className="font-medium">💡 Free Alternatives (No Recharge Required):</p>
                <p className="mt-0.5">
                  • Click <strong>Send WhatsApp</strong> (100% free, works on PC & mobile).<br />
                  • Click <strong>Phone SMS</strong> or scan QR to send with your normal phone plan.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Desktop QR Code Scan box */}
        {showQr && (
          <div className="mb-3 flex flex-col items-center justify-center rounded-xl border border-primary/20 bg-primary/5 p-3 text-center animate-in fade-in">
            <p className="mb-1.5 text-xs font-medium text-foreground">
              Scan with your phone camera to send SMS:
            </p>
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(
                smsUrl
              )}`}
              alt="Scan to send SMS"
              referrerPolicy="no-referrer"
              className="h-24 w-24 rounded-xl border bg-white p-1.5 shadow-sm"
            />
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              Opens your phone's Messages app with {data.nextHouseName}'s number & text pre-filled!
            </p>
          </div>
        )}

        {/* Action Buttons */}
        <div className="space-y-2">
          {/* PRIMARY: WhatsApp (100% Free, Works on PC Web & Phone) */}
          <button
            type="button"
            onClick={handleWhatsApp}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-green-700 shadow-sm"
          >
            <MessageCircle className="h-4 w-4" />
            <span>Send WhatsApp (100% Free & Works on PC)</span>
          </button>

          {/* SECONDARY ROW: Cloud API & Phone / QR SMS */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleSendApi}
              disabled={sendingApi}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-xs font-medium text-primary transition hover:bg-primary/20 disabled:opacity-50"
            >
              {sendingApi ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Sending…</span>
                </>
              ) : (
                <>
                  <Zap className="h-3.5 w-3.5" />
                  <span>API SMS ({smsSettings.provider})</span>
                </>
              )}
            </button>

            <a
              href={smsUrl}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-medium text-foreground transition hover:bg-secondary text-center"
            >
              <Smartphone className="h-3.5 w-3.5 text-primary" />
              <span>Phone SMS (Free)</span>
            </a>
          </div>

          {!isMobile && (
            <div>
              <button
                type="button"
                onClick={() => setShowQr(!showQr)}
                className={`w-full flex items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition text-center ${showQr
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-foreground hover:bg-secondary"
                  }`}
              >
                <QrCode className="h-3.5 w-3.5 text-primary" />
                <span>{showQr ? "Hide QR Code" : "Scan QR for Mobile SMS"}</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center justify-center gap-2 rounded-xl border border-border px-3 py-2 text-xs font-medium text-foreground transition hover:bg-secondary"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-green-500" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? "Copied Message!" : "Copy Message"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex items-center justify-center rounded-xl border border-border px-3 py-2 text-xs text-muted-foreground transition hover:bg-secondary hover:text-foreground"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === "undefined") return modalContent;
  return createPortal(modalContent, document.body);
}

// ─── SMS API Settings Modal ───────────────────────────────────────────────────

function SmsSettingsModal({
  initial,
  providerStatus,
  onSave,
  onClose,
}: {
  initial: SmsSettings;
  providerStatus: SmsProviderStatus;
  onSave: (settings: SmsSettings) => void;
  onClose: () => void;
}) {
  const [provider, setProvider] = useState<SmsProvider>(initial.provider);
  const [fast2smsApiKey, setFast2smsApiKey] = useState(initial.fast2smsApiKey ?? "");
  const [twilioAccountSid, setTwilioAccountSid] = useState(initial.twilioAccountSid ?? "");
  const [twilioAuthToken, setTwilioAuthToken] = useState(initial.twilioAuthToken ?? "");
  const [twilioFromPhone, setTwilioFromPhone] = useState(initial.twilioFromPhone ?? "");
  const [textbeltApiKey, setTextbeltApiKey] = useState(initial.textbeltApiKey ?? "textbelt");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSave({
      provider,
      fast2smsApiKey: fast2smsApiKey.trim(),
      twilioAccountSid: twilioAccountSid.trim(),
      twilioAuthToken: twilioAuthToken.trim(),
      twilioFromPhone: twilioFromPhone.trim(),
      textbeltApiKey: textbeltApiKey.trim(),
    });
  }

  const settingsContent = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-sm animate-in fade-in">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-4 sm:p-6 shadow-xl animate-in zoom-in-95 max-h-[90vh] overflow-y-auto">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2 text-primary font-medium">
            <Settings className="h-5 w-5" />
            <span>SMS Gateway Configuration</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium uppercase tracking-widest text-muted-foreground">
              Select Active Gateway
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label
                className={`flex cursor-pointer flex-col rounded-xl border p-2.5 text-xs transition ${provider === "fast2sms"
                  ? "border-primary bg-primary/5 text-foreground"
                  : "border-border text-muted-foreground hover:border-border/80"
                  }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs text-foreground">Fast2SMS</span>
                  <input
                    type="radio"
                    name="provider"
                    checked={provider === "fast2sms"}
                    onChange={() => setProvider("fast2sms")}
                    className="accent-primary"
                  />
                </div>
                <span className="mt-1 text-[10px] text-muted-foreground leading-tight">
                  India (+91) · {fast2smsApiKey || providerStatus.fast2sms ? "Configured ✓" : "Key not set"}
                </span>
              </label>

              <label
                className={`flex cursor-pointer flex-col rounded-xl border p-2.5 text-xs transition ${provider === "twilio"
                  ? "border-primary bg-primary/5 text-foreground"
                  : "border-border text-muted-foreground hover:border-border/80"
                  }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs text-foreground">Twilio</span>
                  <input
                    type="radio"
                    name="provider"
                    checked={provider === "twilio"}
                    onChange={() => setProvider("twilio")}
                    className="accent-primary"
                  />
                </div>
                <span className="mt-1 text-[10px] text-muted-foreground leading-tight">
                  Global · {twilioAccountSid || providerStatus.twilio ? "Configured ✓" : "Not configured"}
                </span>
              </label>

              <label
                className={`flex cursor-pointer flex-col rounded-xl border p-2.5 text-xs transition ${provider === "textbelt"
                  ? "border-primary bg-primary/5 text-foreground"
                  : "border-border text-muted-foreground hover:border-border/80"
                  }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs text-foreground">Textbelt</span>
                  <input
                    type="radio"
                    name="provider"
                    checked={provider === "textbelt"}
                    onChange={() => setProvider("textbelt")}
                    className="accent-primary"
                  />
                </div>
                <span className="mt-1 text-[10px] text-muted-foreground leading-tight">
                  1 free test SMS/day · Ready ✓
                </span>
              </label>
            </div>
          </div>

          {provider === "fast2sms" && (
            <div className="rounded-xl border border-border bg-secondary/40 p-4 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <h4 className="font-medium text-xs text-foreground">Fast2SMS Configuration</h4>
                  <p className="text-[11px] text-muted-foreground">
                    Get an API key from{" "}
                    <a
                      href="https://www.fast2sms.com"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-primary underline inline-flex items-center gap-0.5"
                    >
                      fast2sms.com <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </p>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-muted-foreground font-mono">
                  Authorization API Key:
                </label>
                <input
                  type="password"
                  value={fast2smsApiKey}
                  onChange={(e) => setFast2smsApiKey(e.target.value)}
                  placeholder="Paste your Fast2SMS API Key"
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono outline-none ring-ring transition focus:ring-2"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Saved securely on your device. You can also set <code>FAST2SMS_API_KEY</code> in server environment variables.
                </p>
              </div>

              <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                ⚠️ <strong>Note on Fast2SMS:</strong> Indian telecom regulations require Fast2SMS users to add a one-time ₹100 recharge to activate API routes. If you do not wish to spend ₹100, use <strong>WhatsApp</strong> (100% free) or <strong>Phone SMS</strong>!
              </div>
            </div>
          )}

          {provider === "twilio" && (
            <div className="rounded-xl border border-border bg-secondary/40 p-4 space-y-3">
              <h4 className="font-medium text-xs text-foreground">Twilio Configuration</h4>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground font-mono">
                  Account SID:
                </label>
                <input
                  type="text"
                  value={twilioAccountSid}
                  onChange={(e) => setTwilioAccountSid(e.target.value)}
                  placeholder="ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono outline-none ring-ring transition focus:ring-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground font-mono">
                  Auth Token:
                </label>
                <input
                  type="password"
                  value={twilioAuthToken}
                  onChange={(e) => setTwilioAuthToken(e.target.value)}
                  placeholder="Your Twilio Auth Token"
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono outline-none ring-ring transition focus:ring-2"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground font-mono">
                  Twilio From Phone Number:
                </label>
                <input
                  type="text"
                  value={twilioFromPhone}
                  onChange={(e) => setTwilioFromPhone(e.target.value)}
                  placeholder="+1234567890"
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono outline-none ring-ring transition focus:ring-2"
                />
              </div>
            </div>
          )}

          {provider === "textbelt" && (
            <div className="rounded-xl border border-border bg-secondary/40 p-4 space-y-3">
              <h4 className="font-medium text-xs text-foreground">Textbelt Configuration</h4>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground font-mono">
                  API Key:
                </label>
                <input
                  type="text"
                  value={textbeltApiKey}
                  onChange={(e) => setTextbeltApiKey(e.target.value)}
                  placeholder="textbelt"
                  className="w-full rounded-xl border border-border bg-background px-3 py-2 text-xs font-mono outline-none ring-ring transition focus:ring-2"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  The free key &quot;textbelt&quot; allows 1 test SMS/day (US/Canada). For Indian mobile numbers (+91), use Fast2SMS, WhatsApp, or Phone SMS.
                </p>
              </div>
            </div>
          )}

          <div className="flex gap-2 pt-2">
            <button
              type="submit"
              className="flex-1 rounded-xl bg-primary py-2.5 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
            >
              Save Configuration
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-border px-4 py-2.5 text-xs text-muted-foreground transition hover:text-foreground"
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  if (typeof document === "undefined") return settingsContent;
  return createPortal(settingsContent, document.body);
}

// ─── Route List ───────────────────────────────────────────────────────────────

function RouteList({
  routes,
  onSelect,
  onDelete,
  onNew,
  onOpenSettings,
}: {
  routes: RouteDoc[];
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onNew: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl text-foreground">Route Tracker</h2>
          <p className="text-xs text-muted-foreground">
            Track house-to-house visitation and automatically notify upcoming homes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition hover:text-foreground hover:border-primary"
          >
            <Settings className="h-3.5 w-3.5" /> SMS API Config
          </button>
          <button
            type="button"
            onClick={onNew}
            className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" /> New route
          </button>
        </div>
      </div>

      {/* Info banner */}
      <div className="mb-6 flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          Create a route, add houses in sequence, then click{" "}
          <strong>Mark Visited</strong> as the team visits each home. You can send free alerts
          instantly via WhatsApp (100% free), phone SMS, or SMS API.
        </span>
      </div>

      {routes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border p-14 text-center">
          <Route className="mx-auto mb-4 h-10 w-10 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">
            No routes yet. Create your first route to get started.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {routes.map((route) => {
            const total = route.stops.length;
            const done = route.stops.filter((s) => s.visited).length;
            const pct = total > 0 ? Math.round((done / total) * 100) : 0;

            return (
              <div
                key={route.id}
                className="group relative cursor-pointer rounded-2xl border border-border bg-card p-5 transition hover:shadow-md"
                onClick={() => onSelect(route.id)}
              >
                {/* Delete */}
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onDelete(route.id); }}
                  className="absolute right-3 top-3 rounded-lg p-1.5 text-muted-foreground opacity-0 transition hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100"
                  title="Delete route"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>

                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                    <Route className="h-4 w-4 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate font-serif text-base text-card-foreground">
                      {route.name}
                    </h3>
                    {route.description && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {route.description}
                      </p>
                    )}
                  </div>
                </div>

                {/* Progress */}
                <div className="mt-4">
                  <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                    <span>{total} stops</span>
                    <span>{done}/{total} visited ({pct}%)</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {pct === 100 && total > 0 && (
                  <div className="mt-3 flex items-center gap-1.5 text-xs font-medium text-green-600 dark:text-green-400">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Route complete!
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── New Route Form ───────────────────────────────────────────────────────────

function NewRouteForm({
  onSave,
  onCancel,
}: {
  onSave: (name: string, description: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = RouteInputSchema.safeParse({ name, description });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Invalid route details");
      return;
    }
    setFormError(null);
    onSave(parsed.data.name, parsed.data.description);
  }

  return (
    <div className="mx-auto max-w-lg">
      <div className="mb-6 flex items-center gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-border p-1.5 text-muted-foreground transition hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
        <h2 className="font-serif text-2xl text-foreground">New Route</h2>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl border border-border bg-card p-6">
        {formError && (
          <p className="flex items-center gap-1.5 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {formError}
          </p>
        )}
        <div>
          <label className="mb-1.5 block text-xs font-medium uppercase tracking-widest text-muted-foreground">
            Route Name *
          </label>
          <input
            autoFocus
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Ward A Carol Round"
            className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground outline-none ring-ring transition focus:ring-2"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium uppercase tracking-widest text-muted-foreground">
            Description (optional)
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Christmas 2026 carol visit"
            className="w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-foreground outline-none ring-ring transition focus:ring-2"
          />
        </div>
        <div className="flex gap-3 pt-2">
          <button
            type="submit"
            disabled={!name.trim()}
            className="flex-1 rounded-xl bg-primary py-3 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40"
          >
            Create Route
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-border px-4 py-3 text-sm text-muted-foreground transition hover:text-foreground"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

// ─── Route Detail ─────────────────────────────────────────────────────────────

function RouteDetail({
  route,
  onBack,
  onMarkVisited,
  onUnmarkVisited,
  onManualNotify,
  onUpdateStops,
  onReset,
  onDelete,
  onOpenSettings,
}: {
  route: RouteDoc;
  onBack: () => void;
  onMarkVisited: (stopId: string) => void;
  onUnmarkVisited: (stopId: string) => void;
  onManualNotify: (visitedName: string, nextStop: HouseStop) => void;
  onUpdateStops: (stops: HouseStop[]) => void;
  onReset: () => void;
  onDelete: () => void;
  onOpenSettings: () => void;
}) {
  const [addingStop, setAddingStop] = useState(false);
  const [editingStopId, setEditingStopId] = useState<string | null>(null);

  const total = route.stops.length;
  const done = route.stops.filter((s) => s.visited).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  function addStop(name: string, phone: string, address: string, location: MapPoint | null) {
    const newStop: HouseStop = {
      id: uid(),
      name,
      phone,
      address,
      location,
      visited: false,
    };
    onUpdateStops([...route.stops, newStop]);
    setAddingStop(false);
  }

  function updateStop(id: string, name: string, phone: string, address: string, location: MapPoint | null) {
    onUpdateStops(
      route.stops.map((s) => (s.id === id ? { ...s, name, phone, address, location } : s))
    );
    setEditingStopId(null);
  }

  function deleteStop(id: string) {
    onUpdateStops(route.stops.filter((s) => s.id !== id));
  }

  function moveStop(index: number, dir: -1 | 1) {
    const copy = [...route.stops];
    const target = index + dir;
    if (target < 0 || target >= copy.length) return;
    const tmp = copy[index]!;
    copy[index] = copy[target]!;
    copy[target] = tmp;
    onUpdateStops(copy);
  }

  // Find the next unvisited stop index
  const nextUnvisitedIdx = route.stops.findIndex((s) => !s.visited);

  // Find the most recently visited stop to use for notification text context
  const lastVisitedStop = [...route.stops].reverse().find((s) => s.visited);

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="mt-0.5 rounded-lg border border-border p-1.5 text-muted-foreground transition hover:text-foreground shrink-0"
            title="Back to routes list"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h2 className="font-serif text-xl sm:text-2xl text-foreground truncate">{route.name}</h2>
            {route.description && (
              <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">{route.description}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 self-start sm:self-auto shrink-0 flex-wrap">
          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition hover:border-primary hover:text-foreground"
          >
            <Settings className="inline mr-1 h-3.5 w-3.5" />SMS Config
          </button>
          <button
            type="button"
            onClick={onReset}
            className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition hover:border-primary hover:text-primary"
          >
            <RefreshCw className="inline mr-1 h-3.5 w-3.5" />Reset
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground transition hover:border-destructive hover:text-destructive"
          >
            <Trash2 className="inline mr-1 h-3.5 w-3.5" />Delete
          </button>
        </div>
      </div>

      <div className="mb-6">
        <LiveVanMap key={route.id} route={route} />
      </div>

      {/* Progress summary */}
      <div className="mb-6 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-2 flex items-center justify-between text-sm font-medium">
          <span className="text-foreground">{done} of {total} homes visited</span>
          <span className="text-primary font-semibold">{pct}%</span>
        </div>
        <div className="h-2.5 sm:h-3 overflow-hidden rounded-full bg-secondary">
          <div
            className="h-full rounded-full bg-primary transition-all duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
        {pct === 100 && total > 0 && (
          <p className="mt-3 text-center text-sm font-medium text-green-600 dark:text-green-400">
            🎉 All homes visited!
          </p>
        )}
      </div>

      {/* Stops list */}
      <div className="mb-4 space-y-3">
        {route.stops.length === 0 && !addingStop && (
          <div className="rounded-2xl border border-dashed border-border p-8 sm:p-10 text-center">
            <Home className="mx-auto mb-3 h-8 w-8 text-muted-foreground/40" />
            <p className="text-sm text-muted-foreground">
              No stops yet. Add houses below in the sequence you'll visit them.
            </p>
          </div>
        )}

        {route.stops.map((stop, i) => {
          const isNext = i === nextUnvisitedIdx;

          if (editingStopId === stop.id) {
            return (
              <StopForm
                key={stop.id}
                initial={stop}
                onSave={(...details) => updateStop(stop.id, ...details)}
                onCancel={() => setEditingStopId(null)}
              />
            );
          }

          return (
            <div
              key={stop.id}
              className={`group rounded-2xl border p-3.5 sm:p-4 transition ${stop.visited
                ? "border-green-200 bg-green-50/60 dark:border-green-800 dark:bg-green-950/20"
                : isNext
                  ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20"
                  : "border-border bg-card"
                }`}
            >
              {/* Top Row: Number, Family Name, Status Badge, Management Icons */}
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  {/* Stop number badge */}
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold mt-0.5 ${stop.visited
                      ? "bg-green-500 text-white"
                      : isNext
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-muted-foreground"
                      }`}
                  >
                    {stop.visited ? <Check className="h-3.5 w-3.5" /> : i + 1}
                  </div>

                  {/* Name, Next badge, Phone, Address */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`font-medium text-sm sm:text-base break-words ${stop.visited ? "line-through text-muted-foreground" : "text-foreground"}`}>
                        {stop.name}
                      </span>
                      {isNext && !stop.visited && (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary shrink-0">
                          Next House
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {stop.phone && (
                        <span className="flex items-center gap-1 font-mono">
                          <Phone className="h-3 w-3 shrink-0" /> {stop.phone}
                        </span>
                      )}
                      {stop.address && (
                        <span className="flex items-center gap-1">
                          <MapPin className="h-3 w-3 shrink-0" /> {stop.address}
                        </span>
                      )}
                    </div>

                    {stop.visited && stop.visitedAt && (
                      <p className="mt-1 text-xs text-green-600 dark:text-green-400 font-medium">
                        ✓ Visited at {new Date(stop.visitedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                      </p>
                    )}
                  </div>
                </div>

                {/* Management tools (Reorder, Edit, Delete) - always visible on mobile! */}
                <div className="flex items-center gap-0.5 shrink-0">
                  <div className="flex flex-col">
                    <button
                      type="button"
                      onClick={() => moveStop(i, -1)}
                      disabled={i === 0}
                      className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-20"
                      title="Move up"
                    >
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveStop(i, 1)}
                      disabled={i === route.stops.length - 1}
                      className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-20"
                      title="Move down"
                    >
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingStopId(stop.id)}
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground transition"
                    title="Edit stop"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteStop(stop.id)}
                    className="rounded-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition"
                    title="Remove stop"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Bottom Action Row: Quick Notify + Mark Visited / Unmark */}
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/50 pt-2.5">
                <div>
                  {!stop.visited && stop.phone && (
                    <button
                      type="button"
                      onClick={() =>
                        onManualNotify(
                          lastVisitedStop ? lastVisitedStop.name : "the previous house",
                          stop
                        )
                      }
                      title="Send notification to this house"
                      className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs text-primary hover:bg-primary/10 transition"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span className="text-[11px] font-medium">Notify</span>
                    </button>
                  )}
                </div>

                <div>
                  {stop.visited ? (
                    <button
                      type="button"
                      onClick={() => onUnmarkVisited(stop.id)}
                      className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                    >
                      <Circle className="h-3.5 w-3.5" />
                      <span>Unmark</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onMarkVisited(stop.id)}
                      className="flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 active:scale-95"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Mark Visited</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* Add stop form */}
        {addingStop && (
          <StopForm
            onSave={addStop}
            onCancel={() => setAddingStop(false)}
          />
        )}
      </div>

      {/* Add stop button */}
      {!addingStop && (
        <button
          type="button"
          onClick={() => setAddingStop(true)}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border py-4 text-sm text-muted-foreground transition hover:border-primary hover:text-primary"
        >
          <Plus className="h-4 w-4" /> Add house / stop
        </button>
      )}

      {/* Warning if any stops lack phone numbers */}
      {route.stops.some((s) => !s.visited && !s.phone) && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-xs text-orange-700 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-300">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Some stops are missing phone numbers. Notifications won't be sent
            for those homes unless an SMS/WhatsApp phone number is added.
          </span>
        </div>
      )}
    </div>
  );
}

// ─── Stop Form (add / edit) ───────────────────────────────────────────────────

function StopForm({
  initial,
  onSave,
  onCancel,
}: {
  initial?: HouseStop;
  onSave: (name: string, phone: string, address: string, location: MapPoint | null) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [address, setAddress] = useState(initial?.address ?? "");
  const [coordinates, setCoordinates] = useState(
    initial?.location ? `${initial.location.lat}, ${initial.location.lng}` : "",
  );
  const [formError, setFormError] = useState<string | null>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = StopInputSchema.safeParse({ name, phone, address });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Invalid stop details");
      return;
    }
    const location = parseMapPoint(coordinates);
    if (coordinates.trim() && !location) {
      setFormError("Enter valid latitude and longitude separated by a comma.");
      return;
    }
    setFormError(null);
    onSave(parsed.data.name, parsed.data.phone, parsed.data.address, location ?? null);
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-primary/30 bg-card p-4 shadow-sm"
    >
      <p className="mb-3 text-xs font-medium uppercase tracking-widest text-primary">
        {initial ? "Edit Stop" : "New Stop"}
      </p>
      {formError && (
        <p className="mb-3 flex items-center gap-1.5 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {formError}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">
            House / Family name *
          </label>
          <input
            autoFocus
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Thomas Family"
            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none ring-ring transition focus:ring-2"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">
            Phone number (for SMS / WhatsApp)
          </label>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 9876543210"
            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none ring-ring transition focus:ring-2"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs text-muted-foreground">
            Address / Landmark (optional)
          </label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="e.g. Near the junction, blue gate"
            className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm outline-none ring-ring transition focus:ring-2"
          />
        </div>
      </div>
      <label className="mt-3 block text-xs text-muted-foreground">
        Public map pin (optional latitude, longitude)
        <input type="text" value={coordinates} onChange={(e) => setCoordinates(e.target.value)}
          placeholder="8.49, 76.94"
          className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
        <span className="mt-1 block">Only enter a pin if the household agrees to show it on the public map.</span>
      </label>
      <div className="mt-3 flex gap-2">
        <button
          type="submit"
          disabled={!name.trim()}
          className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40"
        >
          <Check className="inline mr-1 h-3.5 w-3.5" />
          {initial ? "Save changes" : "Add stop"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground transition hover:text-foreground"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
