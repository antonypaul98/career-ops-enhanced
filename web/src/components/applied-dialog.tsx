"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { APPLIED_PROOFS } from "@/lib/applied-report.mjs";
import { localISODate } from "@/lib/followups";

export type AppliedReport = { on: string; proof: keyof typeof APPLIED_PROOFS };
export type AppliedJob = { company: string; role: string; url: string };

const FIELD =
  "mt-1 block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand/40";

// Asked before a role is recorded as Applied. Nothing is preselected except
// today's date: the user has to say what they saw. A native modal <dialog>, so
// focus stays inside it, Escape cancels, and a scrolling table cannot clip it.
export function AppliedDialog({
  label,
  job: initialJob,
  busy = false,
  problem,
  onConfirm,
  onCancel,
}: {
  label: string;
  /** Set for a job with no tracker row: its details can be filled in or corrected. */
  job?: AppliedJob;
  busy?: boolean;
  problem?: ReactNode;
  onConfirm: (report: AppliedReport, job: AppliedJob) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [today] = useState(() => localISODate());
  const [on, setOn] = useState(today);
  const [proof, setProof] = useState<AppliedReport["proof"] | null>(null);
  const [job, setJob] = useState<AppliedJob>(initialJob ?? { company: "", role: "", url: "" });

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] whitespace-normal rounded-2xl border border-border bg-surface p-5 text-left text-foreground shadow-xl backdrop:bg-black/50"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (proof && !busy) onConfirm({ on, proof }, job);
        }}
      >
        <h2 id={`${id}-title`} className="font-display text-lg">Record that you applied</h2>
        <p className="mt-0.5 text-sm text-muted">{label}</p>
        {initialJob && (
          <div className="mt-4 space-y-3">
            <label className="block text-sm font-medium">
              Company
              <input required maxLength={200} value={job.company} onChange={(event) => setJob({ ...job, company: event.target.value })} className={FIELD} />
            </label>
            <label className="block text-sm font-medium">
              Job title
              <input required maxLength={200} value={job.role} onChange={(event) => setJob({ ...job, role: event.target.value })} className={FIELD} />
            </label>
            <label className="block text-sm font-medium">
              Link to the job <span className="font-normal text-muted">(optional)</span>
              <input type="url" maxLength={2048} placeholder="https://" value={job.url} onChange={(event) => setJob({ ...job, url: event.target.value })} className={FIELD} />
            </label>
          </div>
        )}
        <label className="mt-4 block text-sm font-medium">
          Day you sent it
          <input
            type="date"
            required
            value={on}
            max={today}
            onChange={(event) => setOn(event.target.value)}
            className={FIELD}
          />
        </label>
        <fieldset className="mt-4">
          <legend className="text-sm font-medium">How do you know it was received?</legend>
          {(Object.keys(APPLIED_PROOFS) as AppliedReport["proof"][]).map((key) => (
            <label key={key} className="mt-1 flex min-h-8 items-center gap-2 text-sm max-sm:min-h-[44px]">
              <input type="radio" name={`${id}-proof`} required checked={proof === key} onChange={() => setProof(key)} className="accent-brand" />
              {APPLIED_PROOFS[key]}
            </label>
          ))}
        </fieldset>
        <p className="mt-3 text-xs leading-relaxed text-muted">
          Not sure it went through? Cancel, and check your email or the employer&apos;s site first. This is saved in your
          tracker as your own report, and your first follow-up is planned from that day. Nothing is sent to anyone.
        </p>
        {problem && <div role="alert" className="mt-3 rounded-md border border-border bg-surface-hover px-3 py-2 text-sm">{problem}</div>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onCancel} className="rounded-md px-3 py-2 text-sm text-muted transition-colors hover:text-foreground max-sm:min-h-[44px]">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="rounded-md bg-brand px-3 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-60 max-sm:min-h-[44px]">
            {busy ? "Recording…" : "Record as applied"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
