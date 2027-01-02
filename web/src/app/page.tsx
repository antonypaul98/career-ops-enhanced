import { readApplications, readInbox, doctorState } from "@/lib/career-ops";
import { todaySnapshot } from "@/lib/home/today-snapshot.mjs";
import { scoreNum } from "@/lib/format";
import { OnboardingBanner } from "@/components/onboarding-banner";
import { ExampleProfileNotice } from "@/components/example-profile-notice";
import { FirstRunHome } from "@/components/home/first-run-home";
import { TodayDashboard } from "@/components/home/today-dashboard";

export const dynamic = "force-dynamic"; // always read fresh local files at request time (never at build — CI has no user data)

export default function Home() {
  const snapshot = { applications: readApplications(), inbox: readInbox() };
  const { phase, onboardingNeeded } = doctorState(snapshot);
  // First run (truly empty install): the CV-upload takeover IS the home — value
  // before commitment. The full dashboard returns once they have a CV or any data.
  if (phase === "first-run") return <FirstRunHome />;

  const { inbox, applications, live } = todaySnapshot(snapshot, scoreNum);
  // Established / in-between: the dual-loop retention dashboard. Show the setup
  // banner whenever ANY prereq is missing (mirrors the core doctor.mjs), so a
  // portals-missing user is nudged rather than told "all caught up".
  return (
    <>
      {/* The same column as the dashboard below, which brings its own padding. */}
      <div className="mx-auto max-w-5xl px-6 [&>*]:mt-6 [&>*]:mb-0">
        {onboardingNeeded && <OnboardingBanner />}
        <ExampleProfileNotice />
      </div>
      <TodayDashboard applications={applications} live={live} inbox={inbox} inBetween={phase === "in-between"} />
    </>
  );
}
