"use client";

/**
 * THE ALERTS FEED (inside the glass panel page.tsx draws)
 *
 * Owns the two pieces of state the feed needs and nothing else:
 *  - which time window is selected (24 hours / 7 days)
 *  - how many rows of that window are on screen
 *
 * Needs "use client" for useState. The rows themselves are rendered by
 * AlertsFeed, which stays presentational.
 *
 * Both lists are derived from the same `alerts` prop, so switching windows
 * resets paging rather than carrying a count across a different-sized list.
 *
 * The window switch is a pair of aria-pressed buttons, not a tablist — the
 * known, accepted deviation for a two-item switch in
 * docs/specs/design-system.md, matching the Add/Contacts toggle. It is a
 * segmented track rather than two full-width buttons: at the head of a card
 * it sits beside the heading instead of spanning the panel.
 */

import {useEffect, useMemo, useRef, useState} from 'react';
import {AlertsFeed} from './alerts-feed';
import type {AlertFeedItem} from './alert-feed-item';

const PAGE_SIZE = 5;

type WindowId = 'day' | 'week';

const WINDOWS: {id: WindowId; label: string; days: number; empty: string}[] = [
    {id: 'day', label: '24 hours', days: 1, empty: "No alerts in the last 24 hours."},
    {id: 'week', label: '7 days', days: 7, empty: "No alerts in the last 7 days."},
];

function alertsIn(alerts: AlertFeedItem[], days: number, now: Date) {
    const cutoff = now.getTime() - days * 24 * 60 * 60_000;
    return alerts.filter((alert) => new Date(alert.receivedAt).getTime() >= cutoff);
}

export function AlertsPanel({alerts, now}: {alerts: AlertFeedItem[]; now: Date}) {
    const [windowId, setWindowId] = useState<WindowId>('day');
    const [visible, setVisible] = useState(PAGE_SIZE);
    // Said after a window switch, which swaps the list without moving focus.
    const [announcement, setAnnouncement] = useState("");
    // After "Show more", focus goes to the first row it revealed: the button
    // is gone once the list runs out.
    const rows = useRef<HTMLDivElement>(null);
    const focusRow = useRef<number | null>(null);

    const active = WINDOWS.find((item) => item.id === windowId) ?? WINDOWS[0];

    const inWindow = useMemo(
        () => alertsIn(alerts, active.days, now).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
        [alerts, active.days, now],
    );

    const shown = inWindow.slice(0, visible);
    const remaining = inWindow.length - shown.length;

    useEffect(() => {
        if (focusRow.current === null) return;
        const row = rows.current?.querySelectorAll("li")[focusRow.current];
        focusRow.current = null;
        row?.focus();
    }, [visible]);

    function selectWindow(next: WindowId) {
        setWindowId(next);
        setVisible(PAGE_SIZE);
        const item = WINDOWS.find((w) => w.id === next) ?? WINDOWS[0];
        const count = alertsIn(alerts, item.days, now).length;
        setAnnouncement(count === 0 ? item.empty : `${count} alert${count === 1 ? "" : "s"} in the last ${item.label}.`);
    }

    function showMore() {
        focusRow.current = visible;
        setVisible(visible + PAGE_SIZE);
    }

    return (
        <div className="flex min-h-full flex-col">
            {/* The card's head: what the list is, how much of it there is, and
                the window it covers. The count is of the whole window, not of
                the rows on screen, so paging never changes it. */}
            <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-b border-border px-4 py-5 sm:px-6">
                <div>
                    <h2 className="flex items-center gap-2.5 font-display text-xl font-bold tracking-tight text-fg sm:text-2xl">
                        Latest nearby
                        <span className="grid min-w-8 place-items-center rounded-xl bg-tint px-2 py-1 text-sm font-semibold text-accent-deep tabular-nums">
                            {inWindow.length}
                        </span>
                    </h2>
                    <p className="mt-1 text-sm text-muted">
                        Newest first <span aria-hidden="true">·</span> last {active.label}
                    </p>
                </div>

                <div className="flex gap-1 rounded-full bg-tint p-1">
                    {WINDOWS.map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            aria-pressed={windowId === item.id}
                            onClick={() => selectWindow(item.id)}
                            className={`min-h-11 rounded-full px-5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${windowId === item.id ? "bg-surface font-semibold text-accent shadow-[0_1px_3px_rgba(47,85,232,0.18)]" : "font-medium text-accent-deep/70 hover:text-accent-deep"}`}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
            </header>

            <p role="status" className="sr-only">{announcement}</p>

            <div ref={rows} className="flex-1">
                <AlertsFeed alerts={shown} now={now} emptyMessage={active.empty} />
            </div>

            {remaining > 0 && (
                <div className="border-t border-border p-4 sm:p-5">
                    <button
                        type="button"
                        onClick={showMore}
                        className="min-h-11 w-full rounded-xl border border-accent/15 bg-accent/10 px-4 text-sm font-medium text-accent-strong transition-colors hover:bg-accent/15 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                    >
                        Show {Math.min(remaining, PAGE_SIZE)} more
                    </button>
                </div>
            )}
        </div>
    );
}
