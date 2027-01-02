"use client";

import { useEffect, useState } from "react";

type Leftover = { id: string; label: string; value: string };

/** Lists what the profile still holds from the example person, and removes what the user agrees to. */
export function ExampleProfileNotice({ className = "mb-6", onRemoved }: { className?: string; onRemoved?: () => void }) {
  const [items, setItems] = useState<Leftover[]>([]);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    let live = true;
    fetch("/api/profile/example", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => live && Array.isArray(body?.leftovers) && setItems(body.leftovers))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (done) return <p role="status" className={`${className} rounded-2xl border border-border bg-surface/40 p-4 text-sm text-muted`}>{done}</p>;
  if (!items.length) return null;
  const chosen = items.filter((item) => !keep.has(item.id));

  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/profile/example", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: chosen.map((item) => item.id) }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setDone(
        `Removed ${chosen.length} example ${chosen.length === 1 ? "entry" : "entries"} from your profile.` +
          (body.backup ? ` The earlier version is saved as config/${body.backup}.` : "") +
          " Add your own under Your details on the Config page. The assistant can save your roles and pay.",
      );
      onRemoved?.();
    } catch (e) {
      setError((e instanceof Error && e.message) || "Your profile could not be changed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="example-profile-title" className={`${className} rounded-2xl border border-amber-500/40 bg-amber-500/5 p-5`}>
      <h2 id="example-profile-title" className="text-sm font-semibold text-foreground">
        Your profile still has details of the example person
      </h2>
      <p className="mt-1.5 max-w-2xl text-sm text-muted">
        They came with the app, and job scores and application answers can use them as if they were yours. Untick
        anything that is true for you, then remove the rest. Résumés made here leave these contact details out.
      </p>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-medium text-foreground max-sm:min-h-[44px]">
          Show all {items.length} {items.length === 1 ? "entry" : "entries"}
        </summary>
        <ul className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {items.map((item) => (
            <li key={item.id}>
              <label className="flex items-start gap-2 py-1 text-sm max-sm:min-h-[44px]">
                <input
                  type="checkbox"
                  className="mt-1 accent-[var(--brand)]"
                  checked={!keep.has(item.id)}
                  disabled={busy}
                  onChange={() =>
                    setKeep((now) => {
                      const next = new Set(now);
                      if (!next.delete(item.id)) next.add(item.id);
                      return next;
                    })
                  }
                />
                <span className="min-w-0 break-words text-muted">
                  <span className="text-foreground">{item.label}:</span> {item.value}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </details>
      <button
        type="button"
        onClick={remove}
        disabled={busy || !chosen.length}
        className="mt-4 rounded-full bg-brand px-4 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50"
      >
        {busy ? "Removing…" : `Remove ${chosen.length} example ${chosen.length === 1 ? "entry" : "entries"}`}
      </button>
      {error && <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </section>
  );
}
