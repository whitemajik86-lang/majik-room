// Email + password accounts for artists and hosts.
//
// Browsing and listening stay open — nobody needs an account to listen,
// browse, vote, comment, or react. An account is only for artist/host
// actions: creating and managing an artist profile, uploading tracks,
// managing shop/boosts, hosting, and seeing private stats.
//
// Passwords are hashed with scrypt (Node built-in — no new dependency) and
// never stored in plain text. Sessions are server-side rows: the browser
// holds only a random token in an HttpOnly cookie, and only the token's
// sha256 is stored, so a database leak never hands out live sessions.
//
// Password reset works by emailed link (see mail.ts): the link carries
// a random token, only its sha256 is stored, it lives one hour and is
// single-use. Until a mail service is configured (SMTP_* env vars), the
// reset link is written to the server log for the founder to pass on by
// hand — the flow is complete either way, only delivery changes.

import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import * as schema from "./schema";
import type { AuthUser, SpaceDb } from "./sdk";

export const SESSION_COOKIE = "mr_session";
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days — stay logged in

type Db = SpaceDb<typeof schema>;

function scryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key as Buffer);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt);
  return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1] ?? "", "hex");
  const expected = Buffer.from(parts[2] ?? "", "hex");
  if (salt.length === 0 || expected.length === 0) return false;
  const key = await scryptAsync(password, salt);
  if (key.length !== expected.length) return false;
  return timingSafeEqual(key, expected);
}

export function newSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function parseSessionCookie(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function toAuthUser(row: typeof schema.users.$inferSelect): AuthUser {
  return { id: row.id, email: row.email, displayName: row.displayName, artistId: row.artistId };
}

export async function createSession(db: Db, userId: number): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000);
  await db.insert(schema.sessions).values({ userId, tokenHash: hashToken(token), expiresAt });
  return { token, expiresAt };
}

export async function resolveSessionUser(db: Db, token: string | null | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  const rows = await db.select().from(schema.sessions).where(eq(schema.sessions.tokenHash, hashToken(token))).limit(1);
  const session = rows[0];
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await db.delete(schema.sessions).where(eq(schema.sessions.id, session.id));
    return null;
  }
  const userRows = await db.select().from(schema.users).where(eq(schema.users.id, session.userId)).limit(1);
  const user = userRows[0];
  if (!user) return null;
  return toAuthUser(user);
}

export async function destroySession(db: Db, token: string | null | undefined): Promise<void> {
  if (!token) return;
  await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, hashToken(token)));
}

export async function signUpUser(
  db: Db,
  args: { email: string; password: string; displayName: string },
): Promise<AuthUser> {
  const email = normalizeEmail(args.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
  if (args.password.length < 8) throw new Error("Password needs at least 8 characters.");
  const displayName = args.displayName.trim();
  if (displayName.length < 1) throw new Error("Enter your artist name.");
  if (displayName.length > 80) throw new Error("Artist name is too long.");
  const existing = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (existing.length > 0) throw new Error("That email already has an account — log in instead.");
  // Artist names are identities on the platform — two accounts must not
  // share one, or the second could post as the first. An artist name is
  // only free to take when its profile has no owner yet (the claim path
  // for a profile that already exists, like the founder's).
  const nameKey = displayName.toLowerCase();
  const allUsers = await db.select().from(schema.users);
  if (allUsers.some((u) => u.displayName.trim().toLowerCase() === nameKey)) {
    throw new Error("That artist name is already taken — pick another one.");
  }
  const artistRows = await db.select().from(schema.artists);
  const nameMatch = artistRows.find((a) => a.name.trim().toLowerCase() === nameKey);
  if (nameMatch) {
    const owners = await db.select().from(schema.users).where(eq(schema.users.artistId, nameMatch.id));
    if (owners.length > 0) throw new Error("That artist name is already taken — pick another one.");
  }
  const [row] = await db
    .insert(schema.users)
    .values({ email, passwordHash: await hashPassword(args.password), displayName })
    .returning();
  if (!row) throw new Error("Couldn't create the account — try again.");
  // Every new member lands on a profile of their own. If an unowned
  // profile already carries their name, signing up claims it (the founder
  // path); otherwise their artist profile is created right here with the
  // same defaults as the manual create-profile flow, so nobody is left
  // account-only and hunting for where profiles are made. A name owned by
  // somebody else never reaches this point — it was rejected above.
  let artistId: number;
  if (nameMatch) {
    artistId = nameMatch.id;
  } else {
    const [artist] = await db
      .insert(schema.artists)
      .values({ name: displayName, isFounder: 0 })
      .returning();
    if (!artist) throw new Error("Couldn't create the account — try again.");
    artistId = artist.id;
  }
  await db.update(schema.users).set({ artistId }).where(eq(schema.users.id, row.id));
  return { ...toAuthUser(row), artistId };
}

// Listener signup (White, 2027-01-01): same email + password
// machinery as artist signup, but the account owns a LISTENER
// profile (a name, a photo set later from the profile card, and a
// bio) and NO artist profile — users.artist_id stays null, so
// every artist gate on the platform refuses this account by
// construction. A listener name is an identity like an artist
// name: it cannot be an artist's name (any artist, owned or not —
// resolveListenerName reserves them all), another account's name,
// or another listener's name.
export async function signUpListener(
  db: Db,
  args: { email: string; password: string; displayName: string; bio: string },
): Promise<AuthUser> {
  const email = normalizeEmail(args.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid email address.");
  if (args.password.length < 8) throw new Error("Password needs at least 8 characters.");
  const displayName = args.displayName.trim();
  if (displayName.length < 1) throw new Error("Enter your listener name.");
  if (displayName.length > 80) throw new Error("Listener name is too long.");
  const bio = args.bio.trim();
  if (bio.length > 600) throw new Error("Bio is too long.");
  const existing = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (existing.length > 0) throw new Error("That email already has an account — log in instead.");
  const nameKey = displayName.toLowerCase();
  const allUsers = await db.select().from(schema.users);
  if (allUsers.some((u) => u.displayName.trim().toLowerCase() === nameKey)) {
    throw new Error("That name is already taken — pick another one.");
  }
  const artistRows = await db.select().from(schema.artists);
  if (artistRows.some((a) => a.name.trim().toLowerCase() === nameKey)) {
    throw new Error("That name belongs to an artist on the platform — pick another one.");
  }
  const listenerRows = await db.select().from(schema.listeners);
  if (listenerRows.some((l) => l.name.trim().toLowerCase() === nameKey)) {
    throw new Error("That listener name is already taken — pick another one.");
  }
  const [row] = await db
    .insert(schema.users)
    .values({ email, passwordHash: await hashPassword(args.password), displayName })
    .returning();
  if (!row) throw new Error("Couldn't create the account — try again.");
  await db.insert(schema.listeners).values({ userId: row.id, name: displayName, bio });
  return toAuthUser(row);
}

export async function logInUser(db: Db, args: { email: string; password: string }): Promise<AuthUser> {
  const email = normalizeEmail(args.email);
  const rows = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  const user = rows[0];
  // One error either way — distinct "no account" / "wrong password"
  // messages let anyone probe whether an email has an account.
  if (!user || !(await verifyPassword(args.password, user.passwordHash))) {
    throw new Error("That email and password don't match an account — check them and try again.");
  }
  return toAuthUser(user);
}

export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // reset links live 1 hour

// Ask for a password reset link. Returns the raw token (for the emailed
// link only — never sent to the client that asked) when the email has an
// account, and null when it doesn't. The caller answers the same either
// way, so this endpoint can't be used to probe which emails have
// accounts (same philosophy as logInUser). Asking again invalidates
// every earlier unused link for the account — only the newest works.
export async function requestPasswordReset(
  db: Db,
  emailRaw: string,
): Promise<{ token: string; email: string } | null> {
  const email = normalizeEmail(emailRaw);
  const rows = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  const user = rows[0];
  if (!user) {
    // Spend the same hashing work a real request does, so response time
    // doesn't give away whether the account exists.
    hashToken(newSessionToken());
    return null;
  }
  await db
    .update(schema.passwordResetTokens)
    .set({ usedAt: new Date() })
    .where(
      and(eq(schema.passwordResetTokens.userId, user.id), isNull(schema.passwordResetTokens.usedAt)),
    );
  const token = newSessionToken();
  await db.insert(schema.passwordResetTokens).values({
    userId: user.id,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
  });
  return { token, email: user.email };
}

// Set a new password from a reset link. One plain error for a link that
// is unknown, expired, or already used — the answer never says which.
// On success the token is consumed and every existing session for the
// account is invalidated, so a reset also signs out anyone holding an
// old session.
export async function resetPassword(
  db: Db,
  args: { token: string; password: string },
): Promise<void> {
  if (args.password.length < 8) throw new Error("Password needs at least 8 characters.");
  const rows = await db
    .select()
    .from(schema.passwordResetTokens)
    .where(eq(schema.passwordResetTokens.tokenHash, hashToken(args.token)))
    .limit(1);
  const row = rows[0];
  const invalid = new Error(
    "That reset link is no longer valid — it may have expired or already been used.",
  );
  if (!row || row.usedAt != null || row.expiresAt.getTime() <= Date.now()) throw invalid;
  const userRows = await db.select().from(schema.users).where(eq(schema.users.id, row.userId)).limit(1);
  if (!userRows[0]) throw invalid;
  await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(args.password) })
    .where(eq(schema.users.id, row.userId));
  await db
    .update(schema.passwordResetTokens)
    .set({ usedAt: new Date() })
    .where(eq(schema.passwordResetTokens.id, row.id));
  await db.delete(schema.sessions).where(eq(schema.sessions.userId, row.userId));
}

// Links an existing artist profile to a logged-in account — how White Majik
// claims the founder profile he already has. Only when the profile has no
// owner yet and its name matches the account's artist name.
export async function claimArtistProfile(db: Db, user: AuthUser, artistId: number): Promise<AuthUser> {
  if (user.artistId != null) throw new Error("Your account already has an artist profile.");
  // A listener account stays a listener account (White, 2027-01-01):
  // it never takes on an artist profile, by claim or by creation —
  // joining as an artist means signing up as one.
  const listenerRows = await db.select().from(schema.listeners).where(eq(schema.listeners.userId, user.id)).limit(1);
  if (listenerRows.length > 0) {
    throw new Error("This is a listener account — a listener profile can't become an artist profile. To join as an artist, sign up with a new account.");
  }
  const artistRows = await db.select().from(schema.artists).where(eq(schema.artists.id, artistId)).limit(1);
  const artist = artistRows[0];
  if (!artist) throw new Error("That artist profile doesn't exist anymore.");
  if (artist.name.trim().toLowerCase() !== user.displayName.trim().toLowerCase()) {
    throw new Error("That profile's name doesn't match your account name.");
  }
  const claimed = await db.select().from(schema.users).where(eq(schema.users.artistId, artistId)).limit(1);
  if (claimed.length > 0) throw new Error("That profile already belongs to an account.");
  await db.update(schema.users).set({ artistId }).where(eq(schema.users.id, user.id));
  return { ...user, artistId };
}
