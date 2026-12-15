import { describe, expect, it } from "vitest";
import manifest from "../../apps/web/app/manifest";
import { GET } from "../../apps/web/app/app-icon/[size]/route";
import { unsupportedMessage } from "../../apps/web/app/alerts/push-subscription";

// The web app manifest and its icons: docs/specs/alerts/nearby-incident-push.md
// ("Installing on iPhone and iPad").
const icon = (size: string) => GET(new Request(`http://test/app-icon/${size}`), { params: Promise.resolve({ size }) });

// PNG width and height sit at bytes 16-23 of the IHDR chunk.
async function pngSize(response: Response) {
  const bytes = new DataView(await response.arrayBuffer());
  return { width: bytes.getUint32(16), height: bytes.getUint32(20) };
}

describe("web app manifest", () => {
  it("makes SafeWatch installable as a standalone app", () => {
    const m = manifest();
    expect(m).toMatchObject({
      name: "SafeWatch",
      short_name: "SafeWatch",
      start_url: "/",
      display: "standalone",
      background_color: "#ffffff",
      theme_color: "#3658e7",
    });
    expect(m.icons?.map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
  });

  it("serves every icon it lists as a PNG of that size", async () => {
    for (const listed of manifest().icons ?? []) {
      const size = listed.src.split("/").pop()!;
      const response = await icon(size);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/png");
      expect(await pngSize(response)).toEqual({ width: Number(size), height: Number(size) });
    }
  }, 30_000);

  it("has no icon at an unlisted size", async () => {
    const response = await icon("300");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "NOT_FOUND", message: "No icon at that size." } });
  });
});

describe("push unavailable message", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
  const ipadOs = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
  const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:126.0) Gecko/20100101 Firefox/126.0";

  it("points iPhone and iPad at the Home Screen", () => {
    expect(unsupportedMessage({ userAgent: iphone, maxTouchPoints: 5 })).toMatch(/Add to Home Screen/);
    expect(unsupportedMessage({ userAgent: ipadOs, maxTouchPoints: 5 })).toMatch(/Add to Home Screen/);
  });

  it("keeps the plain message on a Mac and other browsers", () => {
    expect(unsupportedMessage({ userAgent: ipadOs, maxTouchPoints: 0 })).toBe("This browser can't receive push notifications.");
    expect(unsupportedMessage({ userAgent: firefox, maxTouchPoints: 0 })).toBe("This browser can't receive push notifications.");
  });
});
