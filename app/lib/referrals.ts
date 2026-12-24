// Refer a friend: shared types and checks (see server/referrals.ts).

export const INVITE_KEY = "mesob-invite";
export const INVITE_DAYS = 60;

export type ReferralSettings = { active: boolean; friendPercent: number; rewardPercent: number; rewardDays: number };
export const defaultReferralSettings: ReferralSettings = { active: true, friendPercent: 10, rewardPercent: 10, rewardDays: 90 };

export type MyInvite = {
  active: boolean;
  code: string | null;
  friendPercent: number;
  rewardPercent: number;
  rewardDays: number;
  /** Friends whose first order with the code is paid. */
  friends: number;
  rewards: { code: string; percent: number; endsOn: string | null; used: boolean; expired: boolean }[];
};

export function checkReferralSettings(input: unknown): ReferralSettings | { error: string } {
  if (typeof input !== "object" || input === null) return { error: "The settings aren't valid." };
  const raw = input as Record<string, unknown>;
  const whole = (value: unknown) => (typeof value === "number" && Number.isInteger(value) ? value : NaN);
  const friendPercent = whole(raw.friendPercent);
  const rewardPercent = whole(raw.rewardPercent);
  const rewardDays = whole(raw.rewardDays);
  if (!(friendPercent >= 1 && friendPercent <= 50)) return { error: "The friend's discount must be 1–50%." };
  if (!(rewardPercent >= 1 && rewardPercent <= 50)) return { error: "The reward must be 1–50%." };
  if (!(rewardDays >= 7 && rewardDays <= 365)) return { error: "A reward must last 7–365 days." };
  return { active: raw.active !== false, friendPercent, rewardPercent, rewardDays };
}

/** A friendly code from a first name: HANNA27; letters only from the Latin alphabet. */
export function inviteCodeStem(name: string): string {
  const letters = name.normalize("NFKD").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8);
  return letters.length >= 3 ? letters : "FRIEND";
}
