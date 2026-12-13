// The 180 px Apple touch icon iOS shows on the Home Screen. Next.js links it
// from every page's <head>. Spec: docs/specs/alerts/nearby-incident-push.md
import { appIcon } from "./app-icon/art";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return appIcon(180);
}
