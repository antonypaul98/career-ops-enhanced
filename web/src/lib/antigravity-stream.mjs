// Documented NDJSON protocol, not Claude's similarly named stream format:
// https://antigravity.google/docs/cli/headless/
import { ANTIGRAVITY_MODEL, ANTIGRAVITY_INIT_MODELS } from "./antigravity-fencing.mjs";

export function antigravityFailure(value) {
  const text = typeof value === "string" ? value : "";
  if (/quota[\s\S]*(?:exceed|exhaust|unavailable)|rate.?limit(?:ed|[\s\S]*(?:exceed|reach))|resource.exhausted|usage.?limit[\s\S]*(?:exceed|reach)|\b429\b|credits? exhausted/i.test(text))
    return "Antigravity usage limit reached. Stopped without retry or paid-credit fallback.";
  if (/unauth|authentication[\s\S]*(?:fail|error|required)|(?:required|please|must)[\s\S]*(?:login|sign.?in)|invalid.*token|expired.*token|\b401\b/i.test(text))
    return "Antigravity authentication is unavailable. Sign in interactively before retrying.";
  if (/permission[\s\S]*(?:denied|reject)|soft.denied|denied.*tool|not allowed|CAREER_OPS_TOOL_DENIED/i.test(text))
    return "Antigravity denied a required tool. Nothing was published; review the worker permissions.";
  if (/timeout|timed.out|deadline/i.test(text)) return "Antigravity timed out. Nothing was published.";
  return null;
}

export function parseAntigravityEvent(line) {
  let event;
  try { event = JSON.parse(line); } catch { return null; }
  if (event?.event === "init") {
    if (event.init?.permission_mode !== "request-review" || !ANTIGRAVITY_INIT_MODELS.includes(event.init?.model))
      return { error: "Antigravity reported an unexpected model or permission mode; stopped safely." };
    return { initialized: true, status: `Antigravity ready (${ANTIGRAVITY_MODEL}; read-only worker)` };
  }
  if (event?.event === "step_update") {
    const step = event.step_update;
    if (!step || step.step_type === "user_input") return null;
    const failure = step.tool_info?.error;
    if (failure) return { error: antigravityFailure(failure.message) || "Antigravity could not read a required source. Nothing was published." };
    if (step.step_type === "tool")
      return { error: "Antigravity attempted a forbidden tool. Nothing was published." };
    // Never expose tool parameters/output, reasoning, candidate text or partial
    // reports. The final response is handled exactly once through the existing
    // evaluation/C05 envelope filters; result.response repeats streamed deltas.
    return { status: step.step_type === "tool" ? "Reading evaluation sources" : "Preparing validated response" };
  }
  if (event?.event !== "result") return null;
  const result = event.result;
  if (result?.num_turns !== undefined && result.num_turns !== 1)
    return { error: "Antigravity reported unexpected additional turns. Nothing was published." };
  if (result?.status !== "SUCCESS")
    return { error: antigravityFailure(result?.error || result?.status) || "Antigravity evaluation failed. Nothing was published." };
  if (Array.isArray(result.denied_actions) && result.denied_actions.length)
    return { error: "Antigravity denied a required tool. Nothing was published; review the worker permissions." };
  if (typeof result.response !== "string" || !result.response.trim())
    return { error: "Antigravity completed without a usable response. Nothing was published." };
  const tokens = result.usage?.total_tokens;
  return { text: result.response, completed: true,
    ...(Number.isSafeInteger(tokens) && tokens >= 0 ? { tokens, tokensAreTotal: true } : {}), costUsd: null };
}
