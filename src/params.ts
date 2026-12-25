export type Params = Record<string, string>;

export function parseParams(query: string, defaults: Params = {}): Params {
  const params: Params = {};
  for (const [rawName, rawValue] of new URLSearchParams(query)) {
    const base64 = rawName.match(/^(.+?)(?:64(\[\d+\])?|(\[\d+\])64)$/);
    const name = base64 ? base64[1] + (base64[2] ?? base64[3] ?? "") : rawName;
    const value = base64 ? Buffer.from(rawValue, "base64url").toString("utf8") : rawValue;
    params[name] = name === "auto" && params.auto ? `${params.auto},${value}` : value;
  }
  if (defaults.dpr && (params.dpr === "0" || params.dpr === "1")) delete params.dpr;
  return { ...defaults, ...params };
}

export function layerIndexes(params: Params, names: string[]): number[] {
  return Object.keys(params)
    .map((key) => key.match(/^([a-z-]+)(?:\[(\d+)\])?$/))
    .filter((match) => match !== null && names.includes(match[1]!))
    .map((match) => Number(match![2] ?? 0))
    .filter((index, position, all) => all.indexOf(index) === position)
    .sort((a, b) => a - b);
}

export function layerParams(params: Params, family: string, index: number, { inherit = false } = {}): Params {
  const pick = (wanted: number) =>
    Object.fromEntries(
      Object.entries(params).flatMap(([key, value]) => {
        const match = key.match(/^([a-z-]+)(?:\[(\d+)\])?$/);
        if (!match || Number(match[2] ?? 0) !== wanted) return [];
        const name = match[1]!;
        return name === family || name.startsWith(`${family}-`) ? [[name, value]] : [];
      }),
    );
  return inherit ? { ...pick(0), ...pick(index) } : pick(index);
}

export function isFraction(value: string): boolean {
  return /^-?\d*\.\d+$/.test(value) && Math.abs(Number(value)) <= 1;
}

export function parseNumber(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function parseLength(
  value: string | undefined,
  { base, dpr }: { base: number; dpr: number },
): number | undefined {
  const number = parseNumber(value);
  if (number === undefined) return undefined;
  return isFraction(value!) ? number * base : number * dpr;
}
