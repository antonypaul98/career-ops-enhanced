"use client";

import { useState } from "react";
import { Ban } from "lucide-react";
import { usExclusions } from "@/lib/role-keywords.mjs";
import type { Suggestion } from "./profile-keywords";

const plain = (word: string) => word.replace(/^word:/, "");
const quoted = (words: string[]) => words.map((word) => `“${plain(word)}”`).join(", ");

function describe(removed: string[], added: string[]): string {
  // "Java" becoming "word:Java" is one narrower word, not one removed and one added.
  const has = (list: string[], word: string) => list.some((other) => plain(other).toLowerCase() === plain(word).toLowerCase());
  const narrowed = added.filter((word) => has(removed, word));
  const gone = removed.filter((word) => !has(narrowed, word));
  const fresh = added.filter((word) => !has(narrowed, word));
  return [
    gone.length && `Takes out ${quoted(gone)}.`,
    fresh.length && `Adds ${quoted(fresh)}.`,
    narrowed.length && `Limits ${quoted(narrowed)} to the whole word, so JavaScript jobs are kept.`,
  ].filter(Boolean).join(" ");
}

/** Offers an Exclude list that suits a US search. Changes only the open form. */
export function UsExclusions({
  data,
  negative,
  onUse,
}: {
  data: Suggestion | null;
  negative: string[];
  onUse: (keywords: string[]) => void;
}) {
  const [change, setChange] = useState<{ before: string[]; after: string[]; text: string } | null>(null);

  if (!data) return null;
  const applied = change && change.after.length === negative.length && change.after.every((word, i) => word === negative[i]);
  const next = usExclusions(negative, data.roles);
  // A list that only lacks a few of our words is the user's own choice.
  const offer = negative.length === 0 || next.removed.length > 0;
  const text = describe(next.removed, next.added);

  if (applied) {
    return (
      <p role="status" className="mt-2 text-[12px] text-muted">
        Done in this form only. {change.text}{" "}
        <button
          type="button"
          onClick={() => {
            onUse(change.before);
            setChange(null);
          }}
          className="font-medium text-brand underline underline-offset-2 max-sm:min-h-[44px]"
        >
          Undo
        </button>
      </p>
    );
  }
  if (!offer) return null;
  return (
    <div className="mt-2 space-y-1.5 text-[12px] text-muted">
      <button
        type="button"
        onClick={() => {
          setChange({ before: negative, after: next.keywords, text });
          onUse(next.keywords);
        }}
        className="inline-flex items-center gap-1.5 rounded-full border border-brand/40 px-3 py-1 font-medium text-brand transition-colors hover:bg-brand-soft max-sm:min-h-[44px]"
      >
        <Ban className="size-3.5" />
        {negative.length ? "Tidy this list for US jobs" : "Use a US starting list"}
      </button>
      <p className="text-[11px] text-faint">
        {negative.length > 0 && "Drops German terms and words that hide your own roles. "}
        {text}
      </p>
    </div>
  );
}
