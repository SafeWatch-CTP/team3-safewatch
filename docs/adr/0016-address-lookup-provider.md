# ADR-0016: A local fixture and configurable Nominatim address lookup

## Status

Proposed

## Context

Users who can't or won't share their device location need a way to set it
that doesn't require knowing their coordinates. Typing a street address is
the natural one, and it needs a geocoder: a service that turns an address
into a point. OpenStreetMap's Nominatim does this without an API key, which
fits the OpenStreetMap tiles and Overpass data the map already uses.

Nominatim is a network dependency, and the public instance has a usage
policy: at most one request per second, an identifying User-Agent, results
cached, and no search-as-you-type. The seam contract
([seams.md](../specs/seams.md)) requires local development to use a stand-in
by default, with the real provider selected by one environment variable.

## Decision

Add an address-lookup provider to `packages/services/`, shaped like the
facility provider in [ADR-0015](0015-emergency-facility-data-provider.md).

- Local development and tests default to a bundled fixture of a few NYC
  addresses and landmarks. A query matches a fixture entry by its normalized
  text. The UI says the lookup is demo-only when the fixture is in use.
- Setting `GEOCODER_NOMINATIM_URL` (a Nominatim-compatible `/search`
  endpoint) selects the real provider. No API key is involved.
- The browser never calls the provider. It calls the authenticated
  `GET /api/v1/geocode`, and the server makes the provider request, so the
  User-Agent is set and the endpoint can't be used as an open proxy.
- The provider asks for one result, restricted to the United States. The
  server caches results in memory for 24 hours and spaces provider requests
  at least one second apart. Lookups happen only when the user submits the
  address, never per keystroke.
- `/api/health` reports the selected address-lookup source and whether its
  configuration is valid. It never calls Nominatim: a third party's
  availability doesn't gate traffic.
- Tests use the fixture or a mocked `fetch` and never touch the network.

## Consequences

- **Easier**: a fresh clone can exercise address entry with no account and
  no network; production switches provider by configuration alone. No new
  npm dependency; the provider is called with `fetch`.
- **Harder**: the fixture only knows a handful of NYC addresses, so local
  address entry is a demo. The map tap and coordinate entry still work
  everywhere.
- **Harder**: the in-memory cache and request spacing are per server
  instance. That's within the public policy at this app's scale (one
  replica); heavier use needs a self-hosted or paid Nominatim-compatible
  endpoint, which is the same environment variable.
- **Accepted privacy tradeoff**: in Nominatim mode the typed address text
  (not the user's id) is sent to the configured provider. The point the user
  saves still goes only to our own store.

## See also

- [seams.md](../specs/seams.md) — the local-default seam contract.
- [user-location](../specs/location/user-location.md) — the feature that uses it.
