// The SafeWatch app icon, drawn by code: a white shield on the accent blue.
// Used by the manifest's icons (app-icon/[size]) and the Apple touch icon.
// Spec: docs/specs/alerts/nearby-incident-push.md ("Installing on iPhone and iPad").
import { ImageResponse } from "next/og";
import { createElement } from "react";

/** The sizes the manifest lists; anything else is a 404. */
export const MANIFEST_ICON_SIZES = [192, 512] as const;

const ACCENT = "#3658e7";

export function appIcon(size: number): ImageResponse {
  // Full bleed: iOS and Android round the corners themselves.
  const shield = Math.round(size * 0.58);
  // createElement, not JSX: this file is also loaded by the unit tests.
  const path = createElement("path", {
    d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z",
  });
  const svg = createElement("svg", { width: shield, height: shield, viewBox: "0 0 24 24", fill: "#ffffff" }, path);
  const tile = createElement(
    "div",
    {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: ACCENT,
      },
    },
    svg
  );
  return new ImageResponse(tile, { width: size, height: size });
}
