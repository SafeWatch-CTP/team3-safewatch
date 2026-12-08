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
        <main className="px-2 pt-2 pb-6 space-y-6 md:mx-auto md:max-w-3xl">
            {/* Read per request, so one built image serves any key pair.
                Outside the feed's boundaries: a failed feed never hides it. */}
            <PushToggle publicKey={webPushPublicKey()} />
            {/* The feed streams in behind its own skeleton; a failed read
                replaces only the feed with a retry card that refetches it. */}
            <SectionErrorBoundary title="your alerts">
                <Suspense fallback={<AlertsFeedSkeleton />}>
                    <AlertsFeedSection userId={userId} now={now} />
                </Suspense>
            </SectionErrorBoundary>
        </main>
    );
}
