import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  careerOpsRoot,
  readReport,
  findApplication,
} from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import {
  prepareQualificationEvidence,
} from "@/lib/qualification-evidence.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(req: Request) {
  if (process.env.CAREER_OPS_ENABLE_QUALIFICATION_WRITES !== "1") {
    return reply({ error: "Experience saving is disabled." }, 403);
  }

  const host = req.headers.get("host") || "";
  const origin = req.headers.get("origin") || "";

  if (
    !/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host) ||
    origin !== `http://${host}` ||
    (req.headers.has("sec-fetch-site") &&
      req.headers.get("sec-fetch-site") !== "same-origin")
  ) {
    return reply({ error: "Local same-origin requests only." }, 403);
  }

  if (
    !/^application\/json(?:;|$)/i.test(
      req.headers.get("content-type") || ""
    )
  ) {
    return reply({ error: "JSON required." }, 415);
  }

  let body;

  try {
    const text = await req.text();

    if (Buffer.byteLength(text, "utf8") > 16000) {
      return reply({ error: "Request too large." }, 413);
    }

    body = JSON.parse(text);
  } catch {
    return reply({ error: "Invalid request." }, 400);
  }

  const id = body?.reportId;

  if (
    typeof id !== "string" ||
    !/^\d{1,9}$/.test(id) ||
    !findApplication(id)
  ) {
    return reply({ error: "Application not found." }, 404);
  }

  const report = readReport(id);

  if (!report) {
    return reply({ error: "Report unavailable." }, 404);
  }

  const prepared = prepareQualificationEvidence(
    body, report.content, id
  );

  if ("error" in prepared) {
    return reply({
      error: prepared.error || "Evidence rejected.",
    }, 400);
  }

  try {
    const root = careerOpsRoot();

    const data = path.join(
      /* turbopackIgnore: true */ root,
      "data"
    );

    if (!fs.lstatSync(data).isDirectory()) {
      throw new Error("Invalid data directory");
    }

    const vaultPath = path.join(data, "career-evidence.yml");

    for (const suffix of ["", ".tmp", ".lock", ".lock.recover"]) {
      try {
        const stat = fs.lstatSync(vaultPath + suffix);

        if (stat.isSymbolicLink()) {
          throw new Error("Unsafe evidence path");
        }

        if (suffix === "" && (!stat.isFile() || stat.nlink !== 1)) {
          throw new Error("Invalid evidence file");
        }

        if (suffix === ".tmp") {
          throw new Error("Temporary file requires review");
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          throw error;
        }
      }
    }

    const codeRoot = resolveCodeRoot(process.cwd(), process.env);

    const vault = await import(
      /* turbopackIgnore: true */
      pathToFileURL(
        path.join(codeRoot, "enhanced/evidence-vault.mjs")
      ).href
    );

    await vault.saveEvidenceEntry(root, {
      ...prepared.options,
      preserveExisting: true,
    });

    return reply({
      ok: true,
      message: "Confirmed experience saved.",
      requiresReevaluation: true,
      scoreChanged: false,
    });

  } catch {
    return reply({
      error: "Evidence could not be saved safely.",
    }, 409);
  }
}
