"use client";

import { useState } from "react";

export function QualificationQuestion({
  requirement,
  reportId,
  digest,
}: {
  requirement: string;
  reportId: string;
  digest: string;
}) {
  const [level, setLevel] = useState("");
  const [context, setContext] = useState("");
  const [duration, setDuration] = useState("");
  const [experience, setExperience] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");

  async function saveExperience() {
    if (saving || saved ||
        !["professional", "project"].includes(level) ||
        !context.trim() || !duration.trim() ||
        !experience.trim()) return;

    setSaving(true);
    setMessage("");

    try {
      const response = await fetch("/api/qualification-evidence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId,
          reportDigest: digest,
          requirement,
          level,
          context,
          duration,
          experience,
          confirm: true,
        }),
      });

      const result = await response.json();

      if (!response.ok || result.ok !== true) {
        setMessage(result.error || "Experience could not be saved.");
        return;
      }

      setSaved(true);
      setMessage(
        "Experience saved. Re-evaluation is required to update your match."
      );
    } catch {
      setMessage("Unable to confirm the save. Check before retrying.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-sm font-medium text-brand">
        Verify your experience
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm">
          What experience do you have with {requirement}?
        </p>
        <select
          aria-label="Experience level"
          value={level}
          onChange={e => setLevel(e.target.value)}
          className="w-full rounded-lg border border-border bg-surface p-2"
        >
          <option value="">Select experience</option>
          <option value="professional">Professional experience</option>
          <option value="project">Personal project experience</option>
          <option value="confidential">Confidential experience</option>
          <option value="learning">Learning only</option>
          <option value="none">No experience</option>
          <option value="unsure">Not sure</option>
        </select>

        {level === "confidential" && (
          <p className="text-sm text-muted">
            Do not disclose proprietary information.
            You can describe general tools and responsibilities
            without naming clients or sensitive projects.
            No evidence is saved from this selection alone.
          </p>
        )}

        {(level === "professional" || level === "project") && (
          <>
            <label className="block text-sm">
              Company or project
              <input
                value={context}
                maxLength={200}
                onChange={e => setContext(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-surface p-2"
              />
            </label>
            <label className="block text-sm">
              Duration
              <input
                value={duration}
                maxLength={100}
                onChange={e => setDuration(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-surface p-2"
              />
            </label>
            <label className="block text-sm">
              What did you actually build or do?
              <textarea
                value={experience}
                maxLength={2000}
                rows={4}
                onChange={e => setExperience(e.target.value)}
                className="mt-1 w-full rounded-lg border border-border bg-surface p-2"
              />
            </label>
          </>
        )}
        <p className="text-xs text-muted">
          Confirm only experience you genuinely possess.
        </p>

        {["professional", "project"].includes(level) && (
          <button
            type="button"
            disabled={
              saving || saved ||
              !context.trim() || !duration.trim() ||
              !experience.trim()
            }
            onClick={saveExperience}
            className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-brand disabled:opacity-40"
          >
            {saved ? "Experience saved" :
              saving ? "Saving..." :
              "Confirm and save my experience"}
          </button>
        )}

        {message && (
          <p role="status" className="text-sm text-muted">
            {message}
          </p>
        )}
      </div>
    </details>
  );
}
