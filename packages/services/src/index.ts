// Re-exports external and infrastructure adapters. Import from @project/services,
// never from a provider SDK directly.
// Boilerplate — generic queue helpers (enqueue, encode/decode). Example branches
// add typed helpers (enqueueItemCreated, enqueueThumbnail).
export { queueClient, enqueue, type JobMessage, encodeJobMessage, decodeJobMessage } from "./queue";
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
  findManhattanSafetyFacilities,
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
