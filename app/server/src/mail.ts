// Outgoing email for The Majik Room — today that means password reset
// links only.
//
// No mail service is configured yet, so this is built to work both ways:
//   - SMTP env vars set (see DEPLOY.md): the reset link is emailed via a
//     small built-in SMTP client (node:net / node:tls — no new
//     dependency). Any standard provider works: port 465 implicit TLS,
//     or port 587 with STARTTLS, AUTH LOGIN with the provider's
//     username/password (for Gmail that is an App Password).
//   - SMTP env vars not set: nothing is emailed. The reset link is
//     written to the server log instead, so the founder can pass it to
//     the artist by hand (Railway deploy logs). The requester is never
//     told an email was sent when it wasn't — the UI says "If that
//     email has an account, a reset link is on its way" either way.
//   - SMTP set but the send fails: same manual-delivery log line, plus
//     the failure reason, so a reset is never silently lost.
//
// Raw passwords are never logged or emailed. The reset link itself is
// logged only on the manual-delivery path above — that log line IS the
// delivery until SMTP is configured, and anyone with the link can reset
// that account's password within the hour, so treat deploy logs as
// private (they already are).

import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect } from "node:tls";

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean; // implicit TLS (port 465 style)
  user: string;
  pass: string;
  from: string; // full From header value, e.g. "The Majik Room <no-reply@themajikroom.com>"
  fromAddress: string; // bare address for MAIL FROM
}

function bareAddress(value: string): string {
  const match = value.match(/<([^<>]+)>/);
  return (match?.[1] ?? value).trim();
}

function smtpConfig(): SmtpConfig | null {
  const host = (process.env.SMTP_HOST ?? "").trim();
  const user = (process.env.SMTP_USER ?? "").trim();
  const pass = process.env.SMTP_PASS ?? "";
  const from = (process.env.SMTP_FROM ?? "").trim() || user;
  if (!host || !from) return null;
  // Half a login is a misconfiguration, not a relay: fall back to manual
  // delivery rather than sending credentials wrong or not at all.
  if ((user && !pass) || (!user && pass)) return null;
  const port = Number(process.env.SMTP_PORT ?? 587) || 587;
  const secureEnv = (process.env.SMTP_SECURE ?? "").trim().toLowerCase();
  const secure = secureEnv === "true" || secureEnv === "1" || (secureEnv === "" && port === 465);
  return { host, port, secure, user, pass, from, fromAddress: bareAddress(from) };
}

export function mailConfigured(): boolean {
  return smtpConfig() != null;
}

/**
 * Base URL reset links are built on. APP_BASE_URL wins when set (set it
 * on Railway to https://themajikroom.com so links are right no matter
 * which host the request came in on); otherwise the request's own
 * origin is used.
 */
export function appBaseUrl(requestOrigin: string): string {
  const configured = (process.env.APP_BASE_URL ?? "").trim().replace(/\/+$/, "");
  if (/^https?:\/\/[^\s/]+/.test(configured)) return configured;
  return requestOrigin.replace(/\/+$/, "");
}

// --- Minimal SMTP client -------------------------------------------------
// One connection, one message, then QUIT. Enough for transactional mail
// through any standard provider; deliberately not a general mail library.

const SMTP_TIMEOUT_MS = 15_000;

interface SmtpReply {
  code: number;
  lines: string[];
}

class SmtpConnection {
  private socket: Socket;
  private buffer = "";
  private pendingLines: string[] = [];
  private waiter: { resolve: (r: SmtpReply) => void; reject: (e: Error) => void } | null = null;
  private failure: Error | null = null;

  constructor(socket: Socket) {
    this.socket = socket;
    this.attach(socket);
  }

  private attach(socket: Socket): void {
    socket.removeAllListeners("timeout");
    socket.setEncoding("utf8");
    socket.setTimeout(SMTP_TIMEOUT_MS, () => {
      this.fail(new Error("SMTP connection timed out"));
      socket.destroy();
    });
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      let idx = this.buffer.indexOf("\n");
      while (idx >= 0) {
        const line = this.buffer.slice(0, idx).replace(/\r$/, "");
        this.buffer = this.buffer.slice(idx + 1);
        this.pendingLines.push(line);
        // A reply ends with "NNN " (space); "NNN-" continues it.
        if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
          const lines = this.pendingLines;
          this.pendingLines = [];
          const waiter = this.waiter;
          this.waiter = null;
          waiter?.resolve({ code: Number(line.slice(0, 3)), lines });
        }
        idx = this.buffer.indexOf("\n");
      }
    });
    socket.on("error", (err) => this.fail(err));
    socket.on("close", () => this.fail(new Error("SMTP connection closed")));
  }

  private fail(err: Error): void {
    if (!this.failure) this.failure = err;
    const waiter = this.waiter;
    this.waiter = null;
    waiter?.reject(this.failure);
  }

  /** Replace the plain socket with its TLS upgrade (STARTTLS). */
  upgrade(socket: Socket): void {
    this.socket.removeAllListeners("data");
    this.socket.removeAllListeners("error");
    this.socket.removeAllListeners("close");
    this.socket.removeAllListeners("timeout");
    this.socket = socket;
    this.buffer = "";
    this.pendingLines = [];
    this.failure = null;
    this.attach(socket);
  }

  get rawSocket(): Socket {
    return this.socket;
  }

  readReply(): Promise<SmtpReply> {
    if (this.failure) return Promise.reject(this.failure);
    return new Promise((resolve, reject) => {
      this.waiter = { resolve, reject };
    });
  }

  async command(line: string, okCodes: number[]): Promise<SmtpReply> {
    const replyPromise = this.readReply();
    this.socket.write(line + "\r\n");
    const reply = await replyPromise;
    if (!okCodes.includes(reply.code)) {
      // Server text can echo the username on auth failures — keep the
      // code only, never credentials, in anything we log.
      throw new Error(`SMTP command refused with code ${reply.code}`);
    }
    return reply;
  }

  close(): void {
    try {
      this.socket.write("QUIT\r\n");
    } catch {
      // already gone
    }
    this.socket.end();
  }
}

function connectSocket(config: SmtpConfig): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = config.secure
      ? tlsConnect({ host: config.host, port: config.port, servername: config.host })
      : netConnect({ host: config.host, port: config.port });
    const onError = (err: Error) => reject(err);
    socket.once("error", onError);
    socket.once(config.secure ? "secureConnect" : "connect", () => {
      socket.removeListener("error", onError);
      resolve(socket);
    });
    socket.setTimeout(SMTP_TIMEOUT_MS, () => {
      socket.destroy();
      reject(new Error("SMTP connection timed out"));
    });
  });
}

function headerSafe(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

async function sendViaSmtp(
  config: SmtpConfig,
  message: { to: string; subject: string; text: string },
): Promise<void> {
  const socket = await connectSocket(config);
  const conn = new SmtpConnection(socket);
  let encrypted = config.secure;
  try {
    const greeting = await conn.readReply();
    if (greeting.code !== 220) throw new Error(`SMTP greeting refused with code ${greeting.code}`);

    const ehlo = async (): Promise<string[]> => {
      const reply = await conn.command("EHLO themajikroom.com", [250]);
      return reply.lines.map((l) => l.slice(4).trim().toUpperCase());
    };
    let extensions = await ehlo();

    if (!encrypted && extensions.some((e) => e.startsWith("STARTTLS"))) {
      await conn.command("STARTTLS", [220]);
      const tlsSocket = await new Promise<Socket>((resolve, reject) => {
        const upgraded = tlsConnect(
          { socket: conn.rawSocket, servername: config.host },
          () => resolve(upgraded),
        );
        upgraded.once("error", reject);
      });
      conn.upgrade(tlsSocket);
      encrypted = true;
      extensions = await ehlo();
    }

    if (config.user) {
      // Never put the password on an unencrypted connection.
      if (!encrypted) throw new Error("SMTP server did not offer STARTTLS; refusing to log in unencrypted");
      // Prefer AUTH LOGIN; some providers (Resend) advertise PLAIN.
      const authLine = extensions.find((e) => e.startsWith("AUTH")) ?? "";
      if (authLine.includes("PLAIN") && !authLine.includes("LOGIN")) {
        const token = Buffer.from(`\0${config.user}\0${config.pass}`, "utf8").toString("base64");
        await conn.command(`AUTH PLAIN ${token}`, [235]);
      } else {
        await conn.command("AUTH LOGIN", [334]);
        await conn.command(Buffer.from(config.user, "utf8").toString("base64"), [334]);
        await conn.command(Buffer.from(config.pass, "utf8").toString("base64"), [235]);
      }
    }

    await conn.command(`MAIL FROM:<${headerSafe(config.fromAddress)}>`, [250]);
    await conn.command(`RCPT TO:<${headerSafe(bareAddress(message.to))}>`, [250, 251]);
    await conn.command("DATA", [354]);
    const headers = [
      `From: ${headerSafe(config.from)}`,
      `To: ${headerSafe(message.to)}`,
      `Subject: ${headerSafe(message.subject)}`,
      `Date: ${new Date().toUTCString()}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
    ];
    // Dot-stuffing: a body line starting with "." would end DATA early.
    const body = message.text.replace(/\r\n/g, "\n").split("\n").map((l) => (l.startsWith(".") ? "." + l : l)).join("\r\n");
    await conn.command([...headers, "", body, "."].join("\r\n"), [250]);
  } finally {
    conn.close();
  }
}

// --- Password reset delivery ---------------------------------------------

export interface ResetMailResult {
  sent: boolean;
  manual: boolean; // link written to the server log for founder delivery
}

export async function sendPasswordResetEmail(args: {
  to: string;
  resetUrl: string;
}): Promise<ResetMailResult> {
  const config = smtpConfig();
  if (config) {
    try {
      await sendViaSmtp(config, {
        to: args.to,
        subject: "Reset your Majik Room password",
        text: [
          "Somebody asked to reset the password for this Majik Room account.",
          "",
          "Set a new password here (the link works once and expires in 1 hour):",
          args.resetUrl,
          "",
          "If that was not you, ignore this email - your password stays as it is.",
          "",
          "The Majik Room",
        ].join("\n"),
      });
      console.log(`[majik-room] password reset email sent to ${args.to}`);
      return { sent: true, manual: false };
    } catch (err) {
      console.error(
        `[majik-room] password reset email to ${args.to} failed: ${err instanceof Error ? err.message : "unknown error"}`,
      );
      console.log(
        `[majik-room] password reset link for ${args.to} (email send failed - founder manual delivery, expires in 1 hour): ${args.resetUrl}`,
      );
      return { sent: false, manual: true };
    }
  }
  console.log(
    `[majik-room] password reset link for ${args.to} (no mail service configured - founder manual delivery, expires in 1 hour): ${args.resetUrl}`,
  );
  return { sent: false, manual: true };
}
