# ADR-0015: A local fixture and configurable OpenStreetMap facility provider

## Status

Accepted

## Context

The nearby emergency-services map needs police, fire and emergency-department
locations. OpenStreetMap's Overpass API can return current community-mapped
facilities without an API key, but it is a network dependency and receives the
user's saved coordinates. The repository's seam contract requires local
development to use a stand-in by default, with production selected through
configuration; Upstash is the documented exception.

The application also opens Google Maps directions when a user selects a
facility. Google receives the saved origin and facility destination only
after that user action.

## Decision

Use one normalized facility-provider interface in `packages/services/`.

- Local development and tests default to a bundled NYC sample-data file.
  The records are explicitly demo-only, are not represented as real
  emergency facilities, and do not offer Google Maps directions.
- Setting `SAFETY_FACILITIES_OVERPASS_URL` selects the configured Overpass
  endpoint. Deployment configures this variable; the local default makes no
  external request. The provider sends the saved location in a bounded
  5 km query, returns at most 50 nearest facilities, and times out after
  10 seconds.
- The map identifies which data source it is showing. Sample mode warns that
  its records are not real destinations; Overpass mode attributes
  OpenStreetMap and offers Google Maps directions after explicit activation.
- `/api/health` reports the selected facility source and verifies that the
  local sample data is available when sample mode is selected. It does not
  call Overpass: third-party availability does not gate application traffic.
  The authenticated nearby-facilities route reports provider failures using
  the standard error shape and the map offers a retry action.
- Tests use the local fixture or a mocked provider response and never access
  the network.

## Consequences

- **Easier**: a fresh clone can exercise the map without a cloud account or
  external network access; deployments can select an Overpass-compatible
  endpoint without a code change.
- **Harder**: local sample data is not suitable for real navigation and only
  covers the NYC demo area. The UI must keep its demo warning prominent and
  disable directions in sample mode.
- **Harder**: production facility lookups depend on the configured provider's
  availability and OpenStreetMap coverage. The map can retry a failed lookup,
  but facility search is not part of readiness.
- **Accepted privacy tradeoff**: in Overpass mode, the saved origin is sent
  to the configured provider when nearby facilities load. Google receives
  origin and destination coordinates only when the user requests directions.

## See also

- [seams.md](../specs/seams.md) — the local-default seam contract.
- [nearby-emergency-services](../specs/location/nearby-emergency-services.md)
  — user-visible facility search and navigation behavior.
