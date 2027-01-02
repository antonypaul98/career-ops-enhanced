"use client";

import { useEffect, useId, useRef, useState } from "react";
import { APPLIED_PROOFS } from "@/lib/applied-report.mjs";
import { localISODate } from "@/lib/followups";

export type AppliedReport = { on: string; proof: keyof typeof APPLIED_PROOFS };

// Asked before a role is recorded as Applied. Nothing is preselected except
// today's date: the user has to say what they saw. A native modal <dialog>, so
// focus stays inside it, Escape cancels, and a scrolling table cannot clip it.
export function AppliedDialog({
  label,
  onConfirm,
  onCancel,
}: {
  label: string;
  onConfirm: (report: AppliedReport) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [today] = useState(() => localISODate());
  const [on, setOn] = useState(today);
  const [proof, setProof] = useState<AppliedReport["proof"] | null>(null);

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
        onCancel();
      }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] whitespace-normal rounded-2xl border border-border bg-surface p-5 text-left text-foreground shadow-xl backdrop:bg-black/50"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (proof) onConfirm({ on, proof });
        }}
      >
        <h2 id={`${id}-title`} className="font-display text-lg">Record that you applied</h2>
        <p className="mt-0.5 text-sm text-muted">{label}</p>
        <label className="mt-4 block text-sm font-medium">
          Day you sent it
          <input
            type="date"
            required
            value={on}
            max={today}
            onChange={(event) => setOn(event.target.value)}
            className="mt-1 block w-full rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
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
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-md px-3 py-2 text-sm text-muted transition-colors hover:text-foreground max-sm:min-h-[44px]">
            Cancel
          </button>
          <button type="submit" className="rounded-md bg-brand px-3 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 max-sm:min-h-[44px]">
            Record as applied
          </button>
        </div>
      </form>
    </dialog>
  );
}
