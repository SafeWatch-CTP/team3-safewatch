export function POST(_request: Request) {
  return Response.json(
    { error: { code: "GONE", message: "Registration is closed. Sign in with GitHub." } },
    { status: 410 },
  );
}
