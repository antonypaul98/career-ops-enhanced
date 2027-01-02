"use client";

import { useEffect, useState } from "react";
import { UserRound } from "lucide-react";
import { excludedRoles, usesStarterKeywords } from "@/lib/role-keywords.mjs";

export type Suggestion = {
  status: "ok" | "example" | "none" | "unreadable";
  roles: string[];
  keywords: string[];
  starter: string[];
};

const MISSING: Record<string, string> = {
  none: "Your profile lists no target roles yet.",
  example: "Your profile is still the example one, so it has no target roles of yours.",
  unreadable: "config/profile.yml could not be read, so your target roles are unknown. Check it for a formatting mistake.",
};

const same = (a: string[], b: string[]) => a.length === b.length && a.every((value, i) => value === b[i]);

/** What the user's profile offers the filter form, or null until it is known. */
export function useProfileSuggestion(): Suggestion | null {
  const [data, setData] = useState<Suggestion | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/profile/keywords", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((body) => live && body && setData(body as Suggestion))
        .catch(() => {});
    load();
    // Roles may have just been added in the tab the link below opens.
    window.addEventListener("focus", load);
    return () => {
      live = false;
      window.removeEventListener("focus", load);
    };
  }, []);

  return data;
}

/** Offers the roles in the user's profile as keywords. Changes only the open form. */
export function ProfileKeywords({
  data,
  positive,
  negative,
  onUse,
}: {
  data: Suggestion | null;
  positive: string[];
  negative: string[];
  /** `own` is false when Undo puts the earlier list back. */
  onUse: (keywords: string[], own: boolean) => void;
}) {
  const [previous, setPrevious] = useState<string[] | null>(null);

  if (!data) return null;
  const starter = usesStarterKeywords(positive, data.starter);
  const ready = data.status === "ok";
  const inUse = ready && same(positive, data.keywords);
  const hidden = ready ? excludedRoles(negative, data.roles).slice(0, 3) : [];

  return (
    <div className="mt-2 space-y-1.5 text-[12px] text-muted">
      {starter && (
        <p className="text-amber-700 dark:text-amber-300">
          These are mostly the starter keywords that come with the app, not your own roles.
        </p>
      )}
      {ready && !inUse && (
        <button
          type="button"
          onClick={() => {
            setPrevious(positive);
            onUse(data.keywords, true);
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-brand/40 px-3 py-1 font-medium text-brand transition-colors hover:bg-brand-soft max-sm:min-h-[44px]"
        >
          <UserRound className="size-3.5" />
          {positive.length ? "Replace with the roles in my profile" : "Use the roles in my profile"}
        </button>
      )}
      {ready && !inUse && <p className="text-[11px] text-faint">{data.roles.join(" · ")}</p>}
      {inUse && (
        <p role="status">
          From your profile: {data.roles.join(" · ")}. “A + B” finds titles with both words in any order, and “word:” means
          the whole word only. Levels such as Senior are left out so more titles match.
          {previous && previous.length > 0 && (
            <>
              {" "}
              <button
                type="button"
                onClick={() => {
                  onUse(previous, false);
                  setPrevious(null);
                }}
                className="font-medium text-brand underline underline-offset-2 max-sm:min-h-[44px]"
              >
                Undo
              </button>
            </>
          )}
        </p>
      )}
      {!ready && (starter || positive.length === 0) && (
        <p>
          {MISSING[data.status] ?? MISSING.none}
          {data.status !== "unreadable" && (
            <>
              {" "}
              <a href="/config#your-details" target="_blank" className="font-medium text-brand underline underline-offset-2">
                Add your target roles
              </a>{" "}
              (opens in a new tab), then come back here to use them as keywords.
            </>
          )}
        </p>
      )}
      {hidden.map(({ word, role }) => (
        <p key={word} className="text-amber-700 dark:text-amber-300">
          Your excluded word “{word}” also hides “{role}”.
        </p>
      ))}
    </div>
  );
}
