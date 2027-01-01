"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { approvalIds } from "@/lib/resume-review.mjs";

type Item = { id: string; section: string; text: string; heading: boolean; approved: boolean; parentId?: string; parent?: string };
type Review = { sha256: string | null; items: Item[]; gaps: string[] };

/** Approve cv.md facts for tailored résumés, and see what is still missing. */
export function ResumeReview({ version, dirty }: { version: number; dirty: boolean }) {
  const [review, setReview] = useState<Review | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/cv/review", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setReview(body);
      setChosen(new Set());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : "Your résumé facts could not be read.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, version]);

  const pending = review?.items.filter((item) => !item.approved) ?? [];

  const approve = async () => {
    if (!review) return;
    setSaving(true);
    try {
      const response = await fetch("/api/cv/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: approvalIds(review.items, chosen), sha256: review.sha256 }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Approval could not be saved.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Approval could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  if (error && !review) return <p role="alert" className="mt-6 text-sm text-amber-700 dark:text-amber-300">{error}</p>;
  if (!review || !review.sha256) return null;

  return (
    <section aria-labelledby="resume-review-title" className="mt-6 rounded-2xl border border-border bg-surface/40 p-5">
      <h2 id="resume-review-title" className="text-sm font-semibold text-foreground">Facts your résumés can use</h2>
      <p className="mt-1 text-sm text-muted">
        Tailored résumés print only facts you approve here, word for word. {review.items.length - pending.length} of {review.items.length} approved.
      </p>

      {pending.length === 0 ? (
        <p className="mt-3 flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-4" /> Everything in your CV is approved.</p>
      ) : (
        <>
          <ul className="mt-3 space-y-2">
            {pending.map((item) => (
              <li key={item.id}>
                <label className="flex items-start gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={chosen.has(item.id)}
                    onChange={(event) => {
                      const next = new Set(chosen);
                      if (event.target.checked) next.add(item.id);
                      else next.delete(item.id);
                      setChosen(next);
                    }}
                  />
                  <span>
                    {item.text}
                    {item.parent && <span className="block text-xs text-muted">{item.parent}</span>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={approve}
              disabled={saving || dirty || chosen.size === 0}
              className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2 text-sm font-medium text-brand-foreground disabled:opacity-50"
            >
              {saving && <Loader2 className="size-4 animate-spin" />}
              These are true — approve {chosen.size || ""}
            </button>
            <button type="button" className="text-sm text-muted underline" onClick={() => setChosen(new Set(pending.map((item) => item.id)))}>Select all</button>
            {dirty && <span className="text-xs text-muted">Save your CV first.</span>}
          </div>
        </>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-amber-700 dark:text-amber-300">{error}</p>}

      {review.gaps.length > 0 && (
        <div className="mt-5 border-t border-border pt-4">
          <h3 className="text-sm font-medium text-foreground">Still missing</h3>
          <ul className="mt-2 space-y-1.5">
            {review.gaps.map((gap) => (
              <li key={gap} className="flex items-start gap-2 text-sm text-muted"><AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600" /> {gap}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
