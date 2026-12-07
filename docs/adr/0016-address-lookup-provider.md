# ADR-0016: A local fixture and configurable Photon address lookup

## Status

Proposed

## Context

Users who can't or won't share their device location need a way to set it
that doesn't require knowing their coordinates. Typing a street address is
the natural one, and in an emergency it has to be quick: suggestions should
appear while the user types, so a few characters and one tap pick the place.
That needs a geocoder (a service that turns text into points) that permits
search-as-you-type.

OpenStreetMap's Nominatim was considered first, since it needs no API key and
matches the map's OpenStreetMap data. Its public usage policy forbids
autocomplete, so it can only back a submit-then-confirm form. Photon, also
built on OpenStreetMap data, is designed for type-ahead and needs no key. Its
public instance (`photon.komoot.io`) allows use "as long as the number of
requests stay in a reasonable limit"; heavy use is throttled or banned, with
no numeric limit published, and availability isn't guaranteed. Paid
providers (Geoapify, LocationIQ, Mapbox) have better street coverage and rate
guarantees but add an account and a secret.

The seam contract ([seams.md](../specs/seams.md)) requires local development
to use a stand-in by default, with the real provider selected by one
environment variable.

## Decision

Add an address-lookup provider to `packages/services/`, shaped like the
facility provider in [ADR-0015](0015-emergency-facility-data-provider.md),
with Photon as the real provider for both suggestions and lookups.

- Local development and tests default to a bundled fixture of a few NYC
  addresses and landmarks. A query suggests the entries whose normalized
  names start with it. The UI says the lookup is demo-only when the fixture
  is in use.
- Setting `GEOCODER_PHOTON_URL` (a Photon-compatible `/api` endpoint) selects
  the real provider. No API key is involved.
- The browser never calls the provider. It calls the authenticated
  `GET /api/v1/geocode`, and the server makes the provider request, so the
  endpoint can't be used as an open proxy and the provider can be swapped
  without a client change.
- To stay within fair use: the browser asks only after 3 characters and a
  300 ms pause in typing, and cancels a request the user has typed past. The
  server asks for at most 5 results, restricted to the United States and
  biased toward the user's area, caches results in memory for 24 hours, and
  spaces provider requests at least 200 ms apart.
- `/api/health` reports the selected address-lookup source and whether its
  configuration is valid. It never calls Photon: a third party's
  availability doesn't gate traffic.
- Tests use the fixture or a mocked `fetch` and never touch the network.

## Consequences

- **Easier**: a fresh clone can exercise address entry with no account and
  no network; production switches provider by configuration alone. No new
  npm dependency; the provider is called with `fetch`.
- **Harder**: the fixture only knows a handful of NYC places, so local
  address entry is a demo. The map tap and coordinate entry still work
  everywhere.
- **Harder**: the public Photon instance has no guaranteed capacity or
  uptime. If it throttles us or goes down, suggestions stop and the map tap
  and coordinates remain; the fix is a self-hosted or paid
  Photon-compatible endpoint behind the same environment variable.
- **Harder**: the cache and request spacing are per server instance, which
  is enough at one replica.
- **Accepted privacy tradeoff**: in Photon mode the typed address text, and
  the approximate area used for biasing (not the user's id), go to the
  configured provider. The point the user saves still goes only to our own
  store.

## See also

- [seams.md](../specs/seams.md) — the local-default seam contract.
- [user-location](../specs/location/user-location.md) — the feature that uses it.
