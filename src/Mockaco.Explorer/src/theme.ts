// Path-family colors. The seven attack families take the validated dark categorical slots in fixed
// order (worst adjacent CVD difference 10.1, all above 3:1 on #15120e). The two high-volume,
// low-signal families are warm grays so the colored marks are the ones worth reading. Color follows
// the family, never its rank.

export const FAMILIES = [
  'APIs & applications',
  'Secrets & config',
  'Device interfaces',
  'WordPress',
  'Authentication',
  'PHP endpoints',
  'Control panels',
  'Site discovery',
  'Other paths',
] as const;

export type Family = (typeof FAMILIES)[number];

export const FAMILY_COLORS: readonly string[] = [
  '#338ced', // blue
  '#e76624', // orange
  '#00a888', // aqua
  '#d28e05', // yellow
  '#e24d8b', // magenta
  '#0aac23', // green
  '#9887ef', // violet
  '#8b8071', // neutral: Site discovery
  '#5d5447', // neutral: Other paths (+ Empty target)
];

export const FAMILY_SHORT = ['APIs', 'Secrets', 'Devices', 'WordPress', 'Auth', 'PHP', 'Panels', 'Discovery', 'Other'];

/** Neutral families at the baseline, colored ones on top. */
export const STACK_ORDER = [7, 8, 0, 1, 2, 3, 4, 5, 6];

/** The server also emits "Empty target"; it is folded into "Other paths" for display. */
export function familyIndex(name: string): number {
  const index = FAMILIES.indexOf(name as Family);
  return index >= 0 ? index : FAMILIES.length - 1;
}

export const SURFACE = '#15120e';
export const DIMMED = '#2b251d';
export const ACCENT = '#f2b53c';
export const INK = '#f5eee2';

/** Single-hue sequential ramp (honey), surface to bright, for magnitudes. */
export function heat(t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const from = [38, 32, 24];
  const to = [255, 208, 112];
  const eased = Math.pow(clamped, 0.75);
  const c = from.map((f, i) => Math.round(f + (to[i] - f) * eased));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
