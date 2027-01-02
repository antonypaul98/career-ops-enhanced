import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot } from "@/lib/career-ops";
import { exampleProfile } from "@/lib/core/own-profile";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { exampleLeftovers, withoutExample } from "@/lib/example-profile.mjs";
import { isMapping } from "@/lib/portals-config.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const profileFile = () => path.join(careerOpsRoot(), "config", "profile.yml");

// Values in the user's profile that still belong to the example person. An absent or
// unreadable profile has none to show; other screens report those.
export async function GET() {
  try {
    const profile = yaml.load(fs.readFileSync(profileFile(), "utf8"));
    return Response.json({ leftovers: exampleLeftovers(profile, exampleProfile()) });
  } catch {
    return Response.json({ leftovers: [] });
  }
}

// Remove the chosen ones. Only a value that is still the example's can be removed, so
// a stale or made-up id changes nothing, and the earlier file is kept as a backup.
export async function POST(req: Request) {
  let ids: unknown;
  try {
    ids = (await req.json())?.ids;
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 || !ids.every((id) => typeof id === "string")) {
    return Response.json({ error: "Choose at least one entry to remove." }, { status: 400 });
  }
  const file = profileFile();
  let profile: unknown;
  try {
    profile = yaml.load(fs.readFileSync(file, "utf8"));
  } catch {
    profile = null;
  }
  if (!isMapping(profile)) {
    return Response.json({ error: "config/profile.yml could not be read. Nothing was changed." }, { status: 409 });
  }
  const example = exampleProfile();
  const cleaned = withoutExample(profile, example, ids as string[]);
  if (cleaned === profile) {
    return Response.json({ error: "Your profile changed since this list was made. Check it again." }, { status: 409 });
  }
  try {
    const backup = atomicWriteWithBackup(file, yaml.dump(cleaned, { lineWidth: 100, noRefs: true }));
    return Response.json({ ok: true, backup: backup && path.basename(backup), leftovers: exampleLeftovers(cleaned, example) });
  } catch {
    return Response.json({ error: "Your profile could not be saved. Nothing was changed." }, { status: 500 });
  }
}
