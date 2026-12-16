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
        <main className="flex min-h-[calc(100dvh-8.5rem)] flex-col px-2 pt-2 pb-6 md:mx-auto md:min-h-[calc(100dvh-5rem)] md:max-w-3xl md:px-0">
            {/* The title block sits on the page, not inside the card: the card
                is the feed, and giving it the page's heading as well left no
                line between "this screen" and "this list". */}
            <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 px-2 md:px-0">
                <div>
                    <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-accent lg:text-[15px]">
                        Less noise, more clarity.
                    </p>
                    <h1 className="inline-flex items-center gap-2.5 whitespace-nowrap font-display text-[28px] font-extrabold leading-[1.05] tracking-tight text-fg sm:text-[32px]">
                          <img src="/logo.svg" alt="" aria-hidden="true" width={28} height={28} className="size-7 shrink-0 rounded-lg" />
                          <span>
                              <span className="font-medium text-accent">Alerts</span>{" "}
                              <span className="font-light text-fg">Feed</span>
                          </span>
                      </h1>
                    <p className="mt-2 text-[15px] text-muted">A clear view of what&rsquo;s happening nearby.</p>
                </div>
                {/* Read per request, so one built image serves any key pair.
                    Outside the feed's boundaries: a failed feed never hides it. */}
                <PushToggle publicKey={webPushPublicKey()} />
            </header>

            {/* The glow is the page's one piece of depth and stays on the outer
                edge; everything inside it is flat, so the rows read as one
                list rather than as a stack of cards. */}
            <div className="flex flex-1 flex-col overflow-hidden rounded-3xl border border-white/70 bg-surface shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_8px_32px_rgba(47,85,232,0.15)]">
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
