// Reviewed Antigravity CLI contracts: https://antigravity.google/docs/permissions?tab=cli
// Session-only overrides; never change the user's global permissions or billing.
export const ANTIGRAVITY_VERSIONS = Object.freeze(["1.5.23", "1.5.24"]);
// Stable catalog ID selects the model; display names are not identifiers.
export const ANTIGRAVITY_MODEL = "gemini-4-hydrogen-high";
// Reviewed stream init spellings only. Unknown models/labels still fail closed.
export const ANTIGRAVITY_INIT_MODELS = Object.freeze([
  ANTIGRAVITY_MODEL, "Gemini 4 Hydrogen (High)", "Gemini Hydrogen (High)",
]);
export const ANTIGRAVITY_REQUIRED_FLAGS = Object.freeze([
  "--settings", "--input-format", "--output-format", "--disable-slash-commands", "--print-timeout", "--model",
]);

export function antigravityPolicy({ writes }) {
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
      // Explicit denials override inherited project/shared allows. Candidate
      // evidence and the posting are supplied by the backend, never tool reads.
      allow: [],
      ask: [],
      deny: ["read_file(*)", "read_url(*)", "write_file(*)", "command(*)", "unsandboxed(*)", "mcp(*)", "execute_url(*)"],
    },
  };
}

export function fenceAntigravityArgs(args, capabilities) {
  // Accept only the two argv forms owned by clis.ts; no caller-supplied modes,
  // resume IDs, remote agents, paid providers or permission overrides can pass.
  const stdinForm = JSON.stringify(args) === JSON.stringify(["--input-format", "stream-json", "--output-format", "stream-json"]);
  if (!stdinForm && (!Array.isArray(args) || args[0] !== "-p" || typeof args[1] !== "string" || !args[1].trim()
      || !([2, 4].includes(args.length))
      || (args.length === 4 && (args[2] !== "--output-format" || args[3] !== "stream-json")))) {
    throw new Error("Unsupported Antigravity invocation; refusing unverified permissions.");
  }
  return [...args, "--settings", JSON.stringify(antigravityPolicy(capabilities)),
    "--model", ANTIGRAVITY_MODEL, "--disable-slash-commands", "--print-timeout", "600s"];
}
