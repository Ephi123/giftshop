// What a customer may tell Mesob about themselves (both optional), and the age groups Admin → Sales uses.

export const sexes = ["female", "male"] as const;
export type Sex = (typeof sexes)[number];
export const sexNames: Record<Sex, string> = { female: "Woman", male: "Man" };

export type CustomerAbout = { sex: Sex | null; birthYear: number | null };

export const ageGroups = ["Under 18", "18–24", "25–34", "35–44", "45–54", "55+"] as const;
export type AgeGroup = (typeof ageGroups)[number];

export function ageGroupOf(age: number): AgeGroup {
  if (age < 18) return "Under 18";
  if (age < 25) return "18–24";
  if (age < 35) return "25–34";
  if (age < 45) return "35–44";
  if (age < 55) return "45–54";
  return "55+";
}

/** The earliest and latest birth year a customer can choose, counted from this year. */
export const birthYearRange = (thisYear: number) => ({ from: thisYear - 100, to: thisYear - 10 });

export function checkCustomerAbout(value: unknown, thisYear: number): CustomerAbout | { error: string } {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const sex = raw.sex === null || raw.sex === "" || raw.sex === undefined ? null : raw.sex;
  if (sex !== null && !sexes.includes(sex as Sex)) return { error: "Choose woman, man, or leave it empty." };
  const year = raw.birthYear === null || raw.birthYear === "" || raw.birthYear === undefined ? null : Number(raw.birthYear);
  const { from, to } = birthYearRange(thisYear);
  if (year !== null && (!Number.isInteger(year) || year < from || year > to)) return { error: `Choose a birth year from ${from} to ${to}, or leave it empty.` };
  return { sex: sex as Sex | null, birthYear: year };
}
