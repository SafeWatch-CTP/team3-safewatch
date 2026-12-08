/**
 * THE FEED PART OF /alerts
 * Spec: docs/specs/alerts/alert-feed.md
 *
 * Reads the user's alerts on the server and hands them to the panel. It sits
 * behind its own Suspense skeleton and error boundary in page.tsx, so a slow
 * or failed read affects only the feed and never the push switch above it.
 */

import {listAlertFeed} from '@project/domain';
import type {AlertFeedItem} from './alert-feed-item';
import {AlertsPanel} from './alerts-panel';

export async function AlertsFeedSection({userId, now}: {userId: string; now: Date}) {
    const alerts: AlertFeedItem[] = await listAlertFeed(userId, now);
    return <AlertsPanel alerts={alerts} now={now} />;
}

export function AlertsFeedSkeleton() {
    return (
        <div aria-busy="true" className="-mx-2 space-y-5 rounded-3xl border border-white/70 bg-panel/70 p-4">
            <p role="status" className="sr-only">
                Loading your alerts…
            </p>
            <div aria-hidden="true" className="space-y-3">
                <div className="h-8 w-32 animate-pulse rounded bg-surface" />
                <div className="h-10 w-full animate-pulse rounded-full bg-surface" />
                <div className="h-24 animate-pulse rounded-2xl bg-surface" />
                <div className="h-24 animate-pulse rounded-2xl bg-surface" />
            </div>
        </div>
    );
}
