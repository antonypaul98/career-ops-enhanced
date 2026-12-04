// Antigravity CLI 1.5.23 contract: https://antigravity.google/docs/permissions?tab=cli
// Session-only overrides; never change the user's global permissions or billing.
export const ANTIGRAVITY_VERSION = "1.5.23";
export const ANTIGRAVITY_MODEL = "Gemini 4 Hydrogen (High)";
export const ANTIGRAVITY_REQUIRED_FLAGS = Object.freeze([
  "--settings", "--output-format", "--disable-slash-commands", "--print-timeout", "--model",
]);

export function antigravityPolicy({ writes, network }) {
  if (writes) throw new Error("Antigravity is restricted to read-only Career Ops workers.");
  return {
    agentMode: "",
    toolPermission: "request-review",
    allowNonWorkspaceAccess: false,
    enableTerminalSandbox: true,
    useG1Credits: false,
    modelProvider: "",
    disableSlashCommands: true,
    permissions: {
      allow: network ? ["read_url(*)"] : [],
      ask: [],
      deny: ["write_file(*)", "command(*)", "unsandboxed(*)", "mcp(*)", "execute_url(*)",
        ...(!network ? ["read_url(*)"] : [])],
    },
  };
}

export function fenceAntigravityArgs(args, capabilities) {
  // Accept only the two argv forms owned by clis.ts; no caller-supplied modes,
  // resume IDs, remote agents, paid providers or permission overrides can pass.
  if (!Array.isArray(args) || args[0] !== "-p" || typeof args[1] !== "string" || !args[1].trim()
      || !([2, 4].includes(args.length))
      || (args.length === 4 && (args[2] !== "--output-format" || args[3] !== "stream-json"))) {
    throw new Error("Unsupported Antigravity invocation; refusing unverified permissions.");
  }
  return [...args, "--settings", JSON.stringify(antigravityPolicy(capabilities)),
    "--model", ANTIGRAVITY_MODEL, "--disable-slash-commands", "--print-timeout", "600s"];
}
