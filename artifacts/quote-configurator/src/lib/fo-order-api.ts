/** Create a sales order in Dynamics 365 F&O from an accepted proposal (server: routes/fo-orders.ts). */

export type FoCheck = { id: string; ok: boolean; severity: "error" | "warning"; label: string; detail?: string };

export type FoOrderRecord = {
  environment: string;
  dataAreaId: string | null;
  salesOrderNumber: string | null;
  status: "in_progress" | "completed" | "failed";
  done: {
    notes: string[]; charges: string[]; lines: string[]; files?: string[];
    step?: string;
    totals?: { notes: number; charges: number; lines: number; files: number };
  };
  lastError: string | null;
  createdBy: string | null;
  updatedAt: string;
};

export type FoOrderPreview = {
  dataAreaId: string | null;
  currency: string | null;
  header: Record<string, unknown>;
  notes: { name: string; restriction: string }[];
  charges: { code: string; description: string; amount: number }[];
  lines: { position: number; proposalItem: string; itemNumber: string; description: string; quantity: number; salesPrice: number; discountPerUnit: number; configuration: string | null }[];
  files: { fileName: string; sizeBytes: number }[];
};

export type FoOrderStatus = {
  configured: boolean;
  missingSettings: string[];
  environment: string;
  checks: FoCheck[];
  ready: boolean;
  preview: FoOrderPreview;
  order: FoOrderRecord | null;
  otherOrders: { environment: string; salesOrderNumber: string | null; status: string }[];
};

export type FoCreateResult =
  | { ok: true; order: FoOrderRecord }
  | { ok: false; error: string; checks?: FoCheck[]; order?: FoOrderRecord };

const base = () => `${(import.meta.env.BASE_URL ?? "/").replace(/\/$/, "")}/api/proposals`;

export async function getFoOrderStatus(proposalId: number): Promise<FoOrderStatus> {
  const res = await fetch(`${base()}/${proposalId}/fo-order`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof body?.error === "string" ? body.error : "Could not check the order for F&O.");
  return body as FoOrderStatus;
}

/** "Lines 2 of 4" style text for the step an order run is on. */
export function progressText(order: FoOrderRecord | null | undefined): string | null {
  const step = order?.done.step;
  if (!order || !step || step === "done") return null;
  if (step === "header") return "Header";
  const key = step as "notes" | "charges" | "lines" | "files";
  const total = order.done.totals?.[key];
  const done = (order.done[key] ?? []).length;
  const name = step.charAt(0).toUpperCase() + step.slice(1);
  return total ? `${name} ${Math.min(done + 1, total)} of ${total}` : name;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Starts the order in F&O (the server works in the background) and follows it until it is created or stops.
 * onProgress gets each update, so the dialog can say which step F&O is on.
 */
export async function createFoOrder(proposalId: number, onProgress?: (order: FoOrderRecord) => void): Promise<FoCreateResult> {
  const res = await fetch(`${base()}/${proposalId}/fo-order`, { method: "POST" });
  const body = await res.json().catch(() => ({}));
  const failed = (b: Record<string, unknown>): FoCreateResult => ({
    ok: false,
    error: typeof b?.error === "string" ? b.error : "The order could not be created in F&O.",
    ...(Array.isArray(b?.checks) ? { checks: b.checks as FoCheck[] } : {}),
    ...(b?.order ? { order: b.order as FoOrderRecord } : {}),
  });
  if (!(res.ok || (res.status === 409 && body?.running))) return failed(body);
  if (res.ok && body?.order?.status === "completed") return { ok: true, order: body.order };

  // Follow the background run. A dropped connection is retried; the run itself goes on on the server.
  let misses = 0;
  for (;;) {
    await pause(2500);
    try {
      const r = await fetch(`${base()}/${proposalId}/fo-order/progress`);
      const p = (await r.json()) as { running: boolean; order: FoOrderRecord | null };
      if (!r.ok) throw new Error("progress");
      misses = 0;
      if (p.order) onProgress?.(p.order);
      if (p.order?.status === "completed") return { ok: true, order: p.order };
      if (p.order?.status === "failed") return failed({ error: p.order.lastError ?? "The order could not be created in F&O.", order: p.order });
    } catch {
      if (++misses >= 12) {
        return { ok: false, error: "The app stopped answering while the order was being created in F&O. Refresh the page: the order goes on, and Continue picks up anything left." };
      }
    }
  }
}

/** Blocking problems first, then warnings, then what passed. */
export function sortChecks(checks: FoCheck[]): FoCheck[] {
  const rank = (c: FoCheck) => (c.ok ? 2 : c.severity === "error" ? 0 : 1);
  return [...checks].sort((a, b) => rank(a) - rank(b));
}
