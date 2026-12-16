/**
 * THE SHAPE EVERY ALERTS-FEED COMPONENT READS
 *
 * page.tsx fills it from listAlertFeed() in @project/domain: the current
 * user's AlertLog rows joined to their parent Alert. Declared here rather
 * than imported from @project/db so the client bundle never pulls in Prisma;
 * the domain query's return type is checked against it where page.tsx
 * passes the rows in.
 */

// Mirrors the AlertSeverity enum in alerts.prisma.
export type AlertSeverity = "EMERGENCY" | "CRITICAL" | "WARNING" | "INFO";

/**
 * What kind of emergency the alert is about — the pill on each row.
 *
 * An alert's type is its incident's category (an uncategorized incident reads
 * as OTHER). SOS is the one value with no incident behind it, because an SOS
 * alert is raised by the user rather than by a reported event.
 */
export type AlertType =
    | "SOS"
    | "CRIME"
    | "FIRE"
    | "MEDICAL"
    | "SEVERE_WEATHER"
    | "TRAFFIC_HAZARD"
    | "CIVIL_UNREST"
    | "OTHER";

export type AlertFeedItem = {
    id: string;
    title: string;
    body: string;
    /** Drives the row's glow. */
    severity: AlertSeverity;
    /** Shown in the pill. */
    type: AlertType;
    /** ISO 8601. When this alert reached the user — AlertLog.sentAt. */
    receivedAt: string;
    /** ISO 8601 once the user marked it read, else null. */
    readAt: string | null;
    /** ISO 8601 once the user cleared it out of the feed, else null. */
    dismissedAt: string | null;
    /** How far the user was from the incident, in metres. Null for an SOS. */
    distanceMeters: number | null;
};
