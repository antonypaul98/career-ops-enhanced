import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { starterProfile } from "@/lib/example-profile.mjs";
import { isMapping } from "@/lib/portals-config.mjs";

type Doc = Record<string, unknown>;

/**
 * config/profile.yml as the base for a partial write.
 *
 * DATA-LOSS GUARD (maintainer, bug-class #649/#704/#920/#958): distinguish
 * "no profile yet" (safe to start from the example's app settings) from "profile
 * EXISTS but is malformed" (NEVER overwrite: that would silently destroy it).
 */
export function profileForWrite(root: string): { file: string; base: Doc; existed: boolean } | { file: string; error: string } {
  const file = path.join(root, "config", "profile.yml");
  if (!fs.existsSync(file)) {
    try {
      const example = yaml.load(fs.readFileSync(path.join(root, "config", "profile.example.yml"), "utf8"));
      return { file, base: starterProfile(example), existed: false };
    } catch {
      return { file, base: {}, existed: false };
    }
  }
  let parsed: unknown;
  try {
    parsed = yaml.load(fs.readFileSync(file, "utf8"));
  } catch {
    return { file, error: "config/profile.yml exists but is not valid YAML — refusing to overwrite it." };
  }
  // Valid YAML can still be a list, scalar, or null. Treating those as an
  // empty profile would discard the existing document on this partial write.
  if (!isMapping(parsed)) {
    return { file, error: "config/profile.yml must contain named settings, not a list or single value. Refusing to overwrite it." };
  }
  return { file, base: parsed as Doc, existed: true };
}
