/**
 * WHERE AN ALERT SITS, AND HOW FAR AWAY IT WAS
 *
 * Pure, so the rules can be tested in node without a DOM. The feed's three
 * views are derived from two timestamps rather than stored as a status: a
 * row is dismissed, or read, or still in the inbox, in that order, so
 * dismissing something already read does not need both undone.
 *
 * `alertState` matches the domain function of the same name, which the API
 * route writes through. If the two ever disagree, the server is right.
 */

import type {AlertFeedItem} from './alert-feed-item';

export type AlertState = "inbox" | "read" | "dismissed";

export const ALERT_VIEWS: {id: AlertState; label: string; empty: string}[] = [
    {id: "inbox", label: "Inbox", empty: "Nothing waiting. Alerts you haven't read yet land here."},
    {id: "read", label: "Read", empty: "Alerts you mark read are kept here."},
    {id: "dismissed", label: "Dismissed", empty: "Alerts you clear are kept here."},
];

export function alertState(alert: Pick<AlertFeedItem, "readAt" | "dismissedAt">): AlertState {
    if (alert.dismissedAt) return "dismissed";
    if (alert.readAt) return "read";
    return "inbox";
}

/** The alerts in one view, in the order they were given. */
export function alertsInState(alerts: AlertFeedItem[], state: AlertState): AlertFeedItem[] {
    return alerts.filter((alert) => alertState(alert) === state);
}

/** How many alerts sit in each view. Every view is present, even at zero. */
export function alertCounts(alerts: AlertFeedItem[]): Record<AlertState, number> {
    const counts: Record<AlertState, number> = {inbox: 0, read: 0, dismissed: 0};
    for (const alert of alerts) counts[alertState(alert)]++;
    return counts;
}

/**
 * The row's own buttons: what it can become from where it is. Read is only
 * offered to something unread, and nothing offers the state it is already in.
 */
export function actionsFor(state: AlertState): {state: AlertState; label: string}[] {
    switch (state) {
        case "inbox":
            return [{state: "read", label: "Read"}, {state: "dismissed", label: "Dismiss"}];
        case "read":
            return [{state: "inbox", label: "Unread"}, {state: "dismissed", label: "Dismiss"}];
        case "dismissed":
            return [{state: "inbox", label: "Restore"}];
    }
}

const METERS_PER_MILE = 1609.344;

/**
 * "1.4 mi away", in the same words the push notification used — see
 * formatMiles in packages/nearby-push. Duplicated rather than imported
 * because this module is in the client bundle and that package is not.
 * Null distance means there is nothing to say: an SOS has no incident, and
 * rows written before the column existed never recorded one.
 */
export function distanceLabel(meters: number | null): string | null {
    if (meters === null || !Number.isFinite(meters) || meters < 0) return null;
    const miles = meters / METERS_PER_MILE;
    if (miles < 0.1) return "under 0.1 mi away";
    return `${Number(miles.toFixed(1))} mi away`;
}

/**
 * The same alert, as it will be once the server has moved it. Used to show a
 * move at once rather than after the round trip; the refreshed server data
 * replaces it. Keeping this pure is what lets the optimistic row and the
 * real one be checked against each other in a test.
 */
export function withState(alert: AlertFeedItem, state: AlertState, atIso: string): AlertFeedItem {
    switch (state) {
        case "dismissed":
            return {...alert, dismissedAt: atIso};
        case "read":
            return {...alert, readAt: alert.readAt ?? atIso, dismissedAt: null};
        case "inbox":
            return {...alert, readAt: null, dismissedAt: null};
    }
}
