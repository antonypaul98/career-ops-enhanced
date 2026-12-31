// Next.js calls register() once when a server process starts (not during build).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startScanScheduler } = await import("@/lib/scheduler-status");
    startScanScheduler();
  }
}
