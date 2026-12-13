---
type: feature
---
# An incident reported by a resident is labelled "Community report" wherever it is read

## Why
The map and the feed show a resident's report exactly like a weather alert or
a 311 record. A reader can't tell an unverified tip from a neighbor apart from
city data, and that changes how much they should trust it. Every report
already records where it came from; the label puts that in front of the
reader.

## Where it lives
- `packages/domain/src/queries/incidents.ts`: `listRecentIncidents` and
  `getIncidentDetail` return `isCommunityReport`, worked out from `source`.
  `listRecentIncidents` feeds both the Feed tab and the home map.
- `apps/web/app/_components/community-report-label.tsx`: the label, one
  component used by all three surfaces so the wording and styling can't
  drift apart.
- `apps/web/app/incident_feed/incident-feed-list.tsx`: the label on a feed
  card.
- `apps/web/app/_components/incident-map-model.ts`: `MapIncident` carries
  `isCommunityReport`.
- `apps/web/app/page.tsx`: passes `isCommunityReport` through to the map.
- `apps/web/app/_components/incident-map-leaflet.tsx`: the label in an
  incident popup.
- `apps/web/app/incident_feed/[id]/page.tsx`: the label in the detail page's
  header.

## Behavior

**Which incidents are labelled**
- An incident is a community report when its `source` is `USER_REPORT`: it
  was filed by a signed-in user (see [self-report](self-report.md)).
- Every other incident has no "Community report" label: National Weather Service alerts
  (`nws`), 311 requests (`nyc311`), the seeded dispatch fixture (`DEMO_CAD`)
  and any row with no source. An MTA incident may separately carry the safe
  public source label `MTA`, which does not make it a community report.
- The label depends only on where the incident came from. It stays the same
  whatever the incident's status, severity or category, and whether or not
  anyone has answered Still there (see [still-there](still-there.md)).

**What the reader sees**
- The label is the words "Community report", on a neutral grey pill, with a
  small people icon in front. It is never red (red means SOS only, see
  [design-system](../design-system.md)) and never the accent colour, so it
  doesn't read as a warning or as a control.
- **Feed card:** the label sits on the card's top line, after the category:
  "Live · Traffic hazard" then the pill. The card is one link, so a screen
  reader hears the label as part of the card's name. On a narrow card the
  line wraps and the label moves to its own line, so it never pushes the
  severity pill off the card.
- **Map popup:** the label sits on the popup's eyebrow line, after the
  category, above the title.
- **Detail page:** the label is a third chip in the header, after the
  severity and status chips.
- The icon is decorative (`aria-hidden`). The words carry the meaning, so
  the label is still understood without colour or the icon.

**What it does not change**
- The map pin is unchanged: its fill is severity and its face is category
  (see [incident-pin](incident-pin.md)). A pin's accessible name is
  unchanged too; the label is read in the popup the pin opens.
- The raw `source` string doesn't reach the browser. The pages receive the
  boolean `isCommunityReport` and a safe public source label (`MTA` or null).

## Examples

| State / input | Behavior |
|---|---|
| Incident with `source = USER_REPORT` in the feed | Card shows "Community report" after the category |
| Same incident's map popup and detail page | Label on the popup's eyebrow line and as a header chip |
| NWS alert (`source = nws`) | No label anywhere |
| 311 request (`source = nyc311`) | No label anywhere |
| MTA alert (`source = mta`) | No "Community report" label; the separate source label reads `MTA` |
| Seeded dispatch incident (`source = DEMO_CAD`) | No label anywhere |
| Incident with no source | No label anywhere |
| Resident report that has been resolved or expired, opened by link | Detail page still shows the label |
| Screen reader on a community report's feed card | The label's words are read as part of the card's link name |

## Verify
- `pnpm vitest run tests/integration/incident-feed.test.ts`:
  `listRecentIncidents` and `getIncidentDetail` return `isCommunityReport`
  true for a `USER_REPORT` row and false for `nws`, `nyc311`, `DEMO_CAD`
  and a row with no source, and neither returns `source`.
- Manual check with `pnpm dev` running, signed in:
  - File a report from the home map. Its feed card, its map popup and its
    detail page each show "Community report".
  - Open an NWS or 311 incident in each of the three places: no label.
  - Turn the screen grey (DevTools → Rendering → Emulate vision
    deficiencies → Achromatopsia): the label is still readable as words.
  - Screen reader on the Feed tab: tabbing to a community report's card
    reads "Community report" with the card.

## Constraints & decisions
- **The label isn't on the pin.** A pin already carries two signals (fill
  for severity, face for category) in a small space. A third would crowd it,
  and the popup is one tap away.
- **A boolean for community status, not the source string.** Pages only need to know "is this a
  resident's report". Sending `source` would put internal values (`nyc311`,
  `DEMO_CAD`) into the browser for every page to compare against, and a
  renamed source would quietly break the label. The separate public source
  label is allow-listed and currently exposes only `MTA`.
- **`DEMO_CAD` is not a community report.** The seed's dispatch fixture
  stands in for a city feed, so it is labelled as one.
- **"Community report", not "Unverified".** The label says where the report
  came from rather than judging it. Whether people nearby still see it is
  what Still there / Not there is for.
- **One component for all three places**, so the wording and look can only
  change together.

## Out of scope
- Filtering the feed or the map by source; no spec.
- A label for verified incidents (`verifiedAt`); no spec.
- Showing who filed a report; reports are attributed, but the reporter is
  never shown.
- Any change to the pin's design or its accessible name; see
  [incident-pin](incident-pin.md).
- Alerting nearby users when a report is filed; see
  [nearby-incident-push](../alerts/nearby-incident-push.md), which covers
  ingested incidents only.
