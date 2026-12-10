/**
 * The owner's custom jersey size chart (2026-12-11), polo and T-shirt alike.
 * Inches: chest all the way round the jersey, and body length. Shown on
 * /custom-jersey; the labels are the ones the team list offers there.
 */
export interface ChartSize {
  label: string;
  /** Another name customers know the size by. */
  alias?: string;
  chest: number;
  length: number;
}

export const BOYS_CHART: readonly ChartSize[] = [
  { label: "1-2", chest: 25, length: 17.5 },
  { label: "3-4", chest: 26, length: 18.5 },
  { label: "5-6", chest: 27, length: 19.5 },
  { label: "7-8", chest: 29, length: 20.5 },
  { label: "9-10", chest: 32, length: 21.5 },
  { label: "11-12", chest: 34, length: 22.5 },
  { label: "XS", chest: 34, length: 25 },
];

export const MEN_CHART: readonly ChartSize[] = [
  { label: "XS", chest: 34, length: 25 },
  { label: "S", chest: 36, length: 26 },
  { label: "M", chest: 38, length: 27 },
  { label: "L", chest: 40, length: 28 },
  { label: "XL", chest: 42, length: 29 },
  { label: "2XL", alias: "XXL", chest: 44, length: 30 },
  { label: "3XL", chest: 46, length: 31 },
];

/** Boys' sizes a customer picks from. The shop's own screens keep BOYS_SIZES (chest inches). */
export const BOYS_CHART_SIZES: readonly string[] = BOYS_CHART.map((s) => s.label);

/** The boys' sizes that are ages: "1-2" to "11-12". */
const AGE_SIZES = BOYS_CHART_SIZES.filter((s) => /^\d+-\d+$/.test(s));
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/**
 * An age size as it arrives from a file, or null: "5-6", "AGE 5-6", "5 to 6 Y".
 * Excel turns a typed 5-6 into a date, so "6-May", "05-Jun" and a date serial
 * number are read back as the size too.
 */
export function parseAgeSize(raw: string): string | null {
  const v = raw.toUpperCase().replace(/\s+/g, "");
  const pair = (a: number, b: number) => {
    const size = `${Math.min(a, b)}-${Math.max(a, b)}`;
    return AGE_SIZES.includes(size) ? size : null;
  };
  const ages = v.match(/^(?:AGE)?(\d{1,2})(?:-|–|—|\/|TO)(\d{1,2})(?:Y|YR|YRS|YEAR|YEARS)?$/);
  if (ages) return pair(Number(ages[1]), Number(ages[2]));
  const day = v.match(/^(\d{1,2})-([A-Z]{3})$/) ?? v.match(/^([A-Z]{3})-(\d{1,2})$/);
  if (day) {
    const month = MONTHS.findIndex((m) => m === day[1] || m === day[2]) + 1;
    return month ? pair(parseInt(day[1], 10) || parseInt(day[2], 10), month) : null;
  }
  const serial = /^\d{5}$/.test(v) ? Number(v) : 0;
  if (serial > 40000 && serial < 60000) {
    const d = new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000);
    return pair(d.getUTCDate(), d.getUTCMonth() + 1);
  }
  return null;
}
