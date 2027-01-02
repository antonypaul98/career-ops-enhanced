"use client";

import { useCallback, useEffect, useState } from "react";
import { ExampleProfileNotice } from "@/components/example-profile-notice";
import type { DetailKey, Details } from "@/lib/profile-details.mjs";

const FIELDS: { key: Exclude<DetailKey, "usWork" | "visaNote" | "roles">; label: string; type?: string; autoComplete: string; placeholder?: string }[] = [
  { key: "name", label: "Full name", autoComplete: "name" },
  { key: "email", label: "Email", type: "email", autoComplete: "email" },
  { key: "phone", label: "Phone", type: "tel", autoComplete: "tel" },
  { key: "location", label: "Location", autoComplete: "off", placeholder: "City, State" },
  { key: "linkedin", label: "LinkedIn", autoComplete: "off", placeholder: "linkedin.com/in/…" },
  { key: "github", label: "GitHub", autoComplete: "off", placeholder: "github.com/…" },
  { key: "website", label: "Website", autoComplete: "url" },
];

const US_WORK = [
  ["", "Not answered"],
  ["yes", "Yes, no sponsorship needed"],
  ["later", "Yes, but I'll need it later"],
  ["no", "No, I need it to start"],
];

const inputClass =
  "mt-1.5 w-full rounded-md border border-border bg-surface/60 px-3 py-2 text-sm outline-none transition-colors placeholder:text-faint focus:border-brand/50 focus-visible:ring-2 focus-visible:ring-brand/40 max-sm:min-h-[44px]";

/** Contact details and work authorization, saved to config/profile.yml. */
export function ProfileDetails() {
  const [{ stored, values }, setForm] = useState<{ stored: Details | null; values: Details | null }>({ stored: null, values: null });
  const [described, setDescribed] = useState<string[]>([]);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    setLoadError("");
    fetch("/api/profile/details", { cache: "no-store" })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error);
        const fresh = body.details as Details;
        setDescribed(body.describedRoles);
        // A reload keeps what the user is still typing.
        setForm((now) => {
          const next = { ...fresh };
          for (const key of Object.keys(fresh) as DetailKey[]) {
            if (now.stored && now.values && now.values[key] !== now.stored[key]) next[key] = now.values[key];
          }
          return { stored: fresh, values: next };
        });
      })
      .catch((e) => setLoadError((e instanceof Error && e.message) || "Your details could not be loaded."));
  }, []);
  useEffect(load, [load]);

  const changed = stored && values ? (Object.keys(values) as DetailKey[]).filter((key) => values[key].trim() !== stored[key]) : [];
  const edit = (key: DetailKey, value: string) => {
    setMessage(null);
    setForm((now) => (now.values ? { ...now, values: { ...now.values, [key]: value } } : now));
  };

  const save = async () => {
    if (!values) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/profile/details", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(changed.map((key) => [key, values[key].trim()]))),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setForm({ stored: body.details, values: body.details });
      setDescribed(body.describedRoles);
      setMessage({
        error: false,
        text: "Saved. New résumés and scores use these details." +
          (changed.includes("roles") && values.roles.trim() ? " To search for these roles, choose “roles in my profile” in Explore or in a scheduled scan." : "") + (body.backup ? ` The earlier version is config/${body.backup}.` : ""),
      });
    } catch (e) {
      setMessage({ error: true, text: (e instanceof Error && e.message) || "Your details could not be saved." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="your-details" aria-labelledby="your-details-title" className="mt-8 scroll-mt-6">
      <h2 id="your-details-title" className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted">
        Your details
      </h2>
      <ExampleProfileNotice className="mb-3" onRemoved={load} />
      <div className="rounded-xl border border-border bg-surface/50 p-4">
        {loadError ? (
          <div role="alert" className="text-sm">
            <p className="text-red-600 dark:text-red-400">{loadError}</p>
            <button type="button" onClick={load} className="mt-2 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium transition-colors hover:bg-surface-hover max-sm:min-h-[44px]">
              Try again
            </button>
          </div>
        ) : !values ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            noValidate
          >
            <p className="text-xs leading-relaxed text-faint">Printed at the top of your résumés. Leave out anything you don&apos;t want shown.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {FIELDS.map((f) => (
                <label key={f.key} className="block text-sm font-medium text-foreground">
                  {f.label}
                  <input
                    type={f.type ?? "text"}
                    value={values[f.key]}
                    onChange={(e) => edit(f.key, e.target.value)}
                    autoComplete={f.autoComplete}
                    placeholder={f.placeholder}
                    maxLength={200}
                    disabled={busy}
                    className={inputClass}
                  />
                </label>
              ))}
            </div>
            <div className="mt-5 border-t border-border pt-4">
              <label className="block text-sm font-medium text-foreground">
                Target roles, one per line
                <textarea
                  value={values.roles}
                  onChange={(e) => edit("roles", e.target.value)}
                  rows={4}
                  placeholder={"Data Engineer\nAnalytics Engineer"}
                  aria-describedby="target-roles-help"
                  disabled={busy}
                  className={`${inputClass} font-normal`}
                />
              </label>
              <p id="target-roles-help" className="mt-2 text-xs leading-relaxed text-faint">
                Scoring here compares each job with these, unless you wrote your own target roles in modes/_profile.md. Explore and scheduled scans offer them as keywords; a scan you already saved
                changes only when you edit it.
                {described.length > 0 &&
                  ` Your profile also describes: ${described.join(", ")}. To change those, edit archetypes in config/profile.yml.`}
              </p>
            </div>
            <div className="mt-5 border-t border-border pt-4">
              <label className="block text-sm font-medium text-foreground">
                Can you work in the US without sponsorship?
                <select value={values.usWork} onChange={(e) => edit("usWork", e.target.value)} disabled={busy} className={inputClass}>
                  {US_WORK.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mt-3 block text-sm font-medium text-foreground">
                Visa or permit, in your own words (optional)
                <input
                  value={values.visaNote}
                  onChange={(e) => edit("visaNote", e.target.value)}
                  autoComplete="off"
                  maxLength={200}
                  disabled={busy}
                  className={inputClass}
                />
              </label>
              <p className="mt-2 text-xs leading-relaxed text-faint">
                Scoring uses this to flag jobs that refuse sponsorship you would need. It is not printed on résumés, and application
                forms still ask you to answer. Your AI tool reads it when it scores a job.
              </p>
            </div>
            <button
              type="submit"
              disabled={busy || !changed.length}
              className="mt-4 rounded-full bg-brand px-4 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-50 max-sm:min-h-[44px]"
            >
              {busy ? "Saving…" : "Save details"}
            </button>
            {message && (
              <p role={message.error ? "alert" : "status"} className={`mt-3 break-words text-sm ${message.error ? "text-red-600 dark:text-red-400" : "text-muted"}`}>
                {message.text}
              </p>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
