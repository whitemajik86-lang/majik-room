import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const artists = sqliteTable("artists", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  bio: text("bio").notNull().default(""),
  location: text("location").notNull().default(""),
  tagline: text("tagline").notNull().default(""),
  genre: text("genre").notNull().default(""),
  website: text("website").notNull().default(""),
  avatarBlobKey: text("avatar_blob_key"),
  bannerBlobKey: text("banner_blob_key"),
  isFounder: integer("is_founder").notNull().default(0),
  isHost: integer("is_host").notNull().default(0),
  stationName: text("station_name").notNull().default(""),
  twitchUrl: text("twitch_url").notNull().default(""),
  tiktokUrl: text("tiktok_url").notNull().default(""),
  youtubeUrl: text("youtube_url").notNull().default(""),
  spotifyUrl: text("spotify_url").notNull().default(""),
  // Custom merch store door (White, 2026-12-22): the artist's own
  // Printify storefront link. The link itself is just saved text —
  // the door only SHOWS (payload storeUrl) while Artist Premium,
  // Host Premium or a host plan is live for the artist, so a lapse
  // hides the door and a renewal brings it back, link intact.
  storeUrl: text("store_url"),
  // Pay link (White, 2026-12-30): the artist's OWN money link (tips,
  // boosts, highlights, shop sales run through it now — the site
  // just holds the door). Any artist can save one, no premium or
  // door gate, and the payload serves it ungated.
  payUrl: text("pay_url"),
  isLive: integer("is_live").notNull().default(0),
  liveTitle: text("live_title").notNull().default(""),
  liveStartedAt: integer("live_started_at", { mode: "timestamp_ms" }),
  // 1 = this host takes track submissions even while offline. Off by
  // default — the host opts in from their own profile. Offline
  // submissions queue in `offline_submissions` and join the live queue
  // the next time the host goes live on the platform.
  acceptOfflineSubmissions: integer("accept_offline_submissions").notNull().default(1),
  // Auto DJ queue fill (White, 2026-12-18): 1 = when this host's Auto DJ
  // queue runs dry it refills from every song on the platform. Hosts can
  // turn it off and run only their own queue. The founder's station
  // always fills — his Auto DJ stays the way it is.
  autoDjFillQueue: integer("auto_dj_fill_queue").notNull().default(1),
  // Stripe Connect (2026-12-18): the artist's ONE Express account, where
  // their 90% shares land when they cash out. Null until they connect.
  // stripePayoutsEnabled mirrors Stripe's payouts_enabled for the
  // account; the status action refreshes it live from Stripe, and the
  // account.updated webhook keeps it warm between visits.
  stripeConnectAccountId: text("stripe_connect_account_id"),
  stripePayoutsEnabled: integer("stripe_payouts_enabled").notNull().default(0),
  // Host blessing (White, 2026-12-16): signing up as a host grants 5
  // free boosts, spent before any paid boost. Granted once ever —
  // cancel and rejoin does not grant again. Existing hosts (the
  // founder included) were granted theirs by migration 0041.
  freeBoostsBalance: integer("free_boosts_balance").notNull().default(0),
  freeBoostsGranted: integer("free_boosts_granted").notNull().default(0),
  // Host-set submission limits, NULL = no limit on that one. `max_submissions`
  // caps the host's outstanding submissions (pending offline ones plus
  // unplayed submission items in the live session);
  // `max_submissions_per_listener_per_day` caps how many submissions one
  // listener name can send this host per UTC day.
  maxSubmissions: integer("max_submissions"),
  maxSubmissionsPerListenerPerDay: integer("max_submissions_per_listener_per_day"),
  // Host-set submission price (White, 2026-12-31): what an artist pays
  // to submit a song to this host's station, in cents. 0 = submissions
  // are free. The money never runs through the site — the submitter
  // pays through the host's own pay link (payUrl) and confirms, the
  // same door model as tips, boosts and spotlights.
  submissionPriceCents: integer("submission_price_cents").notNull().default(0),
  // My House (White, 2027-01-01): a host's own membership house on
  // their profile. houseOpen is the door state — 0 until the host
  // pays the one-time $3 door fee through the FOUNDER's pay link
  // and confirms in the tab (door model: the site never touches the
  // money, never verifies it). housePriceCents is what members pay
  // to join, through the HOST's own pay link — the host keeps 100%,
  // 0 = joining is free. housePitch is what members get, in the
  // host's own words; houseWelcome is the line over the door;
  // houseAccent dresses the house tab (a Pimp My Room swatch hex).
  houseOpen: integer("house_open").notNull().default(0),
  housePriceCents: integer("house_price_cents").notNull().default(0),
  housePitch: text("house_pitch"),
  houseWelcome: text("house_welcome"),
  houseAccent: text("house_accent"),
  // House Blog dressing (White, 2027-01-01): the host dresses
  // their house blog separately from the house itself — blogTitle
  // is the heading over the blog, blogAccent paints the blog area
  // (a Pimp My Room swatch hex). Both live on the artist row, set
  // by the updateBlogStyle action.
  blogAccent: text("blog_accent"),
  blogTitle: text("blog_title"),
  // The ONE co-host this host has named (Host Premium, 2026-12-21):
  // another artist who can go live and run the queue on the host's
  // stations while the host's Host Premium is live. Never money,
  // never settings — those checks stay with requireOwnArtist. Null =
  // no co-host. The pick is never deleted by a lapse; the keys just
  // stop turning until Host Premium is back.
  coHostArtistId: integer("co_host_artist_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const artistPhotos = sqliteTable("artist_photos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  blobKey: text("blob_key").notNull(),
  caption: text("caption").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const tracks = sqliteTable("tracks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  title: text("title").notNull(),
  genre: text("genre").notNull().default("Hip-Hop / Rap"),
  description: text("description").notNull().default(""),
  audioBlobKey: text("audio_blob_key").notNull(),
  audioMime: text("audio_mime").notNull().default("audio/mpeg"),
  coverBlobKey: text("cover_blob_key"),
  explicit: integer("explicit").notNull().default(0),
  plays: integer("plays").notNull().default(0),
  likes: integer("likes").notNull().default(0),
  // 1 = the song was pulled out of Battle of the Songs (see removeFromBattle)
  // and must never step up as champion or challenger again. The track stays
  // on the platform — this only takes it out of battles. Kept in step with
  // battleOptIn: turning battles off sets this to 1, turning them on sets
  // it back to 0. battleOptIn is the eligibility source; this is the legacy
  // mirror.
  battleOptOut: integer("battle_opt_out").notNull().default(0),
  // 1 = the artist chose this song for Battle of the Songs: it may step up
  // as champion or challenger. 0 = not in battles. New uploads default to
  // 0 — battles are the artist's choice only. Turning it off pulls the
  // song out of any matchup it is in, the same way Remove from battle
  // does. Tracks already in a battle when this shipped were grandfathered
  // to 1 (see migration 0023) so no championship ends silently.
  battleOptIn: integer("battle_opt_in").notNull().default(0),
  // 1 = profile-only: the song lives on the artist's own profile and does
  // not show in public lists across the room — but anyone who opens
  // that profile can see and play it. The owner can flip it public again.
  // A profile-only track can still hold a battle crown — battles are the
  // one public place it still appears, so a championship is never ended
  // silently by flipping visibility.
  profileOnly: integer("profile_only").notNull().default(0),
  // Song length in seconds, measured by the uploader's browser (and
  // backfilled by any room that plays it). The server Auto DJ timer
  // advances on this; null = not measured yet (timer uses a fallback).
  durationSec: integer("duration_sec"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const hostSubscriptions = sqliteTable("host_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  subscriberName: text("subscriber_name").notNull().default(""),
  email: text("email").notNull().default(""),
  stationName: text("station_name").notNull().default(""),
  planName: text("plan_name").notNull().default("Host"),
  priceCents: integer("price_cents").notNull().default(299),
  status: text("status", { enum: ["pending_stripe", "active", "cancelled"] })
    .notNull()
    .default("pending_stripe"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  stripeSessionId: text("stripe_session_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Founder-only free months of hosting: the founder picks an artist and
// gives them one free month — HOST badge and their own station, no $2.99
// charge for that month. 'active' while the month runs, 'revoked' when the
// founder pulls it early, 'expired' once the month has run out — at which
// point the normal $2.99/mo Host plan applies (pending Stripe, same as any
// host signup). Only the founder can grant or revoke; only the founder
// sees the full list.
export const hostFreeMonths = sqliteTable("host_free_months", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  grantedByUserId: integer("granted_by_user_id").notNull(),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
  endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
  status: text("status", { enum: ["active", "revoked", "expired"] })
    .notNull()
    .default("active"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Founder gifts (White, 2026-12-21): the founder taps a button on any
// artist's profile and gifts them one free month — of hosting ('host'),
// of Artist Premium ('artist_premium'), or of Host Premium
// ('host_premium'). A gift is live while revokedAt is null and the
// month hasn't run out (now < endsAt); the founder can take it back
// anytime (revokedAt is stamped, the row stays as the record). Gifts
// never touch Stripe and never create subscription rows — every host
// and premium read folds a live gift in exactly like a paid row, so
// the gift simply reads as the plan being ON for a month. Distinct
// from host_free_months above: that table is the older battle-prize
// free month (5 wins in a row) which rolls onto the paid Host plan at
// expiry; a founder 'host' gift just ends. A fourth kind, 'custom'
// (White, 2026-12-22), blesses one artist with Custom Requests
// access for a month — not a premium, no drops; the custom reads
// (customAccessLive, the payload's customRequests flag) fold it in
// the same way.
export const founderGrants = sqliteTable("founder_grants", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  grantedByUserId: integer("granted_by_user_id").notNull(),
  kind: text("kind", { enum: ["host", "artist_premium", "host_premium", "custom"] })
    .notNull()
    .default("host"),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
  endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Notifications (White, 2026-12-21): the platform's one stored inbox.
// Before this table the bell was computed only — live stations plus
// the founder's review queue — so nothing could ever be SENT to an
// artist. A notification is a record of something that happened, with
// its words rendered at creation time (a gift's until-date is baked
// in, so taking the gift back later never rewrites or removes the
// note). read_at is null until the artist opens the bell and
// markNotificationsRead stamps it — the same read-marker shape as
// community_reads. Only the recipient's own rows ever leave the
// server (see loadPlatform); there is no founder-sees-all here.
export const notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  kind: text("kind").notNull().default("founder_gift"),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
});

// Custom merch photos (White, 2026-12-22): a customer sends a photo
// to the FOUNDER ("Your Merch, Your Photo") from his profile; he
// takes it into his own Printify store, builds the piece as if the
// upload was his own, and sets his own price. The build-for-you
// custom service is the founder's alone on the platform, except
// artists he blesses with a live 'custom' founder grant —
// sendCustomPhoto refuses any other recipient. This table is the
// recipient's inbox — only the recipient ever reads their rows
// (getCustomPhotos), and a row lives until they delete it when
// they're done (no status field). The photo bytes live in blobs
// under `custom-photos/<uuid>`.
export const customPhotoRequests = sqliteTable("custom_photo_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  senderName: text("sender_name").notNull().default(""),
  note: text("note").notNull().default(""),
  blobKey: text("blob_key").notNull(),
  mimeType: text("mime_type").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Founder invitations to become a host (White, 2026-12-20): the founder
// taps "Invite to host" on an artist's profile and the artist sees the
// invite on their own profile. 'pending' until the artist answers it —
// 'accepted' once they actually become a host (host access still comes
// only from the paid Host plan or a free-month grant, never from the
// invite itself), 'dismissed' when the artist says not now. One pending
// invite per artist at a time (enforced in inviteToHost).
export const hostInvites = sqliteTable("host_invites", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  invitedByUserId: integer("invited_by_user_id").notNull(),
  status: text("status", { enum: ["pending", "accepted", "dismissed"] })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Reel Shelf subscriptions (White, 2026-12-20): a SEPARATE $5/month
// Stripe subscription, independent of the $2.99 Host plan — an artist
// can hold either, both, or neither, and one lapsing never touches
// the other. Same row shape and lifecycle as host_subscriptions
// (pending_stripe until the webhook confirms, active, cancelled).
export const reelSubscriptions = sqliteTable("reel_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  subscriberName: text("subscriber_name").notNull().default(""),
  email: text("email").notNull().default(""),
  planName: text("plan_name").notNull().default("Reel Shelf"),
  priceCents: integer("price_cents").notNull().default(500),
  status: text("status", { enum: ["pending_stripe", "active", "cancelled"] })
    .notNull()
    .default("pending_stripe"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  stripeSessionId: text("stripe_session_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Reels: 10-second-max video clips an artist posts on their own
// profile (and into the Community Room) while their Reel Shelf is
// active — 5 slots per artist, zero free. The video bytes live in
// blobs under `reels/<uuid>/video` (transcoded MP4); this row is the
// record. Rows are NOT deleted when the shelf lapses — the payload
// simply stops serving them, so re-subscribing brings them back.
// Deleting a reel deletes the row, the blob, and any Community Room
// post that references it.
export const reels = sqliteTable("reels", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  videoBlobKey: text("video_blob_key").notNull(),
  durationSec: integer("duration_sec").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Front-Page Highlights (White, 2026-12-20): a Reel Shelf member
// rents the front page for 24 hours to crown one of their own reels
// — $3 one-time, paid to the house with no split. Rentals run as a
// line: one at a time in the order paid, each a full 24 hours, the
// next starting automatically when the current one's day ends. The
// line is settled at read time in loadPlatform: startsAt/endsAt are
// the settled chain windows (chained from payment order), and status
// moves queued → active → done as the windows pass. A rental whose
// reel is deleted or whose shelf lapses before its day is shown
// settles to 'skipped' — it loses its place, stickily, and no refund
// is automatic. paymentStatus mirrors the other one-time money
// tables: 'ledger' (Stripe off), 'paid' (webhook-confirmed),
// 'refunded' (drops out of the line at the next settle).
export const reelHighlights = sqliteTable("reel_highlights", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  reelId: integer("reel_id").notNull(),
  buyerName: text("buyer_name").notNull().default(""),
  amountCents: integer("amount_cents").notNull().default(300),
  paymentStatus: text("payment_status").notNull().default("ledger"),
  status: text("status", { enum: ["queued", "active", "done", "skipped"] })
    .notNull()
    .default("queued"),
  stripeSessionId: text("stripe_session_id"),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }),
  endsAt: integer("ends_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Premium subscriptions (White, 2026-12-20): two more subscriptions,
// each its own door — Artist Premium ($2.99/mo, profile extras) and Host
// Premium ($6.99/mo, station extras) — independent of the $2.99 Host
// plan (a BASIC room, no extras) and the $5 Reel Shelf. Same row
// shape and lifecycle as the other subscription tables
// (pending_stripe until the webhook confirms, active, cancelled).
// `kind` says which door: 'artist_premium' | 'host_premium'.
export const premiumSubscriptions = sqliteTable("premium_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  kind: text("kind").notNull().default("artist_premium"),
  subscriberName: text("subscriber_name").notNull().default(""),
  email: text("email").notNull().default(""),
  planName: text("plan_name").notNull().default("Artist Premium"),
  priceCents: integer("price_cents").notNull().default(299),
  status: text("status", { enum: ["pending_stripe", "active", "cancelled"] })
    .notNull()
    .default("pending_stripe"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  stripeSessionId: text("stripe_session_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Premium renewal drops, ledgered per Stripe invoice: each invoice
// paid on a premium subscription drops 5 free boosts + 1 reel spot
// credit, exactly once — the unique index on stripe_invoice_id is
// the replay guard (a redelivered webhook hits the existing row and
// grants nothing). Ledger mode (no Stripe) writes one row per
// subscription with a synthetic 'ledger:<subscription id>' invoice.
export const premiumGrants = sqliteTable(
  "premium_grants",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    subscriptionId: integer("subscription_id").notNull(),
    artistId: integer("artist_id").notNull(),
    kind: text("kind").notNull().default("artist_premium"),
    stripeInvoiceId: text("stripe_invoice_id").notNull(),
    boostsGranted: integer("boosts_granted").notNull().default(0),
    spotCreditsGranted: integer("spot_credits_granted").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("premium_grants_invoice_uidx").on(t.stripeInvoiceId)],
);

// Banked premium reel spot credits: one row per credit, granted by a
// premium_grants row, spent (used_spot_id set) when the member claims
// a spot. Credits bank across cycles; they never expire on their own.
export const premiumSpotCredits = sqliteTable("premium_spot_credits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  kind: text("kind").notNull().default("artist_premium"),
  grantId: integer("grant_id"),
  usedSpotId: integer("used_spot_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Reels uploaded just for a premium spot (no Reel Shelf required —
// the spot carries the reel itself). Same storage shape as `reels`;
// the video bytes live under `premium-spot-reels/<uuid>/video`.
export const premiumSpotReels = sqliteTable("premium_spot_reels", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  videoBlobKey: text("video_blob_key").notNull(),
  durationSec: integer("duration_sec").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Premium reel spots: a claimed credit's 24 hours on the front page.
// Spots run in their OWN line (separate from the paid Highlight
// line): one at a time in claim order, each a full 24 hours, windows
// chained at read time like the Highlight chain. A spot whose reel
// is gone or whose granting premium has lapsed settles to 'skipped'
// — sticky, and there is no refund (a bundled credit, not a sale).
// Exactly one of reel_id (a shelf reel) / spot_reel_id (an uploaded
// spot reel) is set.
export const premiumSpots = sqliteTable("premium_spots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  kind: text("kind").notNull().default("artist_premium"),
  creditId: integer("credit_id"),
  reelId: integer("reel_id"),
  spotReelId: integer("spot_reel_id"),
  status: text("status", { enum: ["queued", "active", "done", "skipped"] })
    .notNull()
    .default("queued"),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }),
  endsAt: integer("ends_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Pimp My Room (White, 2026-12-20): one row per artist holding the
// member's DRAFT setup plus the CONFIRMED live snapshot per surface.
// Every asset is member-uploaded (blob keys into the usual store) —
// the platform provides no furniture. Draft columns are the workshop;
// profile_live_json / station_live_json are the serialized confirmed
// setups, and only those render (while the matching premium is
// active). Editing the draft never touches the live snapshot;
// Confirm copies draft → live. The tab label reads "Pimped Out"
// while the draft matches the live snapshot, "Pimp My Room" while
// it doesn't (or nothing is confirmed yet).
export const pimpRooms = sqliteTable(
  "pimp_rooms",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    artistId: integer("artist_id").notNull(),
    // Profile surface draft (Artist Premium).
    profileBgKey: text("profile_bg_key"),
    profileBannerKey: text("profile_banner_key"),
    profileDecalKeys: text("profile_decal_keys").notNull().default("[]"),
    profileAccentColor: text("profile_accent_color").notNull().default(""),
    profileSectionOrder: text("profile_section_order").notNull().default("[]"),
    profileSongTrackId: integer("profile_song_track_id"),
    // The tip photo (2026-12-21): one member-uploaded photo that
    // shows where tips happen — the artist's Tips tab and the
    // visitor tip dialog. Draft column; the live snapshot rides
    // profile_live_json like every other profile piece.
    profileTipPhotoKey: text("profile_tip_photo_key"),
    // The picture frame + name style (2026-12-21): the frame is one
    // member-uploaded image that wraps the big profile photo; the
    // name style is a lettering pick ("graffiti" | "chrome" |
    // "fire", "" = none) for how the artist's name renders. Draft
    // columns; the live snapshot rides profile_live_json.
    profileFrameKey: text("profile_frame_key"),
    profileNameStyle: text("profile_name_style").notNull().default(""),
    // Station surface draft (Host Premium).
    stationBgKey: text("station_bg_key"),
    stationBannerKey: text("station_banner_key"),
    // The stage frame (2026-12-21): one member-uploaded image that
    // wraps the Now Playing panel in the host's live room.
    stationStageFrameKey: text("station_stage_frame_key"),
    alertGraphicKey: text("alert_graphic_key"),
    stingAudioKey: text("sting_audio_key"),
    chatNameColor: text("chat_name_color").notNull().default(""),
    chatTextColor: text("chat_text_color").notNull().default(""),
    welcomeLine: text("welcome_line").notNull().default(""),
    // Confirmed live snapshots (JSON) per surface.
    profileLiveJson: text("profile_live_json"),
    stationLiveJson: text("station_live_json"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("pimp_rooms_artist_uidx").on(t.artistId)],
);

export const tips = sqliteTable("tips", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  trackId: integer("track_id"),
  tipperName: text("tipper_name").notNull(),
  // Who the tip belongs to: `user:<account id>` when logged in, or
  // `anon:<per-browser id>` when not. Null on rows written before owner
  // keys existed — those are only ever shown to the logged-in account
  // that owns the name on the row.
  ownerKey: text("owner_key"),
  amountCents: integer("amount_cents").notNull(),
  platformFeeCents: integer("platform_fee_cents").notNull().default(0),
  artistShareCents: integer("artist_share_cents").notNull().default(0),
  message: text("message").notNull().default(""),
  // 'ledger' = recorded, never charged (Stripe not connected);
  // 'paid' = Stripe checkout completed; 'refunded' = charge refunded.
  paymentStatus: text("payment_status").notNull().default("ledger"),
  stripeSessionId: text("stripe_session_id"),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  // The payout that claimed this row (see payouts). Null = not cashed out.
  payoutId: integer("payout_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const boosts = sqliteTable("boosts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  trackId: integer("track_id").notNull(),
  hostArtistId: integer("host_artist_id").notNull(),
  boosterName: text("booster_name").notNull().default(""),
  // Same owner key as tips — see tips.ownerKey.
  ownerKey: text("owner_key"),
  amountCents: integer("amount_cents").notNull(),
  platformFeeCents: integer("platform_fee_cents").notNull().default(0),
  hostShareCents: integer("host_share_cents").notNull().default(0),
  tierName: text("tier_name").notNull().default(""),
  message: text("message").notNull().default(""),
  // 'ledger' = recorded, never charged (Stripe not connected);
  // 'paid' = Stripe checkout completed; 'refunded' = charge refunded;
  // 'free' = one of a host's 5 free signup boosts (amount 0, no split).
  paymentStatus: text("payment_status").notNull().default("ledger"),
  stripeSessionId: text("stripe_session_id"),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  // The payout that claimed this row (see payouts). Null = not cashed out.
  payoutId: integer("payout_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const hostBoostTiers = sqliteTable("host_boost_tiers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  hostArtistId: integer("host_artist_id").notNull(),
  name: text("name").notNull().default(""),
  amountCents: integer("amount_cents").notNull(),
  blurb: text("blurb").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const comments = sqliteTable("comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  trackId: integer("track_id").notNull(),
  authorName: text("author_name").notNull().default(""),
  body: text("body").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const trackReactions = sqliteTable("track_reactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  trackId: integer("track_id").notNull(),
  reactionType: text("reaction_type", { enum: ["fire", "love", "hype", "respect"] })
    .notNull()
    .default("fire"),
  reactorName: text("reactor_name").notNull().default(""),
  // Reaction identity — same owner key as tips (`user:<id>` /
  // `anon:<browser id>` / `name:<lower name>`), so one listener gets
  // one reaction per track. Null on rows written before this existed.
  ownerKey: text("owner_key"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const follows = sqliteTable("follows", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  followerName: text("follower_name").notNull().default(""),
  // Follow identity — same owner key as reactions, so changing a typed
  // name can't follow twice and unfollow only removes your own row.
  ownerKey: text("owner_key"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const shopProducts = sqliteTable("shop_products", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  trackId: integer("track_id"),
  kind: text("kind", { enum: ["track", "merch", "digital"] }).notNull().default("merch"),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  priceCents: integer("price_cents").notNull(),
  imageBlobKey: text("image_blob_key"),
  // Digital downloads only: the file the buyer receives. The key
  // never rides in the payload — getShopDownload hands out its URL
  // only to a caller with a paid order for the product.
  fileBlobKey: text("file_blob_key"),
  active: integer("active").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const shopOrders = sqliteTable("shop_orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  productId: integer("product_id").notNull(),
  buyerName: text("buyer_name").notNull().default(""),
  // Same owner key as tips — see tips.ownerKey.
  ownerKey: text("owner_key"),
  quantity: integer("quantity").notNull().default(1),
  amountCents: integer("amount_cents").notNull(),
  platformFeeCents: integer("platform_fee_cents").notNull().default(0),
  artistShareCents: integer("artist_share_cents").notNull().default(0),
  paymentStatus: text("payment_status").notNull().default("ledger"),
  stripeSessionId: text("stripe_session_id"),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  // The payout that claimed this row (see payouts). Null = not cashed out.
  payoutId: integer("payout_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// One cash-out: an artist taps Cash out, the server claims every unpaid
// 'paid' tip/boost/shop row that is theirs by stamping payout_id, and a
// Stripe Transfer sends the total to their connected Express account.
// 'pending' only while the transfer call is in flight; 'completed' once
// Stripe confirms; 'failed' releases the claim (rows go back to unpaid)
// so money is never lost or paid twice.
export const payouts = sqliteTable("payouts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  stripeTransferId: text("stripe_transfer_id"),
  status: text("status", { enum: ["pending", "completed", "failed"] })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  completedAt: integer("completed_at", { mode: "timestamp_ms" }),
});

// Stations (Host Premium, 2026-12-21): a host's rooms, one row each.
// Every host has exactly one PRIMARY station (is_primary = 1) — the
// station that always existed, backfilled by migration 0052 from the
// artist row (its name starts as the artist's station_name and the
// two stay in step for the primary). A Host Premium host may open
// ONE second station (is_primary = 0): its own name, its own live
// sessions and queue. `slug` is the primary station's named link
// (themajikroom.com/live/<slug>) — Host Premium only, unique across
// the platform, stored only on the primary row; it stays saved
// through a lapse and simply stops resolving until Host Premium is
// back. Rows are never deleted by a lapse.
export const stations = sqliteTable(
  "stations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    hostArtistId: integer("host_artist_id").notNull(),
    name: text("name").notNull().default(""),
    slug: text("slug"),
    isPrimary: integer("is_primary").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("stations_slug_uidx").on(t.slug)],
);

export const liveSessions = sqliteTable("live_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  hostArtistId: integer("host_artist_id").notNull(),
  // Which of the host's stations this show belongs to (migration
  // 0052). Null on rows written before stations existed — those read
  // as the host's primary station everywhere.
  stationId: integer("station_id"),
  title: text("title").notNull().default(""),
  status: text("status", { enum: ["live", "ended"] }).notNull().default("live"),
  currentQueueItemId: integer("current_queue_item_id"),
  currentStartedAt: integer("current_started_at", { mode: "timestamp_ms" }),
  autoDj: integer("auto_dj").notNull().default(0),
  tunedInCount: integer("tuned_in_count").notNull().default(0),
  // Highest simultaneous listening-now count the presence heartbeat saw
  // during this session — shown in the host's show results recap.
  peakListeners: integer("peak_listeners").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  endedAt: integer("ended_at", { mode: "timestamp_ms" }),
});

export const liveQueueItems = sqliteTable("live_queue_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: integer("session_id").notNull(),
  trackId: integer("track_id").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  played: integer("played").notNull().default(0),
  // How many times this item actually started playing — the show
  // results recap's "most played track" is counted from this.
  playCount: integer("play_count").notNull().default(0),
  submittedBy: text("submitted_by").notNull().default(""),
  isSubmission: integer("is_submission").notNull().default(0),
  // 1 = the weekly coldest song's free 24-hour boost (White,
  // 2026-12-16): front of every host queue, must-play, labeled
  // "COLDEST OF THE WEEK — SHOW LOVE". No charge, just love.
  isColdestBoost: integer("is_coldest_boost").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Tracks submitted to a host while the host is offline (the host opted in
// via `accept_offline_submissions`). 'pending' = waiting for the host's
// next on-platform live show; 'queued' = moved into that live session's
// queue. A submission for a track that no longer exists is dropped
// when the host goes live instead of blocking the queue.
export const offlineSubmissions = sqliteTable("offline_submissions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  hostArtistId: integer("host_artist_id").notNull(),
  // Which of the host's stations the submission waits for (migration
  // 0052). Null = the host's primary station, as before stations.
  stationId: integer("station_id"),
  trackId: integer("track_id").notNull(),
  submittedBy: text("submitted_by").notNull().default(""),
  // Same weekly coldest boost, waiting for an offline host's next show.
  isColdestBoost: integer("is_coldest_boost").notNull().default(0),
  status: text("status", { enum: ["pending", "queued"] }).notNull().default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const liveChatMessages = sqliteTable("live_chat_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: integer("session_id").notNull(),
  authorName: text("author_name").notNull().default(""),
  body: text("body").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Artist-to-artist direct messages: private one-on-one messages between
// two artist profiles. Only the two participants can ever read a thread —
// the founder gets no special access, and message content never rides the
// public platform payload (getPlatform). `readAt` stays null until the
// recipient opens the thread; unread counts are only ever returned to
// the recipient's own account.
export const directMessages = sqliteTable("direct_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  senderArtistId: integer("sender_artist_id").notNull(),
  recipientArtistId: integer("recipient_artist_id").notNull(),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  readAt: integer("read_at", { mode: "timestamp_ms" }),
});

// Artist Spotlight: one artist featured on the front page each week,
// picked by the founder — only profiles with a song uploaded qualify
// (enforced in setSpotlight). One current spotlight at a time: the row
// with clearedAt NULL is the current pick, scheduled or live; setting a
// new one or clearing stamps clearedAt on the old row, keeping past
// spotlights as history. Guests see it only once startsAt has passed.
export const artistSpotlights = sqliteTable("artist_spotlights", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  trackId: integer("track_id").notNull(),
  startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  clearedAt: integer("cleared_at", { mode: "timestamp_ms" }),
});

export const playlists = sqliteTable("playlists", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerName: text("owner_name").notNull().default(""),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const playlistTracks = sqliteTable("playlist_tracks", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  playlistId: integer("playlist_id").notNull(),
  trackId: integer("track_id").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const librarySaves = sqliteTable("library_saves", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  listenerName: text("listener_name").notNull().default(""),
  // Same owner key as tips — see tips.ownerKey.
  ownerKey: text("owner_key"),
  trackId: integer("track_id").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const listenerQueue = sqliteTable("listener_queue", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  listenerName: text("listener_name").notNull().default(""),
  // Same owner key as tips — see tips.ownerKey.
  ownerKey: text("owner_key"),
  trackId: integer("track_id").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const songRequests = sqliteTable("song_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  hostArtistId: integer("host_artist_id").notNull(),
  sessionId: integer("session_id"),
  trackId: integer("track_id"),
  requestedTitle: text("requested_title").notNull().default(""),
  requestedArtist: text("requested_artist").notNull().default(""),
  requesterName: text("requester_name").notNull().default(""),
  message: text("message").notNull().default(""),
  status: text("status", { enum: ["pending", "played", "dismissed"] })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const battles = sqliteTable("battles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  genre: text("genre").notNull(),
  championTrackId: integer("champion_track_id"),
  challengerTrackId: integer("challenger_track_id"),
  championVotes: integer("champion_votes").notNull().default(0),
  challengerVotes: integer("challenger_votes").notNull().default(0),
  round: integer("round").notNull().default(1),
  status: text("status", { enum: ["active", "waiting"] })
    .notNull()
    .default("waiting"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const battleVotes = sqliteTable("battle_votes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  battleId: integer("battle_id").notNull(),
  round: integer("round").notNull().default(1),
  trackId: integer("track_id").notNull(),
  voterName: text("voter_name").notNull().default(""),
  // Vote identity — no name is asked for anymore. `user:<accountId>` when
  // the voter is logged in, `anon:<per-browser id>` when not. Old rows were
  // backfilled as `name:<lower name>`.
  voterKey: text("voter_key").notNull().default(""),
  // Per-browser id captured on EVERY vote, signed in or not (White,
  // 2026-12-28: one vote per person, period). The one-vote rule matches
  // on this too, so signing out — or in — on the same browser can't buy
  // a second vote in a matchup. Rows from before this column carry ''.
  browserKey: text("browser_key").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Battle watchdog flags (White, 2026-12-28: "a watch dog to watch the
// battles"). voteBattle writes a row when it catches someone working
// around the rules — a repeat vote attempt in a matchup, or a vote that
// arrives with no human box ticked (only possible by hitting the action
// directly, never through the page). The founder reads them in the
// Battle Watchdog list on the Battles tab; the list also derives
// vote-burst rows from battle_votes itself. Flags never punish anyone
// on their own — they are the founder's eyes, his call what happens.
export const battleWatchdogFlags = sqliteTable("battle_watchdog_flags", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  battleId: integer("battle_id").notNull(),
  round: integer("round").notNull().default(1),
  kind: text("kind").notNull().default(""),
  voterKey: text("voter_key").notNull().default(""),
  browserKey: text("browser_key").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const battleResults = sqliteTable("battle_results", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  genre: text("genre").notNull(),
  winnerTrackId: integer("winner_track_id"),
  loserTrackId: integer("loser_track_id"),
  winnerTitle: text("winner_title").notNull().default(""),
  winnerArtistName: text("winner_artist_name").notNull().default(""),
  loserTitle: text("loser_title").notNull().default(""),
  loserArtistName: text("loser_artist_name").notNull().default(""),
  winnerVotes: integer("winner_votes").notNull().default(0),
  loserVotes: integer("loser_votes").notNull().default(0),
  // "win" = first to BATTLE_VOTE_GOAL votes took the matchup. "withdrawn" =
  // the matchup ended because a song was pulled out of the battle (see
  // removeFromBattle): never a win, never a crown — streaks and win counts
  // only count "win".
  outcome: text("outcome", { enum: ["win", "withdrawn"] }).notNull().default("win"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Crown Board record (White, 2026-12-20): one row per crowned winner,
// written in the same pass that decides the battle — battles rotate
// immediately, so past champions live here, never derived from live
// battle state. calledItNames snapshots the signed-in members who
// voted for the winner (their display names at crown time; guest votes
// carry no name and are never listed). The newest row also drives the
// winner's 24-hour spoils: the front-page latest-crown line and Auto
// DJ priority, both read against crownedAt at load time.
export const battleCrowns = sqliteTable("battle_crowns", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  battleResultId: integer("battle_result_id"),
  battleId: integer("battle_id").notNull(),
  genre: text("genre").notNull(),
  round: integer("round").notNull().default(1),
  winnerTrackId: integer("winner_track_id"),
  winnerArtistId: integer("winner_artist_id"),
  winnerTitle: text("winner_title").notNull().default(""),
  winnerArtistName: text("winner_artist_name").notNull().default(""),
  loserTrackId: integer("loser_track_id"),
  loserTitle: text("loser_title").notNull().default(""),
  loserArtistName: text("loser_artist_name").notNull().default(""),
  winnerVotes: integer("winner_votes").notNull().default(0),
  loserVotes: integer("loser_votes").notNull().default(0),
  calledItNames: text("called_it_names").notNull().default("[]"),
  crownedAt: integer("crowned_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Live presence: one row per listener currently tuned in to a live session.
// The client heartbeats while it's in the room; rows older than the presence
// window stop counting, and leaving the room deletes the row.
export const liveListeners = sqliteTable("live_listeners", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: integer("session_id").notNull(),
  listenerKey: text("listener_key").notNull(),
  lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const reports = sqliteTable("reports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  trackId: integer("track_id").notNull(),
  reporterName: text("reporter_name").notNull().default(""),
  reason: text("reason", { enum: ["copyright", "spam", "other"] })
    .notNull()
    .default("copyright"),
  details: text("details").notNull().default(""),
  status: text("status", { enum: ["pending", "removed", "dismissed"] })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Email + password accounts for artists and hosts. Browsing and listening
// stay open — an account is only needed for artist/host actions. One
// account owns at most one artist profile (artist_id); the profile's
// private stats are only ever sent to that account.
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  artistId: integer("artist_id"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Listener profiles (White, 2027-01-01): a listener can sign up
// for an account that carries a small profile of its own — a name,
// a profile photo and a bio, nothing more. The account is a plain
// users row whose artist_id stays null, so every artist gate on
// the platform (uploads, premium, shop, stations — all keyed on
// owning an artist profile) refuses a listener by construction.
// One profile per account (the unique index). The name is an
// identity like an artist's: listener signup refuses artist names
// and other accounts' names, and resolveListenerName reserves a
// listener's name for everyone else — so a signed-in listener acts
// under their own profile name everywhere a typed name used to go
// (house joins, house chat, track comments).
export const listeners = sqliteTable(
  "listeners",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull(),
    name: text("name").notNull(),
    avatarBlobKey: text("avatar_blob_key"),
    bio: text("bio").notNull().default(""),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("listeners_user_unique").on(table.userId)],
);

// Server-side sessions: the browser holds only a random token in an
// HttpOnly cookie; the token's sha256 is what's stored here, so a database
// leak never hands out live sessions. Expired rows are pruned on lookup.
export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Password reset tokens: the emailed link carries a random token; only
// its sha256 is stored here (same as sessions), so a database leak never
// hands out a usable reset link. One hour to live, single-use — usedAt
// is stamped when the password is reset, and asking for a new link
// stamps usedAt on every earlier unused token for that account, so only
// the newest link ever works.
export const passwordResetTokens = sqliteTable(
  "password_reset_tokens",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    usedAt: integer("used_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("password_reset_tokens_token_hash_unique").on(table.tokenHash)],
);

// Auto-translate cache (White's order, 2026-12-15): one row per message
// per target language, so chat/DM polling never re-asks a translation
// provider for the same message. `translated_body` NULL is a negative
// row — the message is already in the target language (or has nothing to
// translate) and the original shows untouched. `source_lang` records
// what the message was detected as; it is never sent for DMs the caller
// is not part of (see translateMessages).
export const messageTranslations = sqliteTable(
  "message_translations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", { enum: ["live_chat", "dm", "comment", "community"] }).notNull(),
    messageId: integer("message_id").notNull(),
    targetLang: text("target_lang").notNull(),
    sourceLang: text("source_lang"),
    translatedBody: text("translated_body"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("message_translations_unique_idx").on(table.kind, table.messageId, table.targetLang),
  ],
);

// The Community Room (White's order, 2026-12-15): one open chatroom for
// the whole platform, at the top of the Community tab. Guests read;
// signed-in artists post under their artist name (accountability).
// History persists. Deletion is soft (deleted_at) so moderation leaves
// a tombstone in the thread instead of a hole; the body is never sent
// again once deleted. Deleting your profile hard-deletes your messages
// (the ownership promise — nothing of yours stays behind).
export const communityMessages = sqliteTable("community_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  artistId: integer("artist_id").notNull(),
  body: text("body").notNull(),
  // Set when the post shares one of the artist's reels: the video is
  // the reel's own blob (never a second copy). Null on plain text
  // posts. When the reel is deleted the post is soft-deleted with it;
  // while the owner's Reel Shelf is lapsed the post reads as removed
  // and comes back with the shelf.
  reelId: integer("reel_id"),
  deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Comments on reels and uploaded photos (White, 2026-12-21): the
// words live in the media viewer, keyed by (target_type, target_key).
// Reel targets: target_key is the shelf reel's id as text, or
// "spot:<id>" for a premium spot reel (its own table). Photo targets:
// "artist:<artistId>:profile" (profile photo), "artist:<artistId>:banner"
// (the header banner, plain or pimp), "artist:<artistId>:tip" (the tip
// photo), "artist:<artistId>:decal:<n>" (the nth live pimp decal, in
// render order), "artist:<artistId>:photo:<photoId>" (a Photos-tab
// gallery picture), and "product:<productId>" (a shop listing image).
// Targets are validated against the real media on every read and
// write — see resolveMediaTarget in actions.ts. Signed-in artists
// only, same as every other comment on the site; deletes are hard
// deletes (the row goes, like track comments).
export const mediaComments = sqliteTable("media_comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  targetType: text("target_type", { enum: ["reel", "photo"] }).notNull(),
  targetKey: text("target_key").notNull(),
  authorArtistId: integer("author_artist_id").notNull(),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Reports on community messages — same founder Review queue as track
// reports, separate table because a message is not a track. 'removed'
// soft-deletes the message; 'dismissed' leaves it up.
export const communityReports = sqliteTable("community_reports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  messageId: integer("message_id").notNull(),
  reporterArtistId: integer("reporter_artist_id").notNull(),
  reporterName: text("reporter_name").notNull().default(""),
  reason: text("reason", { enum: ["harassment", "spam", "other"] })
    .notNull()
    .default("other"),
  details: text("details").notNull().default(""),
  status: text("status", { enum: ["pending", "removed", "dismissed"] })
    .notNull()
    .default("pending"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Per-artist read marker for the Community tab unread badge: messages
// after last_read_message_id (not your own, not deleted) are unread.
// No row yet = never visited = no badge (history is not "unread").
export const communityReads = sqliteTable(
  "community_reads",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    artistId: integer("artist_id").notNull(),
    lastReadMessageId: integer("last_read_message_id").notNull().default(0),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("community_reads_artist_unique").on(table.artistId)],
);

// Room presence: one row per browser currently polling the room (guest
// or artist). Rows older than the presence window stop counting.
export const communityPresence = sqliteTable(
  "community_presence",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    presenceKey: text("presence_key").notNull(),
    lastSeenAt: integer("last_seen_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("community_presence_key_unique").on(table.presenceKey)],
);

// The founder's pinned welcome at the top of the room. Single row
// (id = 1); no row = the built-in welcome shows. Only the founder edits.
export const communityPin = sqliteTable("community_pin", {
  id: integer("id").primaryKey(),
  body: text("body").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Fire / Cold song ratings (White, 2026-12-16): while a song plays,
// listeners tap FIRE or COLD. One rating per listener per song per
// week — week_key is that week's Monday in America/Chicago
// (YYYY-MM-DD) — and tapping the other side changes it. The unique
// index is the no-double-count guarantee, guest or signed in.
export const trackRatings = sqliteTable(
  "track_ratings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    trackId: integer("track_id").notNull(),
    rating: text("rating", { enum: ["fire", "cold"] }).notNull(),
    ownerKey: text("owner_key").notNull(),
    weekKey: text("week_key").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("track_ratings_track_owner_week_unique").on(table.trackId, table.ownerKey, table.weekKey),
  ],
);

// The weekly coldest song's 24-hour boost (White, 2026-12-16): when a
// week ends, its coldest-rated song is boosted free in ALL hosts'
// queues for 24 hours. One row per rated week (week_key = that
// week's Monday, America/Chicago) — the unique index makes the
// rollover determination run exactly once.
export const weeklyColdestBoosts = sqliteTable(
  "weekly_coldest_boosts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    weekKey: text("week_key").notNull(),
    trackId: integer("track_id").notNull(),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("weekly_coldest_boosts_week_unique").on(table.weekKey)],
);

// The weekly hottest song's badge (White, 2026-12-16): when a week
// ends, its hottest-rated song (most FIRE) earns the plain-text
// "HOTTEST OF THE WEEK" badge for the week that follows — on the song
// and on the artist's profile, no box. Rows are kept, so wins stack
// up as history in the trophy case. One row per rated week.
export const weeklyHottestWinners = sqliteTable(
  "weekly_hottest_winners",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    weekKey: text("week_key").notNull(),
    trackId: integer("track_id").notNull(),
    badgeStartsAt: integer("badge_starts_at", { mode: "timestamp_ms" }).notNull(),
    badgeEndsAt: integer("badge_ends_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("weekly_hottest_winners_week_unique").on(table.weekKey)],
);

// Tap-ins (White, 2026-12-30): one row per listener per Chicago day —
// a listener "taps in" once a day and the unique index on
// (owner_key, day) makes a second tap the same day a no-op. The
// founder alone sees the running total in the platform payload.
export const tapIns = sqliteTable(
  "tap_ins",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ownerKey: text("owner_key").notNull(),
    day: text("day").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [uniqueIndex("tap_ins_owner_day_unique").on(table.ownerKey, table.day)],
);

// My House members (White, 2027-01-01): one row per member of one
// host's house. A signed-in member carries their artist id AND
// their artist name; a listener member carries only the name they
// joined under (the listenerName pattern — listeners have no
// accounts). The unique indexes keep one membership per person per
// house on each identity leg. Membership money never appears here
// or anywhere on the site — it runs through the host's own link.
export const houseMembers = sqliteTable(
  "house_members",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    houseArtistId: integer("house_artist_id").notNull(),
    memberArtistId: integer("member_artist_id"),
    memberName: text("member_name").notNull().default(""),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("house_members_artist_unique").on(table.houseArtistId, table.memberArtistId),
    uniqueIndex("house_members_name_unique").on(table.houseArtistId, table.memberName),
  ],
);

// A house's own chatroom (White, 2027-01-01): only the host, the
// house's members and the founder can read or post — enforced in
// the getHouse / postHouseMessage actions; these rows never ride
// the public platform payload. authorArtistId is null for listener
// members, who post under their joined name.
export const houseMessages = sqliteTable("house_messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  houseArtistId: integer("house_artist_id").notNull(),
  authorArtistId: integer("author_artist_id"),
  authorName: text("author_name").notNull().default(""),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// The House Watchdog (White, 2027-01-01): any house-chat
// participant can flag a message for disrespect; the flag lands
// here and the founder reads them in the House Watchdog list in
// his own My House tab. Flags only — a flag never hides a message
// or punishes anyone on its own, same rule as the Battle Watchdog.
export const houseReports = sqliteTable("house_reports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  houseArtistId: integer("house_artist_id").notNull(),
  messageId: integer("message_id").notNull(),
  reporterName: text("reporter_name").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// House Blog posts (White, 2027-01-01): inside an open house the
// host keeps a blog — their own posts, on their own wall. Only the
// host writes posts; the house's members, the host and the founder
// read them (the houseAccess rule, enforced in getHouse). A post
// never rides the public platform payload.
export const housePosts = sqliteTable("house_posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  houseArtistId: integer("house_artist_id").notNull(),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Comments on House Blog posts: one row per comment. A signed-in
// commenter carries their artist id; a listener member carries
// only the name they joined the house under, same as house chat.
export const housePostComments = sqliteTable("house_post_comments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  postId: integer("post_id").notNull(),
  authorArtistId: integer("author_artist_id"),
  authorName: text("author_name").notNull().default(""),
  body: text("body").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Reactions on House Blog posts (White, 2027-01-01): love or
// dislike, one per person per post — tapping the same kind again
// takes it back, tapping the other kind switches it (the
// reactToTrack rule). The unique indexes keep one reaction per
// person per post on each identity leg, like house_members: a
// signed-in reactor carries their artist id, a listener member
// carries only their joined name.
export const housePostReactions = sqliteTable(
  "house_post_reactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    postId: integer("post_id").notNull(),
    reactorArtistId: integer("reactor_artist_id"),
    reactorName: text("reactor_name").notNull().default(""),
    kind: text("kind", { enum: ["love", "dislike"] }).notNull().default("love"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("house_post_reactions_artist_unique").on(table.postId, table.reactorArtistId),
    uniqueIndex("house_post_reactions_name_unique").on(table.postId, table.reactorName),
  ],
);
