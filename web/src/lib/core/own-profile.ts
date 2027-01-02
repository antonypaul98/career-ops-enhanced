import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { withoutExample } from "@/lib/example-profile.mjs";

type Doc = Record<string, unknown>;

/** The shipped example. It lives with the app, which may not be where the user's data is. */
export function exampleProfile(): Doc | null {
  try {
    const file = path.join(/* turbopackIgnore: true */ resolveCodeRoot(process.cwd(), process.env), "config", "profile.example.yml");
    return yaml.load(fs.readFileSync(file, "utf8")) as Doc;
  } catch {
    return null;
  }
}

/** config/profile.yml without values left over from the example person; null when absent or unreadable. */
export function ownProfile(): Doc | null {
  try {
    const doc = yaml.load(fs.readFileSync(path.join(careerOpsRoot(), "config", "profile.yml"), "utf8"));
    return doc && typeof doc === "object" ? (withoutExample(doc, exampleProfile()) as Doc) : null;
  } catch {
    return null;
  }
}
