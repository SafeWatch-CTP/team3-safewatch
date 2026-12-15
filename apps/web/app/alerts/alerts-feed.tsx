/**
 * THE ALERTS FEED LIST
 *
 * Takes the alerts it should show and renders them. Picking the time window,
 * paging and loading data are the caller's job (alerts-panel.tsx), so this
 * can be reused for the short alerts strip on the home page.
 *
 * The house list pattern (docs/specs/design-system.md): flush rows separated
 * by `divide-y divide-border`, the single radius and border carried by the
 * panel around them. Rows no longer float as separate cards — a column of
 * glowing cards read as a stack of unrelated objects, and at desktop width
 * the glow is a wide smear rather than an accent.
 *
 * Severity is the word, in that severity's ink, after a dot of the same ink
 * (the `--color-alert-*-ink` tokens). The pale `--color-alert-*` fills stay
 * where a fill belongs; they are 2:1 on white and could never carry text.
 *
 * `now` is the server's render instant and is passed straight through to
 * RelativeTime, which owns the "8m ago" label and keeps it current.
 */

import {AlertTypeIcon} from './alert-type-icon';
import {RelativeTime} from './relative-time-label';
import {actionsFor, alertState, distanceLabel, type AlertState} from './alert-state';
import type {AlertFeedItem, AlertSeverity, AlertType} from './alert-feed-item';

/**
 * One ink per severity. The word is always printed, so colour is a shortcut
 * for those who can see it and never the only cue: the four hues are too
 * close to separate (the pale emergency and critical fills are 1.07:1), and
 * a colour-blind reader is left with the word either way.
 */
const SEVERITY: Record<AlertSeverity, {label: string; dot: string; ink: string}> = {
    EMERGENCY: {label: "Emergency", dot: "bg-alert-emergency-ink", ink: "text-alert-emergency-ink"},
    CRITICAL: {label: "Critical", dot: "bg-alert-critical-ink", ink: "text-alert-critical-ink"},
    WARNING: {label: "Warning", dot: "bg-alert-warning-ink", ink: "text-alert-warning-ink"},
    INFO: {label: "Info", dot: "bg-alert-info-ink", ink: "text-alert-info-ink"},
};

// SEVERE_WEATHER reads as "Severe weather": sentence case, because the chip
// is no longer uppercased by its own styling.
const typeLabel = (type: AlertType) => {
    const words = type.replace(/_/g, " ").toLowerCase();
    return type === "SOS" ? "SOS" : words.charAt(0).toUpperCase() + words.slice(1);
};

function PinGlyph() {
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 shrink-0" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 10c0 4.4-8 12-8 12s-8-7.6-8-12a8 8 0 0 1 16 0Z" />
            <circle cx="12" cy="10" r="3" />
        </svg>
    );
}

export function AlertsFeed({alerts, now, emptyMessage, onMove, pending}: {
    alerts: AlertFeedItem[];
    now: Date;
    emptyMessage: string;
    /** Moves one alert to another view. The caller owns the request. */
    onMove: (id: string, state: AlertState) => void;
    /** The alert whose move is in flight, if any: its buttons wait. */
    pending: string | null;
}) {
    if (alerts.length === 0) {
        return <p className="px-5 py-12 text-center text-sm text-muted">{emptyMessage}</p>;
    }

    return (
        <ul className="divide-y divide-border">
            {alerts.map((alert) => {
                const severity = SEVERITY[alert.severity];
                const state = alertState(alert);
                const distance = distanceLabel(alert.distanceMeters);

                return (
                    <li
                        key={alert.id}
                        // Focusable only by script: "Show more" moves focus to the
                        // first row it reveals (alerts-panel.tsx). The outline is
                        // inset because the panel clips its children.
                        tabIndex={-1}
                        className="grid gap-x-6 gap-y-3 px-4 py-5 transition-colors hover:bg-tint/35 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:grid-cols-[minmax(0,1fr)_auto] sm:px-6"
                    >
                        {/* Severity and time lead on a phone, where the row is one
                            column and they would otherwise land under the body. */}
                        <p className="flex items-baseline gap-2 text-sm sm:order-2 sm:flex-col sm:items-end sm:gap-1 sm:text-right">
                            <span className={`inline-flex items-center gap-2 font-semibold ${severity.ink}`}>
                                <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${severity.dot}`} />
                                {severity.label}
                            </span>
                            <span aria-hidden="true" className="text-muted sm:hidden">·</span>
                            <span className="sr-only">, </span>
                            {/* tabular-nums so the column of times doesn't shuffle as digits change. */}
                            <RelativeTime receivedAt={alert.receivedAt} now={now} className="text-[13px] text-muted tabular-nums" />
                        </p>

                        <div className="min-w-0 sm:order-1">
                            <p className="break-words font-display text-lg font-semibold leading-[1.25] tracking-tight text-fg sm:text-xl">
                                {alert.title}
                            </p>
                            <p className="mt-1.5 break-words text-sm leading-[1.5] text-muted">{alert.body}</p>

                            {/* How far away it was when the alert was raised, not
                                where the incident is from here now. */}
                            {distance && (
                                <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
                                    <PinGlyph />
                                    {distance}
                                </p>
                            )}

                            <div className="mt-3 flex flex-wrap items-center gap-2">
                                <span className="inline-flex items-center gap-1.5 rounded-lg border border-accent/20 bg-accent/10 py-1 pl-2 pr-2.5 text-[13px] font-medium text-accent-deep">
                                    <AlertTypeIcon type={alert.type} size={16} />
                                    {typeLabel(alert.type)}
                                </span>

                                <span className="ml-auto flex gap-2">
                                    {actionsFor(state).map((action) => (
                                        <button
                                            key={action.state}
                                            type="button"
                                            disabled={pending === alert.id}
                                            onClick={() => onMove(alert.id, action.state)}
                                            className="min-h-11 rounded-xl border border-accent/25 px-4 text-sm font-medium text-accent transition-colors hover:bg-accent/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-progress disabled:opacity-60"
                                        >
                                            {action.label}
                                            <span className="sr-only">: {alert.title}</span>
                                        </button>
                                    ))}
                                </span>
                            </div>
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}
