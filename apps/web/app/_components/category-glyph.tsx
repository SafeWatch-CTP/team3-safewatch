// One incident category's glyph, rendered as React. The map's pins need the
// same artwork as a markup string, so both read CATEGORY_GLYPH in
// incident-map-model.ts rather than each keeping its own icon table.
// Behavior: docs/specs/incidents/incident-pin.md.
import type { SafetyFacilityKind } from "@project/services";
import { FACILITY_GLYPH, GLYPH_SVG_ATTRS, categoryGlyph, type GlyphNode } from "./incident-map-model";

export function CategoryGlyph({
  category,
  size = 16,
}: {
  category: string;
  size?: number;
}) {
  return <Glyph nodes={categoryGlyph(category)} size={size} />;
}

// A facility type's symbol, from the same table the facility pins use.
export function FacilityGlyph({ kind, size = 16 }: { kind: SafetyFacilityKind; size?: number }) {
  return <Glyph nodes={FACILITY_GLYPH[kind]} size={size} />;
}

function Glyph({ nodes, size }: { nodes: GlyphNode[]; size: number }) {
  return (
    <svg width={size} height={size} {...GLYPH_SVG_ATTRS} aria-hidden="true">
      {nodes.map(([tag, attrs], index) =>
        tag === "circle" ? (
          <circle key={index} {...attrs} />
        ) : (
          <path key={index} {...attrs} />
        )
      )}
    </svg>
  );
}
