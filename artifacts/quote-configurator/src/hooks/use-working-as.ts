import { useSyncExternalStore } from "react";
import { useListUsers, type AppUser } from "@workspace/api-client-react";
import { useAuthState } from "@/lib/auth-session";

// With Microsoft sign-in, the signed-in user is who you are, and the Admin Console role
// (Read / Write = Admin, Read Only = Sales) decides Admin. The "Working as" picker below is
// only used when sign-in is turned off (local development).
const KEY = "to-quote:working-as:v1";
const listeners = new Set<() => void>();

function read(): number | null {
  try {
    const value = Number(window.localStorage.getItem(KEY));
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  } catch { return null; }
}

export function setWorkingAs(id: number | null) {
  try {
    if (id === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, String(id));
  } catch { /* The selection still applies for this page view. */ }
  current = id;
  listeners.forEach((listener) => listener());
}

let current: number | null = typeof window === "undefined" ? null : read();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export type AppUserRole = "sales" | "admin";

export function getUserRole(user: Pick<AppUser, "name"> | null | undefined): AppUserRole {
  return user?.name.trim().toLowerCase() === "admin" ? "admin" : "sales";
}

export function formatWorkingAsLabel(user: Pick<AppUser, "name">, signedInRole?: AppUserRole): string {
  const role = signedInRole ?? getUserRole(user);
  if (signedInRole) return `${user.name} (${role === "admin" ? "Admin" : "Sales"})`;
  return role === "admin" ? "Admin" : `${user.name} (Sales)`;
}

const DEFAULT_TEST_USER_NAME = "Bobby Tait";

export function useWorkingAs(): {
  users: AppUser[];
  user: AppUser | null;
  role: AppUserRole;
  isAdmin: boolean;
  isLoading: boolean;
  isError: boolean;
} {
  const id = useSyncExternalStore(subscribe, () => current, () => current);
  const auth = useAuthState();
  const users = useListUsers({ query: { staleTime: 60_000, enabled: auth.status === "signed-in" || auth.status === "off" } });
  const list = users.data ?? [];
  if (auth.status === "signed-in") {
    const me = auth.user;
    const user: AppUser = list.find((entry) => entry.id === me.id) ?? { id: me.id, name: me.name, email: me.email } as AppUser;
    return { users: list, user, role: me.role, isAdmin: me.role === "admin", isLoading: false, isError: false };
  }
  const selected = id != null ? list.find((entry) => entry.id === id) ?? null : null;
  const fallback = list.find((entry) => entry.name.toLowerCase() === DEFAULT_TEST_USER_NAME.toLowerCase()) ?? null;
  const user = selected ?? fallback;
  const role = getUserRole(user);
  return { users: list, user, role, isAdmin: role === "admin", isLoading: users.isLoading, isError: users.isError };
}
