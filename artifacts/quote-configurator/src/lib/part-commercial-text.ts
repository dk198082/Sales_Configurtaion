import { useEffect, useState } from "react";

const baseUrl = () => (import.meta.env?.BASE_URL ?? "/");

const commercialTextCache = new Map<string, string | null>();
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) fn();
}

export async function fetchPartCommercialTexts(itemNumbers: string[]): Promise<Record<string, string | null>> {
  const unique = [...new Set(itemNumbers.filter(Boolean))];
  if (unique.length === 0) return {};
  const res = await fetch(`${baseUrl()}api/parts/commercial-text`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ itemNumbers: unique }),
  });
  if (!res.ok) throw new Error("Could not load commercial text.");
  const data = (await res.json()) as { commercialTextByItem: Record<string, string | null> };
  const result: Record<string, string | null> = {};
  for (const num of unique) {
    const text = data.commercialTextByItem[num] ?? null;
    commercialTextCache.set(num, text);
    result[num] = text;
  }
  notifyListeners();
  return result;
}

export function usePartCommercialTexts(itemNumbers: string[]): Record<string, string | null> {
  const key = [...new Set(itemNumbers.filter(Boolean))].sort().join("\0");
  const [, setVersion] = useState(0);

  useEffect(() => {
    const onChange = () => setVersion((v) => v + 1);
    listeners.add(onChange);
    return () => { listeners.delete(onChange); };
  }, []);

  useEffect(() => {
    if (!key) return;
    const nums = key.split("\0");
    const missing = nums.filter((num) => !commercialTextCache.has(num));
    if (missing.length === 0) return;
    fetchPartCommercialTexts(missing).catch(() => {
      // Leave uncached so a retry/reopen can fetch later.
    });
  }, [key]);

  const result: Record<string, string | null> = {};
  if (!key) return result;
  for (const num of key.split("\0")) {
    if (commercialTextCache.has(num)) result[num] = commercialTextCache.get(num) ?? null;
  }
  return result;
}
