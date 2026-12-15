import { signOut } from "@project/auth/auth";

/**
 * Sign-out, in two places: a bordered pill under the contacts list on a
 * phone, and a row at the foot of the nav rail from md up
 * (docs/specs/auth/github-oauth.md).
 *
 * Two grounds, so two looks. The focus ring follows the surface it lands on:
 * outline-white on the navy rail, outline-accent on a light card
 * (docs/specs/design-system.md). The glyph is inline SVG because
 * /public/icons has no door, and it belongs to the rail's row rather than to
 * the pill, which sits under a list that already explains itself.
 */
const STYLES = {
  card: "min-h-11 rounded-full border border-border bg-surface px-4 text-sm font-medium text-muted transition-colors hover:text-fg focus-visible:outline-accent",
  nav: "flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-[15px] font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-white",
} as const;

function LogoutGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[22px] shrink-0" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" />
      <path d="m16 15 3-3-3-3M19 12H9" />
    </svg>
  );
}

export function LogoutButton({
  className = "",
  variant = "card",
}: {
  className?: string;
  variant?: keyof typeof STYLES;
}) {
  return (
    <form
      action={async () => {
        "use server";
        await signOut({ redirectTo: "/" });
      }}
    >
      <button
        type="submit"
        className={`${STYLES[variant]} focus-visible:outline-2 focus-visible:outline-offset-2 ${className}`}
      >
        {variant === "nav" && <LogoutGlyph />}
        Log out
      </button>
    </form>
  );
}
