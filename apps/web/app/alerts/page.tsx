/**
 * ALERTS PAGE
 * URL: /alerts  — the bell in the bottom nav
 *
 * What does this page do?
 *  - Shows the alerts that reached the logged-in user, newest first
 *    (docs/specs/alerts/alert-feed.md).
 *  - Offers the push-notification switch for this browser
 *    (docs/specs/alerts/nearby-incident-push.md).
 *  - Runs on the server (no "use client"). The user always comes from
 *    currentUserId(), never from the URL or the browser, so a user can only
 *    ever see their own feed. No session means no feed: the visitor is sent
 *    to the landing page to sign in.
 */

import {AuthenticationRequiredError, currentUserId} from '@project/auth';
import {webPushPublicKey} from '@project/services';
import {redirect} from 'next/navigation';
import {Suspense} from 'react';
import {SectionErrorBoundary} from '../_components/section-error-boundary';
import {AlertsFeedSection, AlertsFeedSkeleton} from './alerts-feed-section';
import {PushToggle} from './push-toggle';

export const dynamic = "force-dynamic";

export const metadata = { title: "Alerts" };

export default async function AlertsPage() {
    let userId: string;
    try {
        userId = await currentUserId();
    } catch (error) {
        // Signed out, or a session that expired since the page was last open.
        // redirect() signals by throwing, and this catch is the only one in
        // the route, so nothing swallows it.
        if (error instanceof AuthenticationRequiredError) redirect("/");
        throw error;
    }

    // One instant for the whole render: the window filter and every row's
    // "8m ago" have to agree on what time it is, and two Date() calls do not.
    const now = new Date();

    return (
        <main className="px-2 pt-2 pb-6 md:mx-auto md:max-w-3xl">
            <div className="-mx-2 min-h-[calc(100dvh-10.5rem)] space-y-5 rounded-3xl border border-white/70 bg-panel/70 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_8px_32px_rgba(47,85,232,0.15)] backdrop-blur-2xl backdrop-saturate-125">
                {/* The status line wraps under the title and switch. */}
                <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <h1 className="whitespace-nowrap font-display text-[32px] font-extrabold leading-[1.05] tracking-tight text-fg">
                        <span className="font-medium text-accent">Alerts</span>{" "}
                        <span className="font-light text-fg">Feed</span>
                    </h1>
                    {/* Read per request, so one built image serves any key pair.
                        Outside the feed's boundaries: a failed feed never hides it. */}
                    <PushToggle publicKey={webPushPublicKey()} />
                </header>
                {/* The feed streams in behind its own skeleton; a failed read
                    replaces only the feed with a retry card that refetches it. */}
                <SectionErrorBoundary title="your alerts">
                    <Suspense fallback={<AlertsFeedSkeleton />}>
                        <AlertsFeedSection userId={userId} now={now} />
                    </Suspense>
                </SectionErrorBoundary>
            </div>
        </main>
    );
}
