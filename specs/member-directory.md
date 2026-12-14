# Members directory, profiles and contact requests

Design: the "ecohubsOS member directory and profiles" canvas (claude.ai artifact
`S3kEJFWw8HsuZ1poLpZTqa`, three rounds of feedback, December 2026). The canvas
decides layout and on-screen copy. This spec overrides it where they differ.

Members can find each other, read each other's profiles and choose how others
may reach them. There is no messaging inside ecohubsOS: a member either shares
contact details (email, Discord, WhatsApp, Telegram) or doesn't.

## Ground rules

- Contact details are decided on the server and never sent to a browser that
  may not see them. Pages compute visibility in `+page.server.ts`; the browser
  never filters.
- Contact is one setting per member: `nobody` (the default), `request`
  (members who ask first) or `all` (all members).
- A member can ask the same person at most three times, whatever the answers
  were. Limits are counted in the database, inside the same transaction as the
  write, because `rateLimit.ts` is per process and Passenger may run several.
- Migrations are hand-written and applied by hand before merge.

## 1. Data

`drizzle/0006_member_profiles.sql`, same style as 0002–0005 (header comment,
`BEGIN`/`COMMIT`, apply with `sqlite3 -bail`, not in `_journal.json`). Mirrored
in `schema.ts` and in the fixture DDL plus `FIXTURE_TABLES`.

New `user` columns:

| column              | type                           | notes                                                |
| ------------------- | ------------------------------ | ---------------------------------------------------- |
| `why_joined`        | text                           | prefilled from the application's `motivation`        |
| `time_per_week`     | text                           | one of 5 fixed ids                                   |
| `experience_areas`  | text                           | JSON array of the 11 fixed area ids                  |
| `experience_custom` | text                           | JSON array, up to 10 tags of up to 24 characters     |
| `hoping_to_learn`   | text                           |                                                      |
| `profile_values`    | text                           | JSON array, up to 3 of the application's 14 values   |
| `projects`          | text                           | JSON array, up to 5 `{title, description ≤200, url}` |
| `contact_mode`      | text NOT NULL default `nobody` | `nobody` \| `request` \| `all`                       |
| `contact_email`     | text                           | NULL means the account email                         |
| `discord_username`  | text                           |                                                      |
| `whatsapp`          | text                           |                                                      |
| `telegram`          | text                           |                                                      |

`languages` stays the existing comma-separated text. The tag editor splits on
commas and joins with ", ", so onboarding, the admin views and the public
endpoint keep working unchanged.

New table `contact_requests`: `id`, `requester_id`, `receiver_id` (both FK to
`user`, cascade), `note` (required, ≤600), `status`
(`open|accepted|declined|withdrawn|expired|revoked`), `created_at`,
`answered_at`. Indexes on `(receiver_id, status)` and
`(requester_id, created_at)`, and a partial unique index allowing one `open`
request per (requester, receiver).

Expiry after 30 days is written lazily. Every request operation first runs, in
the same transaction, `UPDATE … SET status='expired' WHERE status='open' AND
created_at < now − 30 days`. Without it the unique index would block a new
request after an old one lapsed. No cron.

## 2. Shared rules (pure, tested)

`$lib/contact.ts`, isomorphic like `$lib/policy.ts` (no DB, no env):

- `canSeeContact(viewer, owner, { accepted })`: the owner always sees their own.
  `all`: any listed viewer. `request`: only with an `accepted` row. `nobody`:
  nobody, including people accepted earlier (they see the details again if the
  owner returns to `request`). No steward or admin override.
- `canRequest(...)`: not self, owner listed with `contact_mode = 'request'`, no
  open request, fewer than 3 requests ever sent to that person (every status
  counts, withdrawn too, or send-withdraw-send would spam their inbox), and
  fewer than 10 sent by the requester in the last 24 hours.
- Transitions: open → accepted/declined (receiver), open → withdrawn
  (requester), accepted → revoked (receiver, "Stop sharing"; the requester is
  not told).

"Listed" means `membership_status = 'active'` and `onboarding_completed_at IS
NOT NULL`. Trial members are listed and tagged Trial.

`$lib/profile-options.ts` holds the fixed options and maps application answers
onto them: the application's 12 `experienceAreas` labels onto the 11 area ids
("Other" plus `experienceAreasOther` become custom tags), `timeAvailability`
("1–3 hours") onto the time options ("1–3 hours a week").

## 3. Profile editor (`/profile`)

Three tabs, Profile / Projects / Contact, each saved on its own, with the side
panel "What members see" and a link to `/members/{own id}`. Replaces
`MyProfile.svelte`.

`PATCH /api/profile` becomes a field table (name → validator) in
`$lib/server/profile-fields.ts`. Server validation:

- project URLs parse as `http:`/`https:`
- `contact_email` uses the existing email regex
- WhatsApp: digits with an optional leading +, 8–15 digits
- Telegram: `^[A-Za-z0-9_]{5,32}$`, a leading @ is stripped
- Discord username: Discord's own rules (2–32 characters, lowercase letters,
  digits, `_` and `.`, no `..`)
- fixed-option fields reject anything not on the list
- all lengths capped

One server helper reads the member's application for prefills (it replaces the
approved-application defaults in `GET /api/profile` and the latest-application
read in `/api/profile/application-prefill`). `motivation` prefills **Why I
joined**, no longer Bio. Prefills carry a "From your application" tag and are
saved only when the member saves.

Discord username: the OAuth callback stores `discordUser.username`. Members
linked earlier get it lazily: when the Contact tab loads and the member has a
`discord_user_id` but no username, one `GET /users/{id}` with the bot token
fills it in.

Photo: explicit Upload / Change / Remove on the existing avatar API.

## 4. Directory and profile pages

- `/members` (sidebar "Members", id `directory`, capability `members.view`,
  trial and up, active) and `/members/[id]`. The admin page keeps id `members`
  and is renamed "Manage members".
- Both pages compute everything in `+page.server.ts`. Contact values go into
  page data only when `canSeeContact` allows it. The directory payload holds
  no contact values, only a label for how a member can be reached.
- Search is client-side over the loaded list: name, location, languages,
  areas, custom tags, projects.
- An unlisted, standby, exited or unknown id renders one "This profile isn't
  available" page with status 404.
- Channel links are built on the server: `mailto:`, `https://wa.me/<digits>`,
  `https://t.me/<name>`. Discord is a username to copy. Project links get
  `rel="noopener noreferrer nofollow ugc"` and `target="_blank"`. All member
  text is plain text, never `{@html}`.
- Level / XP / ECO from the Offcoin snapshot; hidden when
  `offcoin_synced_at` is null.

## 5. Contact requests

- `/api/contact-requests` (create) and `/api/contact-requests/[id]` (withdraw,
  accept, decline, revoke). Each runs the pure rules plus the DB checks in one
  transaction and answers 403/409 with a plain message.
- Home: an incoming open request is a `contact` todo under "Waiting on you"
  with Accept / Decline inline. Open requests are hidden from Home while the
  receiver's mode isn't `request`; their status doesn't change.
- Emails through `sendEmail`. The receiver gets the requester's name, the note
  and a link to Home. The requester is emailed only on accept, with a link to
  the profile and no contact details. Links use `VITE_PUBLIC_APP_URL` with the
  os.ecohubs.community fallback. All member text is HTML-escaped with a shared
  `escapeHtml`. A failed send is logged and doesn't fail the request. Notes are
  never logged.
- On exit: `contact_mode = 'nobody'`, contact fields cleared, and the member's
  open and accepted requests in both directions closed (`withdrawn` /
  `revoked`).

## Not in this change

- Messaging inside ecohubsOS, per-channel audiences, Signal, a contact note.
- A backfill job for Discord usernames (filled lazily instead).
