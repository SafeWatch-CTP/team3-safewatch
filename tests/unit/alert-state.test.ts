import {describe, expect, it} from "vitest";
import {
    ALERT_VIEWS,
    actionsFor,
    alertCounts,
    alertState,
    alertsInState,
    distanceLabel,
    withState,
} from "../../apps/web/app/alerts/alert-state";
import type {AlertFeedItem} from "../../apps/web/app/alerts/alert-feed-item";

// Where an alert sits, and the "1.4 mi away" line:
// docs/specs/alerts/alert-feed.md
const alert = (over: Partial<AlertFeedItem> = {}): AlertFeedItem => ({
    id: "a1",
    title: "Structural fire",
    body: "Crews on scene.",
    severity: "CRITICAL",
    type: "FIRE",
    receivedAt: "2026-12-14T12:00:00.000Z",
    readAt: null,
    dismissedAt: null,
    distanceMeters: null,
    ...over,
});

const AT = "2026-12-14T12:30:00.000Z";

describe("alertState", () => {
    it("is inbox while neither timestamp is set", () => {
        expect(alertState(alert())).toBe("inbox");
    });

    it("is read once readAt is set", () => {
        expect(alertState(alert({readAt: AT}))).toBe("read");
    });

    it("is dismissed once dismissedAt is set", () => {
        expect(alertState(alert({dismissedAt: AT}))).toBe("dismissed");
    });

    it("prefers dismissed over read, so clearing a read alert takes one move", () => {
        expect(alertState(alert({readAt: AT, dismissedAt: AT}))).toBe("dismissed");
    });
});

describe("alertsInState and alertCounts", () => {
    const list = [
        alert({id: "unread"}),
        alert({id: "read", readAt: AT}),
        alert({id: "gone", dismissedAt: AT}),
        alert({id: "unread-2"}),
    ];

    it("puts each alert in exactly one view", () => {
        const counts = alertCounts(list);
        expect(counts).toEqual({inbox: 2, read: 1, dismissed: 1});
        expect(counts.inbox + counts.read + counts.dismissed).toBe(list.length);
    });

    it("counts every view, including the empty ones", () => {
        expect(alertCounts([])).toEqual({inbox: 0, read: 0, dismissed: 0});
    });

    it("filters to one view and keeps the order it was given", () => {
        expect(alertsInState(list, "inbox").map((a) => a.id)).toEqual(["unread", "unread-2"]);
        expect(alertsInState(list, "read").map((a) => a.id)).toEqual(["read"]);
        expect(alertsInState(list, "dismissed").map((a) => a.id)).toEqual(["gone"]);
    });

    it("offers a view for every state an alert can be in", () => {
        expect(ALERT_VIEWS.map((view) => view.id)).toEqual(["inbox", "read", "dismissed"]);
    });
});

describe("actionsFor", () => {
    it("never offers the state the alert is already in", () => {
        for (const view of ALERT_VIEWS) {
            expect(actionsFor(view.id).map((action) => action.state)).not.toContain(view.id);
        }
    });

    it("offers read and dismiss from the inbox", () => {
        expect(actionsFor("inbox")).toEqual([
            {state: "read", label: "Read"},
            {state: "dismissed", label: "Dismiss"},
        ]);
    });

    it("offers a way back from both of the other views", () => {
        expect(actionsFor("read").map((a) => a.state)).toContain("inbox");
        expect(actionsFor("dismissed").map((a) => a.state)).toEqual(["inbox"]);
    });
});

describe("withState", () => {
    it("moves an unread alert into read, and the state follows", () => {
        const next = withState(alert(), "read", AT);
        expect(next.readAt).toBe(AT);
        expect(alertState(next)).toBe("read");
    });

    it("keeps the original read time when an alert is restored and read again", () => {
        const earlier = "2026-12-14T11:00:00.000Z";
        expect(withState(alert({readAt: earlier}), "read", AT).readAt).toBe(earlier);
    });

    it("clears both timestamps on the way back to the inbox", () => {
        const next = withState(alert({readAt: AT, dismissedAt: AT}), "inbox", AT);
        expect(next).toMatchObject({readAt: null, dismissedAt: null});
        expect(alertState(next)).toBe("inbox");
    });

    it("dismisses without disturbing readAt, so Restore returns it to read", () => {
        const next = withState(alert({readAt: AT}), "dismissed", AT);
        expect(next.readAt).toBe(AT);
        expect(alertState(next)).toBe("dismissed");
    });

    it("does not mutate the alert it was given", () => {
        const original = alert();
        withState(original, "dismissed", AT);
        expect(original.dismissedAt).toBeNull();
    });
});

describe("distanceLabel", () => {
    it("says nothing when no distance was recorded", () => {
        expect(distanceLabel(null)).toBeNull();
    });

    it("rounds to a tenth of a mile", () => {
        expect(distanceLabel(1609.344)).toBe("1 mi away");
        expect(distanceLabel(2253)).toBe("1.4 mi away");
    });

    it("does not print a false precision under a tenth of a mile", () => {
        expect(distanceLabel(12)).toBe("under 0.1 mi away");
        expect(distanceLabel(0)).toBe("under 0.1 mi away");
    });

    it("ignores a distance that cannot be true", () => {
        expect(distanceLabel(-5)).toBeNull();
        expect(distanceLabel(Number.NaN)).toBeNull();
    });
});
