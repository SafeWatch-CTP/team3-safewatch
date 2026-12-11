// Re-exports external and infrastructure adapters. Import from @project/services,
// never from a provider SDK directly.
// Boilerplate — generic queue helpers (enqueue, encode/decode). Example branches
// add typed helpers (enqueueItemCreated, enqueueThumbnail).
export {
  queueClient,
  enqueue,
  enqueueIncidentReported,
  INCIDENT_REPORTED_JOB,
  enqueueSosTriggered,
  SOS_TRIGGERED_JOB,
  type JobMessage,
  encodeJobMessage,
  decodeJobMessage,
} from "./queue";
export {
  uploadAttachment,
  downloadAttachment,
  storageAvailable,
  safeBlobName,
  MAX_ATTACHMENT_BYTES,
} from "./storage";
export { stagePayload, onStage } from "./notify";
export {
  clearSafetyFacilitiesCache,
  findCitySafetyFacilities,
  getSafetyFacilitiesSource,
  safetyFacilitiesHealth,
  type NearbySafetyFacilities,
  type SafetyFacilitiesHealth,
  type SafetyFacility,
  type SafetyFacilityKind,
  type SafetyFacilitySource,
} from "./openstreetmap";
export {
  geocoderHealth,
  resetGeocoder,
  searchAddresses,
  type GeocodeNear,
  type GeocodeResult,
  type GeocodeResults,
  type GeocodeSource,
  type GeocoderHealth,
} from "./geocode";
export {
  isPushServiceEndpoint,
  sendWebPush,
  webPushEnabled,
  webPushHealth,
  webPushPublicKey,
  type PushPayload,
  type PushResult,
  type PushTarget,
  type WebPushHealth,
} from "./web-push";

export {
  emailEnabled,
  emailHealth,
  sendEmail,
  type EmailHealth,
  type EmailMessage,
  type EmailResult,
} from "./email";

export {
  summarizeIncident,
  briefIncident,
  type SummaryInput,
  type SummaryResult,
  type FailureReason,
  type BriefInput,
  type BriefResult,
  type BriefFailureReason,
} from "./summarize";

export * from "./transcribe";
