// One incident category's glyph, rendered as React. The map's pins need the
// same artwork as a markup string, so both read CATEGORY_GLYPH in
// incident-map-model.ts rather than each keeping its own icon table.
// Behavior: docs/specs/incidents/incident-pin.md.
import { GLYPH_SVG_ATTRS, categoryGlyph } from "./incident-map-model";

export function CategoryGlyph({
  category,
  size = 16,
}: {
  category: string;
  size?: number;
}) {
  return (
    <svg width={size} height={size} {...GLYPH_SVG_ATTRS} aria-hidden="true">
      {categoryGlyph(category).map(([tag, attrs], index) =>
        tag === "circle" ? (
          <circle key={index} {...attrs} />
        ) : (
          <path key={index} {...attrs} />
        )
      )}
    </svg>
  );
}
