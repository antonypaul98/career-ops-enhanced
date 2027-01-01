import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as yaml from "js-yaml";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { resumeGaps } from "@/lib/resume-review.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ReviewItem = { id: string; section: string; text: string; heading: boolean; line: number; approved: boolean; parentId?: string; parent?: string };
type ReviewApi = {
  listReviewItems(root: string): { sha256: string; items: ReviewItem[] };
  approveReviewItems(root: string, input: { ids: string[]; sha256: string }): Promise<number>;
};

// Loaded at runtime from the checkout, like bound-cv.mjs, so the CLI and the
// dashboard share one parser, one id scheme and one write path.
function core(): Promise<ReviewApi> {
  const file = path.join(resolveCodeRoot(process.cwd(), process.env), "career-profile.mjs");
  return import(/* turbopackIgnore: true */ pathToFileURL(file).href);
}

function candidate(): Record<string, unknown> {
  try {
    const config = yaml.load(fs.readFileSync(path.join(careerOpsRoot(), "config", "profile.yml"), "utf8")) as { candidate?: Record<string, unknown> } | null;
    return config?.candidate ?? {};
  } catch {
    return {};
  }
}

export async function GET() {
  const root = careerOpsRoot();
  if (!fs.existsSync(path.join(root, "cv.md"))) return NextResponse.json({ sha256: null, items: [], gaps: [] });
  try {
    const review = (await core()).listReviewItems(root);
    return NextResponse.json({ ...review, gaps: resumeGaps(review.items, candidate()) }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Your résumé facts could not be read. Check data/career-profile.yml." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let body: { ids?: unknown; sha256?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  const { ids, sha256 } = body ?? {};
  if (!Array.isArray(ids) || !ids.length || ids.length > 1000 || !ids.every((id) => typeof id === "string") || typeof sha256 !== "string") {
    return NextResponse.json({ error: "Choose at least one fact to approve." }, { status: 400 });
  }
  try {
    return NextResponse.json({ approved: await (await core()).approveReviewItems(careerOpsRoot(), { ids, sha256 }) });
  } catch (error) {
    if ((error as { code?: string })?.code === "STALE_REVIEW") {
      return NextResponse.json({ error: "The CV changed since you reviewed it. Check the list again." }, { status: 409 });
    }
    return NextResponse.json({ error: "Approval could not be saved. Nothing was changed." }, { status: 500 });
  }
}
