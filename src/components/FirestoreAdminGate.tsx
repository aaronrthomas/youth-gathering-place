import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import {
  getAuth,
  inMemoryPersistence,
  onIdTokenChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";

export function FirestoreAdminGate({ children }: { children: ReactNode }) {
  const [authorized, setAuthorized] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let revision = 0;
    const unsubscribe = onIdTokenChanged(getAuth(), async (user) => {
      const check = ++revision;
      const result = await user?.getIdTokenResult().catch(() => null);
      if (active && check === revision) setAuthorized(result?.claims["admin"] === true);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError("");
    try {
      const auth = getAuth();
      await setPersistence(auth, inMemoryPersistence);
      const { user } = await signInWithEmailAndPassword(
        auth,
        String(data.get("email")),
        String(data.get("password")),
      );
      form.reset();
      if ((await user.getIdTokenResult()).claims["admin"] !== true) {
        await signOut(auth);
        setError("This Firebase account does not have the admin claim.");
      }
    } catch {
      setError("Could not connect to Firebase. Check your credentials and project configuration.");
    } finally {
      setPending(false);
    }
  }

  if (authorized === null) return <p role="status">Checking Firebase access…</p>;
  if (authorized) return children;

  return (
    <form
      onSubmit={connect}
      className="max-w-md space-y-4 rounded-2xl border border-border bg-card p-5"
    >
      <div>
        <h2 className="text-lg font-semibold">Connect to Route Tracker</h2>
        <p className="text-sm text-muted-foreground">
          Use your Firebase admin account to edit house stops and share the van location.
        </p>
      </div>
      <label className="block text-sm">
        Firebase email
        <input
          required
          name="email"
          type="email"
          autoComplete="username"
          className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2"
        />
      </label>
      <label className="block text-sm">
        Firebase password
        <input
          required
          name="password"
          type="password"
          autoComplete="current-password"
          className="mt-1 block w-full rounded-lg border border-border bg-background px-3 py-2"
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <button
        disabled={pending}
        className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-60"
      >
        {pending ? "Connecting…" : "Connect"}
      </button>
    </form>
  );
}
