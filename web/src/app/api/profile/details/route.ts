import * as yaml from "js-yaml";
import path from "node:path";
import { careerOpsRoot } from "@/lib/career-ops";
import { profileForWrite } from "@/lib/core/profile-file";
import { atomicWriteWithBackup } from "@/lib/core/safe-write";
import { applyDetails, describedRoles, detailsError, readDetails } from "@/lib/profile-details.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNREADABLE = "config/profile.yml could not be read, so nothing was changed. Check it for a formatting mistake, or restore a config/profile.yml.bak- file.";

export async function GET() {
  const current = profileForWrite(careerOpsRoot());
  if ("error" in current) return Response.json({ error: UNREADABLE }, { status: 409 });
  return Response.json({ details: readDetails(current.base), describedRoles: describedRoles(current.base), exists: current.existed }, { headers: { "Cache-Control": "no-store" } });
}

// Saves only the fields that were changed on the form.
export async function POST(req: Request) {
  let changes: unknown;
  try {
    changes = await req.json();
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  const error = detailsError(changes);
  if (error) return Response.json({ error }, { status: 400 });
  const current = profileForWrite(careerOpsRoot());
  if ("error" in current) return Response.json({ error: UNREADABLE }, { status: 409 });
  const next = applyDetails(current.base, changes as Record<string, string>);
  if (!current.existed && !readDetails(next).name) {
    return Response.json({ error: "Add your name first. It starts your profile." }, { status: 400 });
  }
  try {
    const backup = atomicWriteWithBackup(current.file, yaml.dump(next, { lineWidth: 100, noRefs: true }));
    return Response.json({ ok: true, backup: backup && path.basename(backup), details: readDetails(next), describedRoles: describedRoles(next) });
  } catch {
    return Response.json({ error: "Your details could not be saved. Nothing was changed." }, { status: 500 });
  }
}
