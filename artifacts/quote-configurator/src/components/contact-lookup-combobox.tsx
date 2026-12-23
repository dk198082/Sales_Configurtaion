import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import type { AccountContact } from "@/lib/opportunities-api";

/** "Mapped to FO - True / False", from crm.contact.cf_mappedtoax as stored. */
export function mappedToFoText(mappedToAx: boolean | null | undefined): { label: string; className: string } {
  if (mappedToAx === true) return { label: "Mapped to FO - True", className: "text-emerald-700" };
  return { label: "Mapped to FO - False", className: mappedToAx === false ? "text-amber-700" : "text-muted-foreground" };
}

/** "Full Name (email) (Mapped to FO - True)". */
export function contactOptionLabel(c: AccountContact): string {
  return `${c.fullName}${c.email ? ` (${c.email})` : ""} (${mappedToFoText(c.mappedToAx).label})`;
}

/** Search by full name, first name or email; every word typed must match. */
export function matchesContactQuery(c: AccountContact, query: string): boolean {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = [c.fullName, c.firstName, c.email].map((v) => (v ?? "").toLowerCase()).join(" ");
  return tokens.every((t) => haystack.includes(t));
}

/** The account's contacts, with a search box; picking one fills the proposal's contact. */
export function ContactLookupCombobox({
  id, testId, contacts, selectedId, disabled, onSelect,
}: {
  id?: string;
  testId: string;
  contacts: AccountContact[];
  selectedId: string | null;
  disabled?: boolean;
  onSelect: (contact: AccountContact) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const filtered = useMemo(() => contacts.filter((c) => matchesContactQuery(c, search)), [contacts, search]);
  const selected = contacts.find((c) => c.id === selectedId) ?? null;

  useEffect(() => {
    if (!open) return;
    setTimeout(() => searchInputRef.current?.focus(), 0);
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const selectedAx = selected ? mappedToFoText(selected.mappedToAx) : null;
  return (
    <div ref={containerRef} className="relative mb-1.5">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Select contact linked to account"
        data-testid={testId}
        onClick={() => { if (!disabled) { setOpen((prev) => !prev); setSearch(""); } }}
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-sm border border-input bg-muted/30 px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-70"
      >
        <span className="truncate">
          {selected ? (
            <>
              {selected.fullName}{selected.email ? ` (${selected.email})` : ""}{" "}
              <span className={`font-medium ${selectedAx!.className}`}>({selectedAx!.label})</span>
            </>
          ) : "Select contact from account…"}
        </span>
        <ChevronDown aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div role="listbox" data-testid={`${testId}-popover`} className="absolute left-0 right-0 z-50 mt-1 rounded-md border border-border bg-popover shadow-md">
          <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-2">
            <Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by full name, first name or email…"
              data-testid={`${testId}-search`}
              className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
            />
            {search && (
              <button type="button" aria-label="Clear search" onClick={() => setSearch("")}
                className="inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:text-foreground">
                <X aria-hidden="true" className="h-3 w-3" />
              </button>
            )}
          </div>
          <ul className="max-h-64 divide-y divide-border/60 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-center text-xs text-muted-foreground">No contacts match &ldquo;{search}&rdquo;.</li>
            ) : (
              filtered.map((c) => {
                const ax = mappedToFoText(c.mappedToAx);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={c.id === selectedId}
                      data-testid={`${testId}-option-${c.id}`}
                      onClick={() => { onSelect(c); setOpen(false); setSearch(""); }}
                      className={`block w-full cursor-pointer px-3 py-2 text-left hover:bg-muted/70 focus-visible:bg-muted/70 focus-visible:outline-none ${c.id === selectedId ? "bg-muted/50" : ""}`}
                    >
                      <div className="flex flex-wrap items-baseline gap-1.5 text-xs">
                        <span className="font-semibold text-foreground">{c.fullName}</span>
                        {c.email && <span className="text-muted-foreground">({c.email})</span>}
                        <span className={`text-[11px] font-medium ${ax.className}`}>({ax.label})</span>
                      </div>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
