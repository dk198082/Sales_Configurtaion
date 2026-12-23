import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import type { AccountAddress } from "@/lib/opportunities-api";

function formatAddressSecondLine(addr: AccountAddress): string {
  return [
    addr.street1,
    addr.street2,
    addr.street3,
    addr.city,
    addr.state,
    addr.postalCode,
    addr.country,
  ]
    .map((p) => (p ?? "").trim())
    .filter(Boolean)
    .join(", ");
}

function mappedToAxText(mappedToAx: boolean | null): { label: string; className: string } {
  if (mappedToAx === true) {
    return { label: "Mapped to AX - Yes", className: "text-emerald-700" };
  }
  if (mappedToAx === false) {
    return { label: "Mapped to AX - No", className: "text-amber-700" };
  }
  return { label: "Mapped to AX - No", className: "text-muted-foreground" };
}

function matchesAddressQuery(addr: AccountAddress, query: string): boolean {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = [
    addr.addressName,
    addr.street1,
    addr.street2,
    addr.street3,
    addr.city,
    addr.state,
    addr.postalCode,
    addr.country,
    addr.mappedToAx === true ? "mapped to ax yes" : "mapped to ax no",
  ]
    .map((v) => (v ?? "").toLowerCase())
    .join(" ");
  return tokens.every((token) => haystack.includes(token));
}

export function AddressLookupCombobox({
  id,
  testId,
  addresses,
  placeholder,
  disabled,
  onSelect,
}: {
  id: string;
  testId: string;
  addresses: AccountAddress[];
  placeholder: string;
  disabled?: boolean;
  onSelect: (addr: AccountAddress) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(
    () => addresses.filter((addr) => matchesAddressQuery(addr, search)),
    [addresses, search],
  );

  useEffect(() => {
    if (!open) return;
    setTimeout(() => searchInputRef.current?.focus(), 0);
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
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

  return (
    <div ref={containerRef} className="relative">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid={testId}
        onClick={() => {
          if (!disabled) {
            setOpen((prev) => !prev);
            setSearch("");
          }
        }}
        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-sm border border-input bg-muted/30 px-2.5 py-1.5 text-left text-xs text-foreground hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-70"
      >
        <span className="truncate">{placeholder}</span>
        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          data-testid={`${testId}-popover`}
          className="absolute left-0 right-0 z-50 mt-1 rounded-md border border-border bg-popover shadow-md"
        >
          <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-2">
            <Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, street, city, state, postal code, or country…"
              data-testid={`${testId}-search`}
              className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="inline-flex h-4 w-4 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
              >
                <X aria-hidden="true" className="h-3 w-3" />
              </button>
            )}
          </div>

          <ul className="max-h-64 divide-y divide-border/60 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-center text-xs text-muted-foreground">
                No addresses match &ldquo;{search}&rdquo;.
              </li>
            ) : (
              filtered.map((addr) => {
                const displayName = addr.addressName?.trim() || addr.street1?.trim() || "Address";
                const ax = mappedToAxText(addr.mappedToAx);
                const secondLine = formatAddressSecondLine(addr);
                return (
                  <li key={addr.id}>
                    <button
                      type="button"
                      role="option"
                      onClick={() => {
                        onSelect(addr);
                        setOpen(false);
                        setSearch("");
                      }}
                      className="block w-full cursor-pointer px-3 py-2 text-left hover:bg-muted/70 focus-visible:bg-muted/70 focus-visible:outline-none"
                    >
                      <div className="flex flex-wrap items-baseline gap-1.5 text-xs">
                        <span className="font-semibold text-foreground">{displayName}</span>
                        <span className={`text-[11px] font-medium ${ax.className}`}>
                          ({ax.label})
                        </span>
                      </div>
                      {secondLine && (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{secondLine}</p>
                      )}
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
