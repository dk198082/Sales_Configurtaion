type Configuration = { code: string; name: string | null };

function standardHeight(configuration: Configuration): boolean {
  // Some SL catalog codes use the letter O in CLO, others use zero in CL0.
  // Match height/columns specifically: extended frames also have "Standard Screws".
  return /\b(?:standard|std\.?)\s+(?:(?:frame|fixed)\s+)?(?:height|columns?)\b/i.test(configuration.name ?? "")
    || /(?:^|-)(?:CL[0O]|STD)(?:-|$)/i.test(configuration.code);
}

/** Standard-height SL choices first; preserve catalog order within each group. */
export function orderPartConfigurations<T extends Configuration>(classification1: string | null, configurations: readonly T[]): T[] {
  if (classification1 !== "SL-Series") return [...configurations];
  return [...configurations].sort((a, b) => Number(standardHeight(b)) - Number(standardHeight(a)));
}
