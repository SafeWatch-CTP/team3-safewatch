# SafeWatch Homepage Dashboard Specification

## Goal
Authenticated users need a central home dashboard (`/`) to immediately view nearby safety incidents and real-time alerts upon signing in. Combining an interactive map with a side-by-side incident list lets users locate report markers geographically while quickly scanning incident summaries.

## Behavior
1. **Dual-Layout Interface**:
   - On desktop viewports (`>= 920px`), the home dashboard renders a two-column workspace: an interactive Leaflet map populated with severity-coded incident markers on the left, paired with a scrollable incident list on the right.
   - On mobile and tablet viewports (`< 920px`), the layout stacks cleanly with the interactive map above the scrollable incident list.
2. **Bidirectional Marker & List Sync**:
   - Clicking or activating an incident item in the list smoothly pans and centers the map to that incident's coordinates, elevates and highlights its map marker, and reveals expanded incident details.
   - Clicking or activating a marker on the map centers the map on that location, highlights the marker, updates the map summary overlay, and scrolls + focuses the corresponding item in the incident list.
3. **Responsive, Dark Mode, & Accessibility**:
   - Full dark mode support driven by system preference (`prefers-color-scheme: dark`) and an accessible theme toggle button persisted in `localStorage`, including automatic light/dark basemap tile switching.
   - Keyboard navigation across map markers (`Tab`, `ArrowLeft`/`ArrowRight`/`ArrowUp`/`ArrowDown`, `Home`/`End`, `Enter`/`Space`) and incident list items (`ArrowUp`/`ArrowDown`, `Home`/`End`, `Enter`/`Space`) with visible `:focus-visible` indicators.
4. **Session-Scoped Data Fetching**:
   - Incident markers, incident summaries, nearby safety facilities, and user location updates are fetched using the authenticated user's session cookie (`credentials: "include"`). Unauthenticated requests return `401` and redirect back to sign-in.

## Out of Scope
- New incident creation form.
- Incident edit or delete modal flows.

## Verification Checklist
- **Dual View Render Test**: Sign in and open `/` to verify both the interactive map with markers and the scrollable incident list render populated data without console or runtime errors.
- **Marker & List Sync Check**: Click a list item to confirm the map pans to its coordinates and highlights the pin; click a map marker to confirm the matching list item receives focus, scrolls into view, and highlights its summary.
- **Responsive & Accessibility Pass**: Verify layout adapts across desktop and mobile viewports, dark mode toggles cleanly across UI and map tiles, and keyboard navigation works across both map pins and list items.
