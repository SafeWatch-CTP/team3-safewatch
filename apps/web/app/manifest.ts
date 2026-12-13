// The web app manifest, served at /manifest.webmanifest. It's what lets an
// iPhone or iPad add SafeWatch to the Home Screen as an app, the only place
// iOS offers web push. Spec: docs/specs/alerts/nearby-incident-push.md
import type { MetadataRoute } from "next";
import { MANIFEST_ICON_SIZES } from "./app-icon/art";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SafeWatch",
    short_name: "SafeWatch",
    description: "Stay connected to local safety alerts and emergency support.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#3658e7",
    icons: MANIFEST_ICON_SIZES.map((size) => ({
      src: `/app-icon/${size}`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  };
}
