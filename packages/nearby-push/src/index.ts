// Nearby-incident push, shared by the web app and the worker (ADR-0022).
// Behavior: docs/specs/alerts/nearby-incident-push.md
export {
  bearingDegrees,
  COMMUNITY_REPORT_TITLE,
  compassPoint,
  DELIVERY_CONCURRENCY,
  distanceMeters,
  formatMiles,
  matchNearby,
  NEARBY_PUSH_RADIUS_METERS,
  NEARBY_PUSH_RADIUS_MILES,
  notifyNearbyUsers,
  pushFor,
  reportPushFor,
  roundedFeet,
  type NearbyMatch,
  type NearbyPushDeps,
  type NearbyPushSummary,
  type ReportOptions,
} from "./matcher";
export {
  notifyAboutReport,
  REPORT_PUSH_GRACE_MS,
  REPORT_PUSH_WINDOW_MS,
  runReportPushRound,
  type ReportPushRoundSummary,
} from "./report";
