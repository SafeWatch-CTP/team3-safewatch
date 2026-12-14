"use client";

/**
 * THE ALERTS FEED (inside the glowing card page.tsx draws)
 *
 * Owns the state the feed needs and nothing else:
 *  - which view is selected (inbox / read / dismissed)
 *  - which time window is selected (24 hours / 7 days)
 *  - how many rows of that view are on screen
 *  - the move that is in flight, and the one the server hasn't confirmed yet
 *
 * Needs "use client" for useState. The rows themselves are rendered by
 * AlertsFeed, which stays presentational, and every rule about where an alert
 * sits lives in alert-state.ts, which is pure and tested in node.
 *
 * Both lists are derived from the same `alerts` prop, so switching views or
 * windows resets paging rather than carrying a count across a different list.
 *
 * The window switch is a pair of aria-pressed buttons, not a tablist — the
 * known, accepted deviation for a two-item switch in
 * docs/specs/design-system.md, matching the Add/Contacts toggle. The three
 * views are a tablist, because three is past that deviation.
 */

import {useEffect, useMemo, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {AlertsFeed} from './alerts-feed';
import {ALERT_VIEWS, alertCounts, alertsInState, withState, type AlertState} from './alert-state';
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
    const router = useRouter();
    const [windowId, setWindowId] = useState<WindowId>('day');
    const [view, setView] = useState<AlertState>('inbox');
    const [visible, setVisible] = useState(PAGE_SIZE);
    // A move the server has not confirmed yet, so the row leaves at once.
    const [moved, setMoved] = useState<Record<string, AlertState>>({});
    const [pending, setPending] = useState<string | null>(null);
    // Said after a switch, which swaps the list without moving focus, and
    // after a move, which takes a row out from under the pointer.
    const [announcement, setAnnouncement] = useState("");
    // After "Show more", focus goes to the first row it revealed: the button
    // is gone once the list runs out.
    const rows = useRef<HTMLDivElement>(null);
    const focusRow = useRef<number | null>(null);

    const active = WINDOWS.find((item) => item.id === windowId) ?? WINDOWS[0];
    const activeView = ALERT_VIEWS.find((item) => item.id === view) ?? ALERT_VIEWS[0];

    // The server's rows, with any unconfirmed move laid over them.
    const current = useMemo(
        () => alerts.map((alert) => {
            const state = moved[alert.id];
            return state ? withState(alert, state, new Date().toISOString()) : alert;
        }),
        [alerts, moved],
    );

    const inWindow = useMemo(
        () => alertsIn(current, active.days, now).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
        [current, active.days, now],
    );
    const counts = useMemo(() => alertCounts(inWindow), [inWindow]);
    const inView = useMemo(() => alertsInState(inWindow, view), [inWindow, view]);

    const shown = inView.slice(0, visible);
    const remaining = inView.length - shown.length;
    const emptyMessage = inWindow.length === 0 ? active.empty : activeView.empty;

    useEffect(() => {
        if (focusRow.current === null) return;
        const row = rows.current?.querySelectorAll("li")[focusRow.current];
        focusRow.current = null;
        row?.focus();
    }, [visible]);

    function say(count: number, what: string) {
        setAnnouncement(count === 0 ? `No alerts ${what}.` : `${count} alert${count === 1 ? "" : "s"} ${what}.`);
    }

    function selectWindow(next: WindowId) {
        setWindowId(next);
        setVisible(PAGE_SIZE);
        const item = WINDOWS.find((w) => w.id === next) ?? WINDOWS[0];
        say(alertsInState(alertsIn(current, item.days, now), view).length,
            `in ${activeView.label.toLowerCase()} from the last ${item.label}`);
    }

    function selectView(next: AlertState) {
        setView(next);
        setVisible(PAGE_SIZE);
        const item = ALERT_VIEWS.find((v) => v.id === next) ?? ALERT_VIEWS[0];
        say(counts[next], `in ${item.label.toLowerCase()}`);
    }

    async function move(id: string, state: AlertState) {
        setPending(id);
        // Shown first, kept only if the server agrees.
        setMoved((before) => ({...before, [id]: state}));
        try {
            const res = await fetch(`/api/v1/alerts/${id}/state`, {
                method: "PUT",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({state}),
            });
            if (!res.ok) throw new Error(String(res.status));
            const label = ALERT_VIEWS.find((v) => v.id === state)?.label ?? state;
            setAnnouncement(`Moved to ${label.toLowerCase()}.`);
            // The server's rows are the truth; the overlay is dropped once they
            // arrive, so a move that two tabs made at once settles one way.
            router.refresh();
            setMoved((before) => {
                const {[id]: _moved, ...rest} = before;
                return rest;
            });
        } catch {
            setMoved((before) => {
                const {[id]: _moved, ...rest} = before;
                return rest;
            });
            setAnnouncement("That didn't save. Check your connection and try again.");
        } finally {
            setPending(null);
        }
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

            {/* Three views, so a tablist: the panel each tab controls is the
                list below, which is why they share one id. */}
            <div role="tablist" aria-label="Which alerts to show" className="flex gap-1 overflow-x-auto border-b border-border px-2 py-2 sm:px-4">
                {ALERT_VIEWS.map((item) => (
                    <button
                        key={item.id}
                        type="button"
                        role="tab"
                        id={`alerts-tab-${item.id}`}
                        aria-selected={view === item.id}
                        aria-controls="alerts-list"
                        onClick={() => selectView(item.id)}
                        className={`min-h-11 shrink-0 rounded-xl px-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${view === item.id ? "bg-tint font-semibold text-accent" : "font-medium text-muted hover:text-fg"}`}
                    >
                        {item.label}
                        <span className="ml-2 text-[13px] tabular-nums opacity-80">{counts[item.id]}</span>
                    </button>
                ))}
            </div>

            <p role="status" aria-live="polite" className="sr-only">{announcement}</p>

            <div
                ref={rows}
                id="alerts-list"
                role="tabpanel"
                aria-labelledby={`alerts-tab-${view}`}
                className="flex-1"
            >
                <AlertsFeed alerts={shown} now={now} emptyMessage={emptyMessage} onMove={move} pending={pending} />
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
