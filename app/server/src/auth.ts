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
// There is no email-sending service on this server, so there are no
// verification emails and no emailed password resets yet — an account is
// identified by its email + password alone. If password reset is wanted
// later it needs an email provider wired up first.

import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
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

// Links an existing artist profile to a logged-in account — how White Majik
// claims the founder profile he already has. Only when the profile has no
// owner yet and its name matches the account's artist name.
export async function claimArtistProfile(db: Db, user: AuthUser, artistId: number): Promise<AuthUser> {
  if (user.artistId != null) throw new Error("Your account already has an artist profile.");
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
