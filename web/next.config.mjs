import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Read while the app is compiled, so /api/version names the code being served.
// Read on request, they named whatever the checkout had moved on to since.
function buildSha() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: import.meta.dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true,
    }).trim();
  } catch {
    return ""; // installed without git
  }
}
const { version: buildVersion } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // The floating edge controls own the corners; suppress Next.js's dev-only N badge.
  devIndicators: false,
  // Inlined into the compiled code; not read from the environment at runtime.
  env: { CAREER_OPS_BUILD_SHA: buildSha(), CAREER_OPS_BUILD_VERSION: buildVersion },
  // Two lockfiles exist on purpose (repo root + web/), so Next would infer the
  // repo root as the workspace root. On Windows that misinference can send
  // Turbopack's postcss workers into an unbounded respawn loop that exhausts
  // all RAM (vercel/next.js#92978) — pin the root to this app.
  turbopack: { root: import.meta.dirname },
  // Allow a throwaway build dir (e.g. BUILD_DIST=.next-prod) so a production
  // `next build` can run without clobbering a live `next dev` .next.
  ...(process.env.BUILD_DIST ? { distDir: process.env.BUILD_DIST } : {}),
};

export default nextConfig;
