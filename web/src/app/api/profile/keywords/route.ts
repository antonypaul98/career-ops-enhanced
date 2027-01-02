import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { cleanChips } from "@/lib/explore";
import { profileRoleKeywords } from "@/lib/role-keywords.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Doc = Record<string, unknown>;

function load(root: string, ...parts: string[]): { doc: Doc | null; broken: boolean } {
  const file = path.join(/* turbopackIgnore: true */ root, ...parts);
  try {
    const doc = yaml.load(fs.readFileSync(file, "utf8"));
    return { doc: doc && typeof doc === "object" ? (doc as Doc) : null, broken: false };
  } catch {
    return { doc: null, broken: fs.existsSync(file) };
  }
}

// Read-only: scan keywords suggested from the profile's target roles, and the
// starter list, so the form can tell when a search still runs on the latter.
export async function GET() {
  // The shipped files live with the app, which may not be where the user's data is.
  const shipped = resolveCodeRoot(process.cwd(), process.env);
  const profile = load(careerOpsRoot(), "config", "profile.yml");
  const starter = load(shipped, "templates", "portals.example.yml").doc?.title_filter as Doc | undefined;
  const suggestion = profileRoleKeywords(profile.doc, load(shipped, "config", "profile.example.yml").doc);
  return Response.json({
    ...suggestion,
    status: profile.broken ? "unreadable" : suggestion.status,
    starter: cleanChips(starter?.positive),
  });
}
