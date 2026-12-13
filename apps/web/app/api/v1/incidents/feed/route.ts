import { AuthenticationRequiredError, currentUserId } from "@project/auth";
import { IncidentFeedPageSchema, listIncidentFeedPage } from "@project/domain";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await currentUserId();
    const params = new URL(request.url).searchParams;
    const createdAt = params.get("createdAt");
    const id = params.get("id");
    const parsed = IncidentFeedPageSchema.safeParse({
      category: params.get("category") ?? undefined,
      q: params.get("q") ?? undefined,
      before: createdAt !== null || id !== null ? { createdAt, id } : undefined,
    });
    if (!parsed.success) {
      return Response.json({ error: { code: "VALIDATION_ERROR", message: "Invalid feed page." } }, { status: 400 });
    }

    return Response.json(await listIncidentFeedPage(parsed.data), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AuthenticationRequiredError) {
      return Response.json({ error: { code: "UNAUTHORIZED", message: "Authentication is required." } }, { status: 401 });
    }
    console.error("incident-feed-page-error", error);
    return Response.json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong." } }, { status: 500 });
  }
}
