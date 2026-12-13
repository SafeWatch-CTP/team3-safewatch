// Chip id <-> IncidentCategory. Kept out of categories.ts, which is generated.
// The ids are the enum values lowercased with underscores as dashes
// ("severe-weather" <-> SEVERE_WEATHER); "all" is the unfiltered feed and maps
// to no enum value.
import { CATEGORY_BY_ID } from "./categories";

export const dbCategoryOf = (id: string): string | undefined =>
  id === "all" ? undefined : id.toUpperCase().replace(/-/g, "_");

export const feedQuery = (category?: string, q?: string) => {
  const params = new URLSearchParams();
  if (category) params.set("category", category);
  if (q) params.set("q", q);
  const query = params.toString();
  return query ? `?${query}` : "";
};

export const feedHref = (category?: string, q?: string) => `/incident_feed${feedQuery(category, q)}`;

export const categoryHref = (id: string, q?: string) => feedHref(dbCategoryOf(id), q);

// IncidentCategory -> chip id, for turning a database row into chip colours.
export const chipIdOf = (category: string) => category.toLowerCase().replace(/_/g, "-");

// Tint, strong colour and icon path for a category, used by the feed card's icon disc.
export const categoryArt = (category: string) =>
  CATEGORY_BY_ID[chipIdOf(category)] ?? CATEGORY_BY_ID.other;

// Grid order, laid out to match the design's 3x3:
//
//   Fire      Assault   Theft          fire     crime     all
//   Weather   Crash     Medical   ->   weather  other     medical
//   Traffic   Unrest    Other          traffic  unrest    uncategorized
//
// Six of the nine land on their designed slot. Assault and Theft are both CRIME
// in the schema and Crash is not a category at all; "Uncategorized" is pinned
// last, so "All" and "Other" take the freed cells.
export const GRID_ORDER = [
  "fire",
  "crime",
  "all",
  "severe-weather",
  "other",
  "medical",
  "traffic-hazard",
  "civil-unrest",
  "uncategorized",
] as const;
