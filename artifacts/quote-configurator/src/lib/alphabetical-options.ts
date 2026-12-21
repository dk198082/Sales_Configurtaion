const collator = new Intl.Collator("en", { sensitivity: "base", ignorePunctuation: true });

/** Sort text-only menus without mutating definitions, cached responses, or numeric sequences. */
export function alphabetizeTextOptions<T>(options: readonly T[], label: (option: T) => string): T[] {
  const labels = options.map(label);
  const binary = labels.length === 2 && labels.some((value) => /^yes$/i.test(value)) && labels.some((value) => /^no$/i.test(value));
  if (binary || labels.some((value) => /\d/.test(value))) return [...options];
  return [...options].sort((a, b) => collator.compare(label(a), label(b)));
}
