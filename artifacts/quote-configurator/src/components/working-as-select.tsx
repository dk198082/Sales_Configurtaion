import { formatWorkingAsLabel, setWorkingAs, useWorkingAs } from "@/hooks/use-working-as";
import { LogOut, User } from "lucide-react";
import { signOut, useAuthState } from "@/lib/auth-session";

export function WorkingAsSelect({ variant = "sidebar" }: { variant?: "sidebar" | "compact" }) {
  const auth = useAuthState();
  if (auth.status === "signed-in") return <SignedInUser variant={variant} />;
  return <WorkingAsPicker variant={variant} />;
}

const isEmbedded =
    typeof window !== "undefined" && window.self !== window.top;

/** The signed-in Microsoft user, their role and Sign out. */
function SignedInUser({ variant }: { variant: "sidebar" | "compact" }) {
  const auth = useAuthState();
  if (auth.status !== "signed-in") return null;
  const { user } = auth;
  const muted = variant === "sidebar" ? "text-sidebar-foreground/75" : "text-muted-foreground";
  return (
    <div className={variant === "sidebar" ? "flex flex-col gap-1.5 text-xs text-sidebar-foreground" : "flex items-center gap-2 text-[12px]"} data-testid="signed-in-user">
      <span className={`flex items-center gap-1.5 text-[11px] font-medium ${muted}`}>
        <User aria-hidden="true" className="h-3.5 w-3.5 shrink-0" /> Signed in as
      </span>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold" title={user.email} data-testid="text-signed-in-name">{user.access === "read" ? `${user.name} (Read Only)` : formatWorkingAsLabel(user, user.role, user.coordinatorGroup)}</p>
          <p className={`truncate text-[10.5px] ${muted}`}>{user.email}</p>
        </div>
        {!isEmbedded && (
        <button type="button" onClick={() => void signOut()} data-testid="button-sign-out" title="Sign out" aria-label="Sign out"
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${muted} hover:bg-sidebar-accent/60 hover:text-sidebar-foreground`}>
          <LogOut className="h-3.5 w-3.5" />
        </button>
        )}
      </div>
    </div>
  );
}

function WorkingAsPicker({ variant }: { variant: "sidebar" | "compact" }) {
  const { users, user, isLoading, isError } = useWorkingAs();
  const empty = !isLoading && !isError && users.length === 0;
  // Show Sales users (e.g. Bobby Tait (Sales)) first, then Admin.
  const orderedUsers = [...users].sort((a, b) => {
    const aAdmin = a.name.trim().toLowerCase() === "admin" ? 1 : 0;
    const bAdmin = b.name.trim().toLowerCase() === "admin" ? 1 : 0;
    if (aAdmin !== bAdmin) return aAdmin - bAdmin;
    return a.name.localeCompare(b.name);
  });
  return (
    <label className={variant === "sidebar" ? "flex flex-col gap-1.5 text-xs text-sidebar-foreground/75" : "flex items-center gap-2 text-[12px] text-muted-foreground"}>
      <span className={variant === "sidebar" ? "flex items-center gap-1.5 text-[11px] font-medium text-sidebar-foreground/75" : "flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground"}>
        <User aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        <span className="whitespace-nowrap">Working as</span>
      </span>
      <select
        data-testid="select-working-as"
        value={user?.id ?? ""}
        disabled={isLoading || isError || empty}
        onChange={(event) => setWorkingAs(event.target.value ? Number(event.target.value) : null)}
        className={variant === "sidebar"
          ? "h-8 w-full cursor-pointer rounded-md border border-sidebar-border bg-sidebar-accent/70 px-2.5 text-xs font-medium text-sidebar-foreground transition-colors hover:border-sidebar-foreground/35 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          : "h-8 w-full cursor-pointer rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:border-foreground/25 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"}
      >
        <option value="" className="bg-[#00281d] text-white">{isLoading ? "Loading…" : isError ? "Users unavailable" : empty ? "No users yet" : "Select user"}</option>
        {orderedUsers.map((entry) => <option key={entry.id} value={entry.id} className="bg-[#00281d] text-white">{formatWorkingAsLabel(entry)}</option>)}
      </select>
    </label>
  );
}
