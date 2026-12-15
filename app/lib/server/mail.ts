import { randomUUID } from "node:crypto";
import { connect, type TLSSocket } from "node:tls";

// Sends email through any mailbox that offers SMTP over TLS on port 465 (Gmail with an
// app password, Brevo, Zoho…): SMTP_USER, SMTP_PASSWORD and, if not Gmail, SMTP_HOST.

const TIMEOUT_MS = 20_000;
const address = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

export type Mail = { to: string; subject: string; text: string; html: string; headers?: Record<string, string> };

/** This one email can't be delivered; the next ones still can. */
export class MailNotDelivered extends Error {}

const settings = () => ({
  host: process.env.SMTP_HOST?.trim() || "smtp.gmail.com",
  port: Number(process.env.SMTP_PORT) || 465,
  user: process.env.SMTP_USER?.trim() || "",
  // Google shows app passwords as "abcd efgh ijkl mnop"; the spaces aren't part of it.
  password: (process.env.SMTP_HOST?.trim() || "smtp.gmail.com") === "smtp.gmail.com"
    ? (process.env.SMTP_PASSWORD || "").replace(/\s+/g, "")
    : process.env.SMTP_PASSWORD?.trim() || "",
  from: process.env.MAIL_FROM?.trim() || process.env.SMTP_USER?.trim() || "",
});

export function mailConfigured(): boolean {
  const { user, password, from } = settings();
  return Boolean(user && password && address.test(from));
}

const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
const base64Lines = (text: string) => base64(text).replace(/.{76}/g, "$&\r\n");

/** A header in any language: pieces of at most 45 bytes, never cutting a letter in half. */
function encodeHeader(text: string): string {
  const pieces: string[] = [];
  let piece = "";
  for (const letter of text.replace(/[\r\n]+/g, " ")) {
    if (Buffer.byteLength(piece + letter) > 45) {
      pieces.push(piece);
      piece = "";
    }
    piece += letter;
  }
  return [...pieces, piece].map((part) => `=?UTF-8?B?${base64(part)}?=`).join("\r\n ");
}

function buildMessage(mail: Mail, from: string): string {
  const boundary = `mesbo-${randomUUID()}`;
  const part = (type: string, body: string) =>
    `--${boundary}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64Lines(body)}\r\n`;
  return [
    `From: Mesob <${from}>`,
    `To: <${mail.to}>`,
    `Subject: ${encodeHeader(mail.subject)}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${randomUUID()}@${from.split("@")[1]}>`,
    ...Object.entries(mail.headers || {}).map(([name, value]) => `${name}: ${value.replace(/[\r\n]+/g, " ")}`),
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    part("text/plain", mail.text) + part("text/html", mail.html) + `--${boundary}--`,
  ].join("\r\n");
}

// A reply can span lines: "250-first", "250 last".
const wholeReply = /^(?:\d{3}-.*\r?\n)*\d{3}(?: .*)?\r?\n/;

/** Reads the server's replies, one per call. */
function replies(socket: TLSSocket) {
  let buffer = "";
  let failure: Error | null = null;
  const ready: string[] = [];
  let waiting: { resolve: (reply: string) => void; reject: (error: Error) => void } | null = null;
  const fail = (error: Error) => {
    failure ||= error;
    waiting?.reject(failure);
    waiting = null;
  };
  socket.setEncoding("utf8");
  socket.setTimeout(TIMEOUT_MS, () => socket.destroy(new Error("The mail server took too long to answer.")));
  socket.on("error", fail);
  socket.on("close", () => fail(new Error("The mail server closed the connection.")));
  socket.on("data", (chunk: string) => {
    buffer += chunk;
    for (let reply = buffer.match(wholeReply)?.[0]; reply; reply = buffer.match(wholeReply)?.[0]) {
      buffer = buffer.slice(reply.length);
      if (waiting) {
        waiting.resolve(reply);
        waiting = null;
      } else {
        ready.push(reply);
      }
    }
  });
  return () => new Promise<string>((resolve, reject) => {
    const reply = ready.shift();
    if (reply !== undefined) resolve(reply);
    else if (failure) reject(failure);
    else waiting = { resolve, reject };
  });
}

/** Signs in to the mail server; send as many emails as needed, then close. */
export async function openMailer() {
  const { host, port, user, password, from } = settings();
  if (!mailConfigured()) throw new Error("Email isn't set up.");
  const socket = connect({ host, port, servername: host });
  const next = replies(socket);
  const ask = async (command: string | null, expected: string, problem: string) => {
    if (command !== null) socket.write(`${command}\r\n`);
    const reply = await next();
    if (!reply.startsWith(expected)) throw new Error(`${problem} (${reply.trim().slice(0, 200)})`);
  };
  try {
    await ask(null, "220", "The mail server isn't ready");
    await ask("EHLO mesbo", "250", "The mail server refused the connection");
    await ask(`AUTH PLAIN ${base64(`\0${user}\0${password}`)}`, "235", "The mail server refused SMTP_USER or SMTP_PASSWORD");
  } catch (error) {
    socket.destroy();
    throw error;
  }
  return {
    async send(mail: Mail): Promise<void> {
      if (!address.test(mail.to)) throw new MailNotDelivered("The address isn't valid.");
      await ask(`MAIL FROM:<${from}>`, "250", "The mail server refused to send");
      socket.write(`RCPT TO:<${mail.to}>\r\n`);
      const reply = await next();
      // "Over the daily limit" also comes as a 55x, but then no address would work.
      if (reply.startsWith("55") && !/5\.4\.5|5\.7\.|limit|quota/i.test(reply)) {
        await ask("RSET", "250", "The mail server refused to continue");
        throw new MailNotDelivered("The address was refused.");
      }
      if (!reply.startsWith("25")) throw new Error(`The mail server refused to send (${reply.trim().slice(0, 200)})`);
      await ask("DATA", "354", "The mail server refused to send");
      // Every line is a header or base64, so none starts with a dot.
      socket.write(`${buildMessage(mail, from)}\r\n.\r\n`);
      const result = await next().catch(() => {
        // It may have arrived: don't risk sending it twice.
        throw new MailNotDelivered("The connection was lost while sending.");
      });
      if (!result.startsWith("250")) throw new Error(`The mail server refused the email (${result.trim().slice(0, 200)})`);
    },
    close() {
      socket.end("QUIT\r\n");
    },
  };
}
