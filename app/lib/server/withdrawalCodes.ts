import { randomInt, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { CodeChannel, WithdrawalConfirmWays, WithdrawalRequest } from "../shopOwners";
import { formatPrice } from "../shop";
import { checkAccountPassword, hashPhoneCode, phoneCodeMatches } from "./accounts";
import { getDb } from "./db";
import { mailConfigured, openMailer } from "./mail";
import { sendSms } from "./sms";
import type { OwnerKind } from "./withdrawals";

// Taking money out needs two things: the owner's password, and a 6-digit code sent to their
// phone (or email). The code belongs to one withdrawal: its amount, bank, account number and
// name are kept with it, so a code can't be used to send the money anywhere else.

const MAX_TRIES = 5;
const CODES_PER_HOUR = 5;
const WAIT_SECONDS = 60;

const maskPhone = (phone: string) => `${phone.slice(0, 4)}•••••${phone.slice(-3)}`;
const maskEmail = (email: string) => {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 2)}•••@${domain}`;
};

async function contacts(ownerId: string): Promise<{ phone: string | null; email: string | null }> {
  const result = await getDb().query<{ phone: string | null; email: string | null }>(
    `SELECT CASE WHEN phone_verified_at IS NOT NULL THEN phone_e164 END AS phone, email
       FROM customer_profiles WHERE user_id = $1`,
    [ownerId],
  );
  const row = result.rows[0];
  return { phone: row?.phone || null, email: mailConfigured() ? row?.email || null : null };
}

/** Where the owner can get their code (partly hidden), and whether they have a password yet. */
export async function withdrawalConfirmWays(ownerId: string): Promise<WithdrawalConfirmWays> {
  const [{ phone, email }, password] = await Promise.all([
    contacts(ownerId),
    getDb().query("SELECT 1 FROM auth_identities WHERE user_id = $1 AND provider = 'email_password' AND password_hash IS NOT NULL", [ownerId]),
  ]);
  return { phone: phone && maskPhone(phone), email: email && maskEmail(email), hasPassword: Boolean(password.rowCount) };
}

const codeHash = (id: string, code: string) => hashPhoneCode(`withdrawal:${id}:${code}`);

async function deliver(channel: CodeChannel, to: string, code: string, request: WithdrawalRequest): Promise<boolean> {
  const where = `${formatPrice(request.amount)} to ${request.method} ${request.account} (${request.accountName})`;
  if (channel === "sms") {
    const sent = await sendSms(to, `Mesob: ${code} is your code to withdraw ${where}. It expires in 10 minutes. Not you? Don't share it, and change your password.`);
    return sent.mocked;
  }
  const escape = (text: string) => text.replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);
  const english = `Use this code to withdraw ${where}. It expires in 10 minutes.`;
  const amharic = `${formatPrice(request.amount)} ወደ ${request.method} ${request.account} (${request.accountName}) ለማውጣት ይህን ኮድ ይጠቀሙ። በ10 ደቂቃ ውስጥ ጊዜው ያልፋል።`;
  const warning = "If this wasn't you, don't share the code, and change your password. / እርስዎ ካልሆኑ ኮዱን ለማንም አይስጡ፤ የይለፍ ቃልዎን ይቀይሩ።";
  const mailer = await openMailer();
  try {
    await mailer.send({
      to,
      subject: "Mesob: your withdrawal code · የገንዘብ ማውጫ ኮድዎ",
      text: `${code}\n\n${english}\n\n${amharic}\n\n${warning}`,
      html: `<div style="max-width:480px;margin:auto;font:16px/1.6 Arial,sans-serif;color:#213027"><p style="font-size:34px;font-weight:700;letter-spacing:8px;margin:16px 0">${code}</p><p>${escape(english)}</p><p>${escape(amharic)}</p><p style="color:#5d665f;font-size:14px">${escape(warning)}</p></div>`,
    });
  } finally {
    mailer.close();
  }
  return false;
}

/** Checks the password and sends a code for this withdrawal. */
export async function sendWithdrawalCode(
  ownerId: string, kind: OwnerKind, request: WithdrawalRequest, password: string, channel: CodeChannel,
): Promise<{ confirmationId: string; sentTo: string; demoCode?: string } | { error: string }> {
  const reach = await contacts(ownerId);
  const to = channel === "email" ? reach.email : reach.phone;
  if (!to) return { error: channel === "email" ? "Your account has no email address to send a code to." : "Verify your phone number in your profile first." };

  const answer = await checkAccountPassword(ownerId, password);
  if (answer === "none") return { error: "Set a password in your profile first. You need it to withdraw money." };
  if (answer === "locked") return { error: "Too many wrong passwords. Try again in 15 minutes." };
  if (answer === "wrong") return { error: "That password is incorrect." };

  const id = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const client = await getDb().connect();
  try {
    await client.query("BEGIN");
    // One at a time per owner, so the limits hold.
    await client.query("SELECT 1 FROM app_users WHERE id = $1 FOR UPDATE", [ownerId]);
    const recent = await client.query<{ count: number; recent: boolean | null }>(
      `SELECT count(*)::int AS count, bool_or(created_at > now() - make_interval(secs => $2)) AS recent
         FROM withdrawal_codes WHERE owner_id = $1 AND created_at > now() - interval '1 hour'`,
      [ownerId, WAIT_SECONDS],
    );
    if (recent.rows[0].recent || recent.rows[0].count >= CODES_PER_HOUR) {
      await client.query("ROLLBACK");
      return { error: recent.rows[0].recent ? "Wait a minute before asking for another code." : "You asked for too many codes. Try again in an hour." };
    }
    await client.query("DELETE FROM withdrawal_codes WHERE owner_id = $1 AND created_at < now() - interval '1 day'", [ownerId]);
    // Only the newest code works.
    await client.query("UPDATE withdrawal_codes SET expires_at = now() WHERE owner_id = $1 AND used_at IS NULL AND expires_at > now()", [ownerId]);
    await client.query(
      `INSERT INTO withdrawal_codes (id, owner_id, kind, amount, method, account, account_name, code_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + interval '10 minutes')`,
      [id, ownerId, kind, request.amount, request.method, request.account, request.accountName, codeHash(id, code)],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  try {
    const mocked = await deliver(channel, to, code, request);
    return {
      confirmationId: id,
      sentTo: channel === "email" ? maskEmail(to) : maskPhone(to),
      ...(mocked && process.env.NODE_ENV !== "production" ? { demoCode: code } : {}),
    };
  } catch (error) {
    await getDb().query("DELETE FROM withdrawal_codes WHERE id = $1", [id]);
    console.error("[mesbo] Withdrawal code could not be sent:", error instanceof Error ? error.message : error);
    return { error: channel === "email" ? "The code could not be emailed. Try again, or get it by SMS." : "The SMS could not be sent. Try again, or get the code by email." };
  }
}

/** Uses up a code inside the caller's transaction; a wrong try is counted, so commit after an error too. */
export async function takeWithdrawalCode(
  client: PoolClient, ownerId: string, kind: OwnerKind, id: string, code: string,
): Promise<{ request: WithdrawalRequest } | { error: string }> {
  const result = await client.query<WithdrawalRequest & { code_hash: string; attempts: number }>(
    `SELECT amount::float8 AS amount, method, account, account_name AS "accountName", code_hash, attempts
       FROM withdrawal_codes
      WHERE id = $1 AND owner_id = $2 AND kind = $3 AND used_at IS NULL AND expires_at > now() FOR UPDATE`,
    [id, ownerId, kind],
  );
  const row = result.rows[0];
  if (!row || row.attempts >= MAX_TRIES) return { error: "That code has expired or had too many tries. Ask for a new code." };
  if (!phoneCodeMatches(`withdrawal:${id}:${code}`, row.code_hash)) {
    await client.query("UPDATE withdrawal_codes SET attempts = attempts + 1 WHERE id = $1", [id]);
    return { error: "That code is incorrect. Check it and try again." };
  }
  await client.query("UPDATE withdrawal_codes SET used_at = now() WHERE id = $1", [id]);
  return { request: { amount: row.amount, method: row.method, account: row.account, accountName: row.accountName } };
}
