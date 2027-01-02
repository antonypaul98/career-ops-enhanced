// port-in-use.mjs — what to tell a user whose dashboard could not take its port.
//
// Next answers with a stack trace ending in EADDRINUSE. The usual cause is the
// dashboard itself, already running, so the useful answer is its address.
//
// Asked only after next has failed, never before it starts: a port misread here
// can then cost a hint, and can never stop a start that would have worked.

import { createServer, isIPv6 } from "node:net";
import { isLoopbackHost } from "./origin-guard.mjs";
import { isWildcardAddress } from "./bind-host.mjs";

/** The port next uses when nobody names one. */
export const DEFAULT_PORT = 3000;

/**
 * The port this run asked next for, or null when that cannot be told.
 *
 * `next dev` moves to the next free port unless one was named, so an unnamed
 * port is not the reason a dev run failed.
 *
 * @param {{command: string, extra?: string[], envPort?: string}} input
 * @returns {number|null}
 */
export function requestedPort({ command, extra = [], envPort }) {
  let named = envPort || undefined;
  for (let i = 0; i < extra.length; i++) {
    const flag = String(extra[i]);
    if (flag === "-p" || flag === "--port") named = String(extra[++i] ?? "");
    else if (flag.startsWith("--port=")) named = flag.slice("--port=".length);
    else if (/^-p\d/.test(flag)) named = flag.slice(2);
  }
  if (named === undefined) return command === "start" ? DEFAULT_PORT : null;
  const port = /^\d+$/.test(named) ? Number(named) : 0;
  return port >= 1 && port <= 65535 ? port : null;
}

/** Is another program holding this port? Opens it for an instant to find out. */
export function isPortTaken(port, host) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", (error) => resolve(error.code === "EADDRINUSE"));
    probe.listen({ port, host, exclusive: true }, () => probe.close(() => resolve(false)));
  });
}

/** The address a browser on this machine would use for that bind. */
export function dashboardUrl(port, host) {
  const name = isLoopbackHost(host) || isWildcardAddress(host) ? "localhost" : host;
  return `http://${isIPv6(name) ? `[${name}]` : name}:${port}`;
}

/**
 * The Career Ops dashboard answering there, or null for anything else.
 *
 * Whatever holds the port is unknown, so nothing it says is repeated unless it
 * has the shape of our own /api/version answer.
 *
 * @returns {Promise<{version: string, sha: string, pid: number|null}|null>}
 */
export async function runningDashboard(port, host, timeoutMs = 5000) {
  // The socket's own address, not "localhost", which may resolve to ::1.
  const url = isWildcardAddress(host) ? `http://127.0.0.1:${port}` : `http://${isIPv6(host) ? `[${host}]` : host}:${port}`;
  try {
    const response = await fetch(`${url}/api/version`, {
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await response.json();
    if (!/^web \d[\w.-]{0,30}$/.test(body?.version) || typeof body.coreVersion !== "string") return null;
    return {
      version: body.version,
      sha: /^[0-9a-f]{4,40}$/.test(body.sha) ? body.sha : "",
      pid: Number.isSafeInteger(body.pid) && body.pid > 1 ? body.pid : null, // absent before this was added
    };
  } catch {
    return null;
  }
}

/** The command that lists who is listening on a port. */
function findCommand(port, platform) {
  if (platform === "win32") return `netstat -ano | findstr :${port}`;
  // Linux's lsof leaves out a process whose name has an unclosed bracket, and
  // next's is cut to "next-server (v1".
  if (platform === "linux") return `ss -ltnp | grep :${port}`;
  return `lsof -nP -iTCP:${port} -sTCP:LISTEN`;
}

/**
 * @param {{port: number, host: string, dashboard: {version: string, sha: string, pid: number|null}|null,
 *          command: string, platform: string}} input
 * @returns {string}
 */
export function portInUseMessage({ port, host, dashboard, command, platform }) {
  const stop = (pid) => (platform === "win32" ? `taskkill /T /F /PID ${pid}` : `kill ${pid}`);
  const start = command === "start" ? "npm start" : "npm run dev";
  const otherPort = port < 65535 ? port + 1 : DEFAULT_PORT;
  const steps = dashboard?.pid
    ? [`Stop it:      ${stop(dashboard.pid)}`, `Start again:  ${start}`]
    : [
        `Find its process number (PID):  ${findCommand(port, platform)}`,
        `Stop it:                        ${stop("<number>")}`,
        `Start again:                    ${start}`,
      ];
  const freeIt = steps.map((step, index) => `  ${index + 1}. ${step}`);
  if (dashboard) {
    const build = dashboard.sha ? `${dashboard.version}, build ${dashboard.sha}` : dashboard.version;
    return [
      "",
      `Career Ops is already running (${build}). Open ${dashboardUrl(port, host)}`,
      "",
      "If you have just updated, it keeps showing the old version until you stop it:",
      ...freeIt,
    ].join("\n");
  }
  return [
    "",
    `Career Ops could not start: another program is using port ${port}, and it did not answer as Career Ops.`,
    "",
    `Use another port:  ${start} -- -p ${otherPort}`,
    `Or, if it is a program you can close, free port ${port}:`,
    ...freeIt,
  ].join("\n");
}

/**
 * The message for a failed run, or null when its port was not the problem.
 *
 * @param {{command: string, extra?: string[], envPort?: string, host: string, platform: string}} input
 * @returns {Promise<string|null>}
 */
export async function explainFailedStart({ command, extra, envPort, host, platform }) {
  const port = requestedPort({ command, extra, envPort });
  if (port === null || !(await isPortTaken(port, host))) return null;
  return portInUseMessage({ port, host, dashboard: await runningDashboard(port, host), command, platform });
}
