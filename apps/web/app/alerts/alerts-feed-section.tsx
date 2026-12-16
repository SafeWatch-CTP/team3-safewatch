/**
 * THE FEED PART OF /alerts
 * Spec: docs/specs/alerts/alert-feed.md
 *
 * Reads the user's alerts on the server and hands them to the panel. It sits
 * behind its own Suspense skeleton and error boundary in page.tsx, so a slow
 * or failed read affects only the feed and never the push switch beside the title.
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
        <div aria-busy="true">
            <p role="status" className="sr-only">
                Loading your alerts…
            </p>
            {/* The card's own chrome, so the head doesn't jump into place when
                the feed arrives: a head bar, then two rows at row height. */}
            <div aria-hidden="true">
                <div className="flex items-center justify-between gap-6 border-b border-border px-4 py-5 sm:px-6">
                    <div className="w-full max-w-56 space-y-2">
                        <div className="h-7 animate-pulse rounded-lg bg-tint" />
                        <div className="h-4 w-2/3 animate-pulse rounded bg-tint" />
                    </div>
                    <div className="h-13 w-48 shrink-0 animate-pulse rounded-full bg-tint" />
                </div>
                <div className="divide-y divide-border">
                    <div className="h-[132px] animate-pulse bg-tint/40" />
                    <div className="h-[132px] animate-pulse bg-tint/40" />
                </div>
            </div>
        </div>
    );
}
