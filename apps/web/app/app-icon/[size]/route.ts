// GET /app-icon/192 and /app-icon/512: the PNG icons the web app manifest lists.
// Public, like the manifest itself: the Home Screen fetches them signed out.
import { appIcon, MANIFEST_ICON_SIZES } from "../art";

export async function GET(_request: Request, { params }: { params: Promise<{ size: string }> }) {
  const size = Number((await params).size);
  if (!(MANIFEST_ICON_SIZES as readonly number[]).includes(size)) {
    return Response.json({ error: { code: "NOT_FOUND", message: "No icon at that size." } }, { status: 404 });
  }
  return appIcon(size);
}
