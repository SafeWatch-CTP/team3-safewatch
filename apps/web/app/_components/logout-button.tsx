import { signOut } from "@project/auth/auth";

export function LogoutButton({ className = "" }: { className?: string }) {
  return (
    <form
      action={async () => {
        "use server";
        await signOut({ redirectTo: "/" });
      }}
    >
      <button
        type="submit"
        className={`min-h-11 rounded-full border border-border bg-surface px-4 text-sm font-medium text-muted transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${className}`}
      >
        Log out
      </button>
    </form>
  );
}
