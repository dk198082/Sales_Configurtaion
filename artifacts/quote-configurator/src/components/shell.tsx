import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Database, FileCheck2, FileSpreadsheet, Files, Home, Menu, Package, PanelLeftClose, PanelLeftOpen, User, Users, Wrench, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { WorkingAsSelect } from "@/components/working-as-select";
import toIconWhite from "@/assets/tinius-olsen-icon-white.svg";

const SIDEBAR_COLLAPSED_KEY = "to-nav-sidebar-collapsed";

export function Shell({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    setMobileOpen(false);
  }, [loc]);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors in restricted environments.
      }
      return next;
    });
  }

  const inConfigurator = loc === "/quote" || loc.startsWith("/quote/");
  const onQuote = inConfigurator || loc.startsWith("/opportunities");
  const onProposals = loc.startsWith("/proposals");
  const onSalesGroups = loc.startsWith("/sales-groups");
  const onDatabase = loc.startsWith("/database") || loc.startsWith("/parts");
  const onEto = loc.startsWith("/eto-requests");
  const onTemplates = loc.startsWith("/templates");
  const onPackages = loc.startsWith("/software-packages");
  const onHome = !onQuote && !onProposals && !onEto && !onSalesGroups && !onDatabase && !onTemplates && !onPackages;

  if (inConfigurator) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-background">
        <main className="flex-1 min-w-0 flex flex-col">{children}</main>
      </div>
    );
  }
  const navItems = [
    { href: "/", label: "Home", testId: "tab-home", icon: Home, active: onHome },
    { href: "/proposals", label: "Proposals", testId: "tab-proposals", icon: FileCheck2, active: onProposals },
    { href: "/opportunities", label: "Opportunities", testId: "tab-02", icon: FileSpreadsheet, active: onQuote },
    { href: "/eto-requests", label: "ETO Requests", testId: "tab-eto-requests", icon: Wrench, active: onEto },
    { href: "/sales-groups", label: "Sales Group", testId: "tab-sales-groups", icon: Users, active: onSalesGroups },
    { href: "/database", label: "Product Database", testId: "tab-01", icon: Database, active: onDatabase },
    { href: "/templates", label: "Template Proposals", testId: "tab-03", icon: Files, active: onTemplates },
    { href: "/software-packages", label: "Software Packages", testId: "tab-04", icon: Package, active: onPackages },
  ];

  const renderNavLinks = (isCollapsed: boolean) => (
    <nav aria-label="Primary navigation" className="flex-1 px-2.5 py-3 space-y-1 overflow-y-auto">
      {navItems.map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            data-testid={item.testId}
            title={isCollapsed ? item.label : undefined}
            aria-current={item.active ? "page" : undefined}
            className={cn(
              "group flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13.5px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
              isCollapsed && "justify-center px-0",
              item.active
                ? "bg-sidebar-accent text-sidebar-accent-foreground font-semibold shadow-xs border border-sidebar-border"
                : "text-sidebar-foreground/80 font-medium border border-transparent hover:bg-sidebar-accent/55 hover:text-sidebar-foreground",
            )}
          >
            <Icon
              aria-hidden="true"
              className={cn(
                "h-4 w-4 shrink-0 transition-colors",
                item.active ? "text-sidebar-primary" : "text-sidebar-foreground/65 group-hover:text-sidebar-foreground",
              )}
            />
            {!isCollapsed && <span className="truncate">{item.label}</span>}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-[100dvh] flex flex-col md:flex-row bg-background">
      {/* Mobile top bar */}
      <header className="md:hidden print:hidden sticky top-0 z-30 flex h-12 items-center justify-between border-b border-sidebar-border bg-sidebar text-sidebar-foreground px-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            aria-label="Open navigation"
            onClick={() => setMobileOpen(true)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
          >
            <Menu className="h-4 w-4" />
          </button>
          <Link href="/" className="flex items-center gap-2">
            <img src={toIconWhite} alt="Tinius Olsen" className="h-6 w-auto shrink-0" />
            <span className="text-[13px] font-semibold tracking-tight text-sidebar-foreground">Sales Configurator</span>
          </Link>
        </div>
      </header>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="md:hidden print:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-foreground/35 backdrop-blur-[1px]" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-[248px] max-w-[80vw] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground shadow-xl">
            <div className="flex h-12 items-center justify-between border-b border-sidebar-border px-3">
              <Link href="/" className="flex items-center gap-2.5">
                <img src={toIconWhite} alt="Tinius Olsen" className="h-6 w-auto shrink-0" />
                <span className="leading-none">
                  <span className="block text-[13px] font-semibold tracking-tight text-sidebar-foreground">Sales Configurator</span>
                  <span className="block font-mono text-[9.5px] uppercase tracking-[0.16em] text-sidebar-foreground/65 mt-0.5">Tinius Olsen · 2027</span>
                </span>
              </Link>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {renderNavLinks(false)}
            <div className="mt-auto border-t border-sidebar-border p-3 space-y-2.5">
              <WorkingAsSelect />
              <p className="font-mono text-[9.5px] uppercase tracking-[0.15em] text-sidebar-foreground/55">
                Internal · Sales Engineering
              </p>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop left navigation pane */}
      <aside
        data-testid="app-sidebar"
        className={cn(
          "hidden md:flex print:hidden sticky top-0 h-[100dvh] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200",
          collapsed ? "w-[60px]" : "w-[244px]",
        )}
      >
        <div className={cn("flex h-13 items-center border-b border-sidebar-border px-3", collapsed ? "justify-center" : "justify-between gap-2")}>
          {!collapsed && (
            <Link href="/" data-testid="link-home" className="flex items-center gap-2.5 min-w-0">
              <img src={toIconWhite} alt="Tinius Olsen" className="h-6 w-auto shrink-0" />
              <span className="leading-none truncate">
                <span className="block text-[13px] font-semibold tracking-tight text-sidebar-foreground truncate">Sales Configurator</span>
                <span className="block font-mono text-[9px] uppercase tracking-[0.16em] text-sidebar-foreground/65 mt-0.5 truncate">Tinius Olsen · 2027</span>
              </span>
            </Link>
          )}
          <button
            type="button"
            data-testid="button-toggle-sidebar"
            onClick={toggleCollapsed}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        {renderNavLinks(collapsed)}

        <div className="mt-auto border-t border-sidebar-border p-3">
          {collapsed ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Working as"
              aria-label="Expand sidebar to select user"
              className="mx-auto flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground transition-colors"
            >
              <User className="h-4 w-4" />
            </button>
          ) : (
            <div className="space-y-2.5">
              <WorkingAsSelect />
              <p className="font-mono text-[9.5px] uppercase tracking-[0.15em] text-sidebar-foreground/55">
                Internal · Sales Engineering
              </p>
            </div>
          )}
        </div>
      </aside>

      <main className="flex-1 min-w-0 flex flex-col">{children}</main>
    </div>
  );
}
