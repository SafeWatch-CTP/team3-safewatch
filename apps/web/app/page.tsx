import { auth, signIn } from "@project/auth/auth";
import { getSavedLocation, listMapIncidents } from "@project/domain";
import { Suspense } from "react";
import { SectionErrorBoundary } from "./_components/section-error-boundary";
import { isAgeBlocked } from "@project/auth";
import { AGE_BLOCK_NOTICE, getAuthErrorNotice } from "./_components/auth-error-notice";
import { profileCompletionRedirect } from "./_components/profile-access";
import { MapScreen, MapScreenSkeleton } from "./_components/map-screen";
import { toMapIncident } from "./_components/incident-map-model";
import { redirect } from "next/navigation";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

// Signed in, this is the map; signed out, the landing page keeps the bare name.
export async function generateMetadata(): Promise<Metadata> {
  const session = await auth();
  return { title: session?.user ? "Map" : { absolute: "SafeWatch" } };
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const [session, params] = await Promise.all([auth(), searchParams]);

  if (!session?.user?.id) {
    // A browser an under-13 answer marked gets the notice and no way to sign
    // in for the mark's 24 hours (docs/specs/auth/github-oauth.md). It
    // outranks the callback's own error, which the refused sign-in also sets.
    const blocked = await isAgeBlocked();
    const notice = blocked ? AGE_BLOCK_NOTICE : getAuthErrorNotice(params.error);
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-lg flex-col justify-center gap-6">
        <header className="space-y-3">
          <div className="flex items-center gap-3">
              <img
                src="/logo.svg"
                alt=""
                aria-hidden="true"
                width={40}
                height={40}
                className="size-10 shrink-0 rounded-xl shadow-[0_6px_18px_rgba(15,23,42,0.14)]"
              />
              <p className="font-display text-lg font-extrabold tracking-tight text-fg">
                SafeWatch
              </p>
            </div>
          <h1 className="text-3xl font-bold tracking-tight">
            Safety starts with staying connected.
          </h1>
          {!blocked && (
            <p className="text-muted">
              Sign in with GitHub to continue to your safety dashboard.
            </p>
          )}
        </header>

        {notice && (
          <p
            role="alert"
            className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
          >
            {notice}
          </p>
        )}

        {!blocked && (
          <form
            action={async () => {
              "use server";
              await signIn("github", { redirectTo: "/" });
            }}
          >
            <button
              type="submit"
              className="w-full rounded-lg bg-accent px-5 py-3 font-semibold text-white transition hover:bg-accent-strong forced-colors:border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Continue with GitHub
            </button>
          </form>
        )}
      </main>
    );
  }

  const profileRedirect = profileCompletionRedirect(session.user.phoneNumber);
  if (profileRedirect) redirect(profileRedirect);

  // The map streams in behind a skeleton the same size; a failed read
  // replaces it with the retry card rather than the whole page.
  // <main> with no classes: the map frame is position:fixed, so the
  // landmark adds no box of its own.
  return (
    <main>
      <SectionErrorBoundary title="the incident map">
        <Suspense fallback={<MapScreenSkeleton />}>
          <MapHome userId={session.user.id} />
        </Suspense>
      </SectionErrorBoundary>
    </main>
  );
}

async function MapHome({ userId }: { userId: string }) {
  // Both reads at once; a Redis failure yields no pin, not a failed page.
  const [incidents, savedLocation] = await Promise.all([
    listMapIncidents(),
    getSavedLocation(userId),
  ]);

  // Only what the map draws crosses to the client; the refresh route cuts
  // the same fields.
  const mapIncidents = incidents.map(toMapIncident);

  return (
    <MapScreen
      incidents={mapIncidents}
      userId={userId}
      savedLocation={savedLocation}
    />
  );
}
