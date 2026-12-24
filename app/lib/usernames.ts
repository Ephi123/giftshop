// Shop and service usernames, like on Instagram and Telegram: @abebe.crafts opens mesob…/@abebe.crafts.
// One list for shops and services together, so no two pages share a name.

export const usernameLimits = { min: 3, max: 30, changeDays: 14 } as const;

// Names customers could mistake for Mesob itself or one of its pages.
const reserved = new Set([
  "admin", "administrator", "api", "account", "accounts", "checkout", "delivery", "dealer", "dealers", "gift", "gifts",
  "help", "support", "shop", "shops", "service", "services", "seller", "sellers", "official", "staff", "team", "owner",
  "root", "system", "telegram", "chapa", "payo", "telebirr", "cbe", "ethiotelecom", "null", "undefined", "about", "for-you",
]);

/** What someone typed, as a username: no @, small letters, no spaces around. */
export const normalizeUsername = (value: unknown) =>
  typeof value === "string" ? value.trim().replace(/^@+/, "").toLowerCase() : "";

/** Why it can't be a username, or null when it can. */
export function usernameProblem(username: string): string | null {
  if (username.length < usernameLimits.min) return "A username needs at least 3 characters.";
  if (username.length > usernameLimits.max) return "Keep the username under 30 characters.";
  if (!/^[a-z0-9._]+$/.test(username)) return "Use only English letters, numbers, dots (.) and underscores (_).";
  if (/^[._]|[._]$/.test(username)) return "Start and end the username with a letter or number.";
  if (/\.\./.test(username)) return "Don't put two dots together.";
  if (/^[0-9._]+$/.test(username)) return "Put at least one letter in the username.";
  if (reserved.has(username) || username.includes("mesob") || username.includes("mesbo")) return "That username is kept for Mesob. Choose another one.";
  return null;
}

/** Also what the address /@… may contain. */
export const looksLikeUsername = (value: string) => value.length >= usernameLimits.min && value.length <= usernameLimits.max && /^[a-z0-9._]+$/.test(value);

/** The short address of a page: /@abebe.crafts. */
export const usernameLink = (username: string) => `/@${username}`;
