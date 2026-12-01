import { useEffect, useRef, useState } from "react";
import { Radio } from "lucide-react";
import { runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { VAN_STALE_MS, VAN_UPDATE_MS, vanLocationRef } from "@/lib/van-tracking";

function startSharing(routeId: string, report: (message: string) => void) {
  const ref = vanLocationRef(routeId);
  const sessionId = crypto.randomUUID();
  let stopped = false;
  let lastAttempt = -Infinity;
  let pending: Promise<void> | undefined;

  function publish(position: GeolocationPosition) {
    if (
      stopped ||
      pending ||
      Date.now() - lastAttempt < VAN_UPDATE_MS ||
      Date.now() - position.timestamp > VAN_UPDATE_MS
    )
      return;
    lastAttempt = Date.now();
    const { latitude: lat, longitude: lng } = position.coords;
    pending = runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (stopped) return false;
      const current = snapshot.data();
      if (
        current &&
        current["sessionId"] !== sessionId &&
        Date.now() - current["updatedAt"].toMillis() < VAN_STALE_MS
      )
        return false;
      transaction.set(ref, { lat, lng, sessionId, updatedAt: serverTimestamp() });
      return true;
    })
      .then((published) => {
        if (!stopped)
          report(
            published
              ? "Your phone is sharing its location."
              : "Another phone is already tracking this round. Stop sharing on that phone first.",
          );
      })
      .catch(() => {
        if (!stopped)
          report("Could not publish location. Check your connection and Firebase access.");
      })
      .finally(() => {
        pending = undefined;
      });
  }

  function locationError(error: GeolocationPositionError) {
    if (!stopped)
      report(
        error.code === 1
          ? "Allow location access in this browser to share GPS."
          : "Waiting for a GPS fix. Keep this page open in the van.",
      );
  }

  const options = { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 };
  const watchId = navigator.geolocation.watchPosition(publish, locationError, options);
  // A stationary phone might not get watch callbacks. Request a fresh fix for the heartbeat.
  const heartbeat = window.setInterval(() => {
    if (
      document.visibilityState === "visible" &&
      !pending &&
      Date.now() - lastAttempt >= VAN_UPDATE_MS
    ) {
      navigator.geolocation.getCurrentPosition(publish, locationError, options);
    }
  }, VAN_UPDATE_MS);

  return async function stop() {
    stopped = true;
    navigator.geolocation.clearWatch(watchId);
    window.clearInterval(heartbeat);
    await pending;
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (snapshot.data()?.["sessionId"] === sessionId) transaction.delete(ref);
    });
  };
}

export function VanTrackingControls({ routeId }: { routeId: string }) {
  const [state, setState] = useState<"idle" | "sharing" | "stopping">("idle");
  const [message, setMessage] = useState("");
  const stopRef = useRef<ReturnType<typeof startSharing> | null>(null);

  useEffect(
    () => () => {
      void stopRef.current?.().catch(() => {});
    },
    [],
  );

  function start() {
    if (!window.isSecureContext || !navigator.geolocation) {
      setMessage("Open the tracker over HTTPS or on localhost to share your location.");
      return;
    }
    setMessage("Allow location access and wait for a GPS fix.");
    stopRef.current = startSharing(routeId, setMessage);
    setState("sharing");
  }

  async function stop() {
    setState("stopping");
    try {
      await stopRef.current?.();
      stopRef.current = null;
      setMessage("Location sharing stopped.");
    } catch {
      setMessage(
        "GPS capture stopped. The last pin will go offline automatically. Retry to clear it now.",
      );
      setState("sharing");
      return;
    }
    setState("idle");
  }

  return (
    <div className="my-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-4">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          <Radio size={17} /> Van location sharing
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Use one phone in the van and keep this page open. The van pin is public while sharing.
        </p>
        {message && (
          <p role="status" className="mt-1 text-xs">
            {message}
          </p>
        )}
      </div>
      <button
        type="button"
        disabled={state === "stopping"}
        onClick={state === "idle" ? start : stop}
        className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
      >
        {state === "stopping"
          ? "Stopping…"
          : state === "sharing"
            ? "Stop Tracking"
            : "Start Tracking"}
      </button>
    </div>
  );
}
