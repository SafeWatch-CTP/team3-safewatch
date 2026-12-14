---
type: infrastructure
---
# Specs

A spec describes how one part of the system behaves: its flow, its
boundaries, its error states and how it's tested. Specs change with the code
and link to the ADRs behind them.

Each spec has a `type:` in its frontmatter. `infrastructure` specs are
contracts that cut across the app and sit at the top of this folder.
`feature` specs describe what a user can do and live under
`docs/specs/<domain>/`.

Start a feature spec from [`_template-feature.md`](_template-feature.md);
every section is required. Start an infrastructure spec from
[`_template-infrastructure.md`](_template-infrastructure.md): it opens with
Purpose and closes with Verify and Key ADRs, and the middle takes whatever
shape fits.

A spec is written in the session that builds the behavior. It's drafted from
the issue, reviewed and corrected by a person, and lands in the same PR as the
code. After that, any PR that changes the behavior updates the spec. Issues
link to specs, never the other way round. [CONTRIBUTING](../../CONTRIBUTING.md)
has the whole process.

## Infrastructure

| Spec | What it covers | Key ADRs |
|---|---|---|
| [monorepo](monorepo.md) | Apps vs packages layout, dependency rules, the `@project` scope placeholder | 0001, 0009 |
| [seams](seams.md) | The seam pattern: a local stand-in by default, the real cloud service when an env var is set | 0005, 0008, 0003 |
| [storage](storage.md) | Local vs real Azure for blob and queue storage | 0006, 0008, 0005 |
| [web](web.md) | Health endpoint, honest loading and error states in the UI, the server entry ritual, the error shape (404, never 403) | 0003, 0009 |
| [auth](auth.md) | How the server gets the current user, behind one seam | 0003 |
| [deploy](deploy.md) | Container build, Azure topology, config from env only, kill switches | 0008, 0013, 0014 |
| [observability](observability.md) | Structured logs, request IDs, what gets measured | |
| [design-system](design-system.md) | Tokens, surfaces and interaction standards | |

## Features

[contact-management](contact-management.md) (emergency contacts) is the one
feature spec at the top level. The rest are grouped by domain.

**Alerts** (`alerts/`)
- [alert-feed](alerts/alert-feed.md): a user catches up on the alerts that reached them
- [nearby-incident-push](alerts/nearby-incident-push.md): a push when a new incident is reported near you
- [trigger-sos](alerts/trigger-sos.md): trigger an SOS alert to your emergency contacts
- [sos-button](alerts/sos-button.md): the SOS dial's contacts tile
- [sos-email](alerts/sos-email.md): emergency contacts get a triggered SOS by email
- [sos-resolve](alerts/sos-resolve.md): mark yourself safe; only one SOS is active at a time

**Auth** (`auth/`)
- [github-oauth](auth/github-oauth.md): GitHub sign-in and profile completion

**Contacts** (`contacts/`)
- [emergency-contact-form](contacts/emergency-contact-form.md): the emergency contact form

**Incidents** (`incidents/`)
- [incident-map](incidents/incident-map.md): the home map of incidents and nearby emergency services
- [incident-pin](incidents/incident-pin.md): what an incident pin shows
- [incident-feed](incidents/incident-feed.md): browse, filter and open recent incidents in the Feed tab
- [nearby-and-detail](incidents/nearby-and-detail.md): incidents near you, and one incident's details
- [public-feed-ingestion](incidents/public-feed-ingestion.md): NWS alerts and NYC 311 reports become incidents automatically
- [mta-alert-layer](incidents/mta-alert-layer.md): MTA subway alerts on a map layer the user switches on
- [self-report](incidents/self-report.md): a signed-in user reports an incident
- [community-report-label](incidents/community-report-label.md): resident reports are labelled "Community report"
- [still-there](incidents/still-there.md): people nearby confirm a report, and unconfirmed reports expire
- [voice-report](incidents/voice-report.md): record a voice note while filing a report
- [voice-transcription](incidents/voice-transcription.md): the voice note becomes editable description text
- [ai-incident-summary](incidents/ai-incident-summary.md): a plain-language AI summary on every incident
- [facilities-coachmark](incidents/facilities-coachmark.md): the map introduces its facilities control once per session

**Location** (`location/`)
- [user-location](location/user-location.md): set your location from the device or an address (ADR 0012)
- [location-on-map](location/location-on-map.md): the map pins your saved location
- [nearby-emergency-services](location/nearby-emergency-services.md): nearby emergency services on the map
- [distance-to-incident](location/distance-to-incident.md): how far away an incident is
