# Changelog

This project follows **Semantic Versioning**: version numbers look like `MAJOR.MINOR.PATCH` (e.g. `1.1.0`), and go up according to this rule:

- **MAJOR** (first number) goes up for a change that breaks compatibility with the previous version (e.g. the database structure changes and old rooms stop working).
- **MINOR** (middle number) goes up when a new feature is added without breaking anything that already worked.
- **PATCH** (last number) goes up when only a bug is fixed, with no new feature.

The current version number lives in `common.js` (the `APP_VERSION` variable) and is shown in the corner of the site, next to the "Course Together" name.

## [5.2.1] - unreleased (branch `feature/subscriptions`)

Includes 4.12.2 from `main`.

## [5.2.0] - unreleased (branch `feature/subscriptions`)

### Added
- E-mail verification (server side): `send-code` Edge Function sends a 6-digit code through Gmail SMTP. Gmail dot and +tag spellings count as one address for the trial.

### Database
- `supabase/migrations/20261226500000_email_verification.sql` (already applied to production; adds two tables only).

## [5.1.0] - unreleased (branch `feature/subscriptions`)

### Added
- Three-day trial (database only): once per user, verified e-mail and group. Existing groups get no extra free period.

### Database
- `supabase/migrations/20261227000100_trials.sql` (with the 5.0.0 one; not on production yet).

## [5.0.0] - unreleased (branch `feature/subscriptions`)

### Breaking
- Synced playback and invitations now need a group subscription (Duo, Trio or Squad).

### Added (stage 1, database only)
- Group owner with transfer and automatic fallback, plans, subscriptions, access checks on playback channels, and a protected table for video links.

### Database
- `supabase/migrations/20261227000000_subscriptions_core.sql`. Do not run it on production yet: the pages that use it are not built.

## [4.12.2]

### Fixed
- Works on hosts that serve `page.html` as `/page` (Cloudflare Pages): the offline cache no longer stores redirected responses, and signing in returns to the page you came from.

## [4.12.1]

### Fixed
- The group dashboard page shows a loading animation instead of an empty page while the group is being fetched.

## [4.12.0]

### Changed
- The site is now called "Course Together" (header, page titles, installed app name, accessibility labels, README and code comments).
- Internal identifiers (repository name and URL, `localStorage` keys, the login address domain) are unchanged, so links, logins and saved data keep working.

## [4.11.1]

### Fixed
- The page no longer jumps sideways when switching between short and scrollable sections (the scrollbar space is now reserved, except on the watch page).

## [4.11.0]

### Changed
- "Time spent" goals are now 20 minutes a day, 2 hours a week and 8 hours a month.
- "This month" (calendar month, Tehran time) replaces "Last week".
- The daily and weekly goal achievements use the new goals.

### Database
- Run `supabase/migrations/20261226000000_new_time_goals.sql` so the achievements match the new goals.

## [4.10.0]

### Added
- New course "Python Requests" (7 episodes).
- New course "JavaScript", marked as coming soon.

### Database
- Run `supabase/achievement_catalog.sql` again so the new episodes count toward achievements.

## [4.9.0]

### Changed
- Home page: "Time spent" is now a compact strip at the bottom of the Up next card (progress bars instead of the three rings). Tracking and database are unchanged.

## [4.8.0]

### Added
- Picture editor for profile and group pictures: crop (1:1, 4:3, 16:9, free), zoom, drag, rotate, flip, brightness/contrast/saturation and a live preview. Nothing is uploaded until "Save changes".

### Changed
- Uploaded pictures are now up to 512 px (was 256 px). No database change.

## [4.7.0]

### Added
- Seven achievements for the daily (30 min) and weekly (3 h) watching goals, including streaks. Past history counts.

### Database
- Run `supabase/migrations/20261225000000_time_goal_achievements.sql` after the 4.6.0 one.

## [4.6.0]

### Added
- "Time spent" card on the home page: the group's watching time today, this week and last week (Monday to Sunday, Tehran time) against goals of 30 minutes a day and 3 hours a week.
- The last seconds are sent when the watch page is closed (best effort).

### Database
- Run `supabase/migrations/20261224000000_time_spent.sql` (additive: table `watch_log`, a trigger on `watch_time`, function `time_spent()`).

## [4.5.1]

### Fixed
- Watching time stayed empty for progress imported from before 4.0, because those rows have no episode length. The group dashboard now reads missing lengths from the videos and saves them once.

### Manual (optional)
- `supabase/manual/credit_imported_watch_time.sql` credits imported, completed episodes as watch time for two members, so hour and teamwork achievements count them. No schema changes.

## [4.5.0]

### Changed
- Redesigned achievements: summary with overall progress and per-rarity counts (tap to filter), "Almost there" (three closest), All / Unlocked / Locked switch, compact two-column rows per category, hexagon medals (also in the showcase, toast and reveal). Hidden secrets share one row. The separate "Recently unlocked" block moved off this tab (still on Overview). No database changes.

## [4.4.0]

### Added
- Secret achievements: shown as "???" until unlocked. Their rules live in a private SQL file that is not in this repository.
- Achievement showcase (up to three, shared by the group, saved with `set_showcase`), live for every member.
- Perfect Course, one per course: every episode verified by a member's own watch time, at least two members, each with a part.
- Full-screen reveal for secret and Perfect Course unlocks.

### Migration
- Run `supabase/migrations/20261223000000_advanced_achievements.sql`, then the private secrets file. Additive.

## [4.3.0]

### Added
- Group achievements: 22 badges in 5 rarities, an Achievements tab on the group page, unlock notifications (seen state per member). Unlocks are decided by the database from server-timed watching. Run `supabase/migrations/20261222000000_achievements.sql`, then `supabase/achievement_catalog.sql`.

## [4.2.0]

Groups hold up to four people. **Run `supabase/migrations/20261221000000_four_member_groups.sql`** in the SQL Editor; until then the database still refuses a third member.

### Added
- Four-person groups: one invitation code works until the group is full; a full group answers "already full". Existing pairs get a new code from the migration.
- Late joiners and refreshed pages ask the others for the current time, play state and speed. If autoplay is blocked, pressing play re-syncs.
- The watch page shows how many are there (for example 3/4); the dashboard shows every member's presence and free seats.

### Fixed
- Buffering is tracked per person, so playback resumes only when nobody is still loading.
- A remote seek is no longer echoed back to the others.
- Leaving a group replaces the open invitation code.

## [4.1.0]

New feature, nothing breaks. Needs one more SQL file (`supabase/migrations/20261220000000_group_dashboard.sql`, see README step 2). Until it is run, the group page still works (header, statistics, courses, invitation, leaving) and says that name/pictures/notes/activity need the update.

### Added
- **Group dashboard** (`group.html`, `group.js`, `group.css`): header with group name, group picture, both members (pictures, which one is you, creation date, and a live "Online / Watching …" marker from the existing realtime lobby, shown only while your friend really has the site open), a **Continue to courses** button, and tabs: Overview, Courses, Activity, Notes, Settings (`#overview`, `#courses`, … in the address).
- **Statistics** worked out in the browser from the group's own `group_course_progress` rows: group progress, courses started, completed episodes (99.5% or more, like the home page), active courses, and watching time (progress × episode length, only for episodes whose length is known; the card says so). With no data you get an empty state, never made-up numbers.
- **Courses tab:** logo, progress, completed episodes, last activity and **Continue watching** for every started course (same progress data, no per-group course records).
- **Activity feed** (`group_activity`): started/finished an episode, joined/left, group created/renamed, note added. Rows are written **only by database triggers**, so they can't be faked or edited from the browser; nothing is back-filled for the time before this version.
- **Shared notes** (`group_notes`): title, content, author, created/updated times. Everyone in the group reads all notes; you edit and delete only your own.
- **Settings:** rename the group, group picture, your own picture, members, invitation (copy, **regenerate**, **revoke**, create new after revoking) and **Leave group** with a confirmation that explains what happens to the shared data.
- **Pictures** live in a **private** Storage bucket `avatars` (1 MB, PNG/JPEG/WebP); the browser shrinks them to 256 px first and shows them through short-lived signed links. A person's picture is readable by their group only; a group picture by its members only.
- Live updates of progress, activity and notes while the page is open (Realtime `postgres_changes`, limited to your group by RLS).
- Loading skeletons, empty states, and friendly messages for "can't reach the service" and "session expired"; raw database errors are never shown.

### Changed
- Saving progress now also stores the episode's length (`duration_seconds`; the `room.html` player passes `player.duration`). If the column doesn't exist yet the save is retried without it, so progress is never lost.
- `sw.js` caches `group.js` and `group.css`.

### Migration
- `20261220000000_group_dashboard.sql` is additive: new columns (`profiles.avatar_path`, `watch_groups.name/avatar_path`, `group_course_progress.duration_seconds`), tables `group_activity` and `group_notes`, functions `group_dashboard`, `rename_group`, `set_my_avatar`, `set_group_avatar`, `regenerate_invitation`, `revoke_invitation`, the `avatars` bucket and its policies, all with row level security. Group size is still capped at two by the existing trigger; regenerate/revoke only work while a seat is free.
- Tests: `supabase/tests/dashboard_test.py` (77 database checks: isolation, notes, activity, invitations, pictures) and the extended `tests/frontend-smoke.test.js`.

## [4.0.0]

**Breaking:** the site now needs an account and a group. Progress and chat are stored per group in new tables, so the old shared `progress` / `messages` data is no longer shown (it is kept, see Migration). Needs the new SQL in `supabase/migrations/` and two dashboard settings (see README, "Accounts and groups").

### Added
- **Accounts:** register / log in on `auth.html` with a username + password. Usernames are 3–20 letters, numbers or underscores and unique ignoring case. Supabase Auth stores the (hashed) password; the username is mapped to a fixed, never-emailed login address (`<lowercase username>@AUTH_EMAIL_DOMAIN`, set in `supabase-config.js`), so no Edge Function and no secret key is needed. Sessions are kept in the browser and renewed automatically; log out from `group.html`.
- **Two-person groups** (`group.html`): create a group to get an 8-character invitation code, or join with a code. A user is in at most one group; a group has at most two members; each code works once. Membership lives in the database (`group_members`), so both people land in their group again on every login. The page shows both usernames, the code while a seat is free (with Copy), and **Leave group** (with confirmation; when the last member leaves, the group and its data are deleted).
- **Group-scoped data:** progress (`group_course_progress`, primary key `group_id + video_id`) and chat (`chat_messages`, with `group_id` and the sender's user id) are private to the group. Progress only ever moves forward on the server, so a stale tab cannot lower what the friend reached.
- **Live progress:** the home page follows progress changes of your group (Realtime `postgres_changes`, restricted by RLS) without a refresh.
- **Security (database level):** row level security on every new table; membership changes only through `SECURITY DEFINER` functions (`create_group`, `join_group`, `leave_group`, `my_group_info`); a trigger refuses a third member even for direct inserts; concurrent joins are serialized with row locks; the displayed chat name comes from the profile, not from the client; messages cannot be edited or deleted by clients (edits/deletes stay `[edit]`/`[del]` messages).
- **Private realtime channels:** playback sync, presence, chat broadcast, reactions and the lobby now use `private` channels named `g:<group id>:e:<episode>` / `g:<group id>:lobby`, authorized by RLS policies on `realtime.messages`. Another group on the same episode is on a different channel and cannot join this one.
- `supabase/migrations/` (backup of the old tables, then the new schema), `supabase/manual/` (lock the old tables at merge time; optional import of old progress into one group), `supabase/tests/` (database security tests), `tests/` (browser smoke test).

### Changed
- The name field is gone: your username is your name. The home page header shows it as a pill that opens the group page.
- `index.html` and `room.html` send you to `auth.html` (not signed in) or `group.html` (no group yet). If the service can't be reached, a signed-in device keeps working from a saved copy of the account (browse and watch alone, with the usual notices).
- Progress saved on the device while the service is down is now kept per group (`watchtogether_pending_progress:<group id>`).
- `sw.js` also caches `auth.html` and `group.html`.

### Migration
- `20261219000000_backup_legacy_tables.sql` copies `progress` and `messages` into `backup_progress_20261219` / `backup_messages_20261219` (not readable through the API). Nothing is deleted or changed.
- `20261219000100_groups_and_auth.sql` only adds new objects, so the live `main` site keeps working until the merge.
- At merge time run `supabase/manual/lock_legacy_tables.sql` (closes the old open tables; data stays) and turn off "Allow public access" in Realtime settings.
- Old progress can optionally be copied into one group with `supabase/manual/import_legacy_progress_into_group.sql`; old chat with `supabase/manual/import_legacy_chat_into_group.sql` (you list which old sender is which username; edits, deletes and reactions are re-pointed to the new ids; running it twice adds nothing).

## [3.17.0]

### Added
- **Progress is kept offline:** when saving progress fails (Supabase unreachable, blocked, timed out or its library didn't load), the value is now kept in `localStorage` (`watchtogether_pending_progress`) instead of being lost. The home page and the room use it as the starting point while the service is down. As soon as the service answers (next home/room load, the browser's `online` event, or the next successful save) the saved values are sent. If the service already has a newer value for a video (e.g. your friend kept watching), that one wins and the local value is dropped. Saving progress now also has the same request timeout as loading it, so a silently dropped request no longer hangs.

## [3.16.0]

### Added
- **Edit and delete your own messages:** hover one of your chat messages and press **Edit** (the text goes back into the box, Esc or ✕ cancels) or **Delete** (press twice to confirm). An edited message shows "(edited)"; a deleted one turns into a quiet "This message was deleted" for both of you. Only the author can edit or delete a message. GIFs can be deleted but not edited; bookmarks can't be edited or deleted here.
- **Reactions on messages:** hover a message and press 😊 to pick 👍 ❤️ 😂 😮 🔥 💡. The reactions show as small chips under the message (yours is highlighted); click a chip to add or remove your own. One reaction per person per message.
- **Unread count and sound:** while the tab is in the background, new messages from your friend put a count in the tab title (`(2) …`) and play a short soft sound. A 🔔 / 🔕 button in the chat header turns the sound off (remembered in this browser only, `localStorage` key `watchtogether_chat_sound`).
- No database change: edits, deletes and reactions are saved as normal chat messages (`[edit]<key>\n<text>`, `[del]<key>`, `[react]<key>|<emoji>`), like replies and bookmarks. `<key>` is `<sender id>@<time in ms>`.

### Changed
- Chat messages are now stored with the sender's own timestamp (`created_at`) instead of the server's, and live messages carry `sender_id`, so every message has a stable key.

## [3.15.0]

### Added
- **What's new panel (home page):** a new **What's new** button in the top bar (next to the name field) opens a side panel (a bottom sheet on phones) with the release history. The newest release is shown open as a highlight card with its changes labelled New / Improved / Fixed; older releases are a compact timeline grouped by month, each with a relative time ("4 days ago", the exact date on hover) that opens to show its changes. The timeline dot is bigger for major and minor releases than for fixes. Only the 10 newest are listed at first, with a "Show older versions" button.
- **New-update dot:** a softly pulsing amber dot on the button shows when there is a release you haven't opened yet; the "New" tags inside the panel mark every release since the last one you saw. The last seen version is kept in this browser only (`localStorage`, key `watchtogether_seen_release`), so there is no database change.
- **Easy to maintain:** the release notes live in a new file, `releases.js` (newest first, plain-language text; the way to add one is explained at the top of the file). The panel code is in `whatsnew.js`. A console warning appears if the newest entry in `releases.js` doesn't match `APP_VERSION`.
- Accessible: it is a real modal dialog (Esc, click outside, focus is kept inside and returned to the button), the rows are buttons with `aria-expanded`, and animations are skipped when reduced motion is on. On phones the sheet can be dragged down to close.
- Only releases with a known date are listed (2.6.0 and newer, dates taken from the repository's history); older versions stay in this file, and the panel links to it.

### Changed
- On very narrow screens (480 px and below) the small version label next to the name is hidden on the home page to make room for the new button (the version is shown at the top of the panel, and on the watch page).
- `index.html` now loads `releases.js` and `whatsnew.js`, and `sw.js` caches them.

## [3.14.0]

### Added
- **Typing indicator:** while your friend is typing in the chat you see "Ali is typing…" with three small dots under the messages. It disappears when they send, clear the box or stop for a few seconds. It is a tiny realtime message (throttled to one every ~2.5 s); nothing is stored.
- **Replies:** hover a chat message and click **Reply** (always visible on touch screens). The reply bar above the box shows what you are answering (Esc or ✕ cancels). The sent message shows the quoted text on top; click the quote to scroll to the original (a short highlight shows it). Replies are saved as normal chat messages that start with `[re]`, so no database change is needed; older clients just see that text.
- **Clickable times in chat:** a time written in a message (like `1:15` or `1:02:30`) becomes a button that jumps the video to that moment (and your friend's video follows, as with any seek). Times longer than the video are left as plain text.

## [3.13.0]

### Added
- **Bookmarks:** a new bookmark button in the player (or press **B**) opens a small panel where either of you can save the current moment with an optional note (e.g. "important part"). The panel lists every bookmark for the episode, sorted by time, with the name of who made it; click one to jump straight to that moment. Bookmarks also appear in the chat as a clickable time chip, and a short bubble shows over the video. They are stored as normal chat messages (body starts with `[mark]`), so no database change is needed. If Supabase can't be reached, a bookmark you add still shows in your own panel for this visit.
- **Picture-in-picture:** a new button next to Fullscreen (or press **P**) pops the video out into a small floating window so you can keep watching while you code. Play/pause in that window is still shared with your friend. The button is hidden in browsers that don't support it.

## [3.12.0]

### Added
- Each course page now shows a small "Source: Codeyad" chip under the course title; the name is a link that opens the source website in a new tab. It is set per course with an optional `source: { name, url }` field in `videos.js` (courses without it show nothing). Python, Git and ChatGPT now point to https://codeyad.com/. No database change is needed.

## [3.11.0]

### Added
- You can now send GIFs in the chat. Click the chat box, press **Win + .** (Windows emoji panel), open the GIF tab and pick one: it is sent as a picture that both of you see in the chat (the video shows "sent a GIF"). Copying a GIF or a GIF link (Tenor/Giphy or ending in `.gif`) and pasting it into the chat box works too. GIFs pasted as a file are limited to 140 KB; bigger ones show a notice. No database change is needed.

## [3.10.1]

### Fixed
- The "Together" name and the two lamps in the top-left corner are now a link to the home page, on both the home page and the watch page. Click it from inside a room to jump straight back to the home page.

## [3.10.0]

### Added
- The site can now be installed as an app (Chrome/Edge: "Install" in the address bar or menu; Android: "Add to Home screen" / "Install app"). It gets its own icon and opens in its own window without the browser bars. New files: `manifest.webmanifest`, `sw.js` and three app icons in `assets/`.
- The site's files (pages, styles, scripts, logos and the Supabase library) are now kept in a cache by a service worker. When the network is slow (more than 3 seconds) or down, the saved copy is used, so the site still opens. When the network works you always get the newest files. The cache is named after `APP_VERSION`, so each release replaces the old one.
- Not changed: the videos still need the internet (they are streamed from their own links), and chat, sync, progress and "friend is online" still need Supabase (a VPN in Iran), as before.

## [3.9.0]

### Added
- On the home page, a teal pill under the greeting now shows when your friend is on the site: "Ali is online" while they browse, or "Ali is watching 42 · Training (Part 3)" with a **Join** button that takes you straight to that episode. It appears only while they have the site open and disappears when they leave. This uses a new shared realtime "lobby" channel (every page you open joins it); nothing is stored in the database, and nothing changes if the realtime service can't be reached (the pill just never shows).

## [3.8.0]

### Added
- Keyboard shortcuts on the watch page: Space plays/pauses, ← / → go back / forward 5 seconds, F toggles fullscreen and M mutes. They are ignored while you type in the chat box. Play, pause and seeking from the keyboard are shared with your friend exactly like clicking the player. The player buttons' tooltips now mention their key.

## [3.7.0]

### Added
- Playback speed on the watch page: a speed button in the player controls (next to the volume) opens a small menu with 0.75x, 1x, 1.25x, 1.5x, 1.75x and 2x. The speed is shared with your friend, so you both stay in sync: when one of you changes it, the other one's player changes too (and a friend who joins later picks it up on your next play, pause or seek). Every episode starts at 1x.
- Search across all episodes on the home page: a search box next to the "Courses" title looks through every episode of every course at once (by number, title, course or section name; several words must all match). Results show the course and section, plus the progress of each episode; clicking a result opens its section with that episode selected, and Enter opens the first result. Esc or clearing the box brings the courses back. The existing search inside a section is unchanged.

## [3.6.0]

### Added
- Python → Beginner episodes 3 to 37 (35 episodes, from "Working with VS Code and a few important points" through to "Python While Loop (Part 2)"), with their video links taken from the course document. Titles are written as in the document, with the number added in front (e.g. "3 - ...") like the other episodes. Every episode keeps the id pattern `py-<number>`. The Python Beginner section is now complete (107 of 107 episodes).

## [3.5.2]

### Fixed
- After coming back from an episode, the address bar kept `?video=...` even after you went back to the Home page, so refreshing the site jumped straight into that episode's section again. The link part is now removed from the address once the page has used it, so a refresh always shows the page you are looking at (Home stays Home).

## [3.5.1]

### Fixed
- The chat message box showed a small scrollbar with up/down arrows on its right side. The placeholder text was too long for the box, wrapped to a second line and made the box scrollable. The placeholder is now short ("Type a message…", with the Enter / Shift+Enter hint as a tooltip), and the scrollbar only appears when the typed text grows past the maximum height of the box.

## [3.5.0]

### Added
- Three new quick reactions in the watch page player: 🔥, 💡 and 💀 (next to 👍 😂 ❤️ 😮). They float over the video for both viewers, like the existing reactions.

## [3.4.0]

### Added
- Python → Beginner episodes 70 to 107 (38 episodes, from "The Protection Bill and Programming" through to "End of the Beginner section and start of the advanced section"), with their video links taken from the course document. Titles are written as in the document, with the number added in front (e.g. "70 - ...") like the earlier episodes. Every episode keeps the id pattern `py-<number>`.

## [3.3.1]

### Fixed
- At the bottom of the home page (when the page is taller than the screen) the background changed to a different shade with a visible edge. The background gradient was being sized to the window and repeated down the page. It is now drawn once and fixed to the window, so the background stays one smooth, even colour no matter how tall the page gets, including after more courses are added.

## [3.3.0]

### Added
- The HTML and CSS courses, with their logos, shown in a "Coming soon" state: they appear on the home page with a dashed card and a "Coming soon" tag, can't be opened, and don't count towards the overall progress yet.
- A `comingSoon: true` option for courses in `videos.js` (documented at the top of the file) for any course whose lessons aren't ready. Remove that line and add sections to switch the course on.

## [3.2.1]

### Fixed
- If the database/realtime service (Supabase) couldn't be reached, the home page stayed on "Loading your progress…" forever and the courses never appeared, because the request had no time limit (some connections silently drop requests instead of refusing them) and a failure to load the Supabase library crashed the page. Requests now give up after 4 seconds, the home page shows everything with progress at 0% plus a short notice explaining why, and a library that fails to load no longer breaks the page.
- The same for the watch page: if Supabase can't be reached, the video and all player controls still work (you just watch alone) and a status message explains that live sync and chat are unavailable. Sync reconnects by itself when the service comes back.

## [3.2.0]

### Added
- A site icon (favicon): the two glowing lamps from the logo, amber and teal, on the site's dark navy. It is provided as an SVG (sharp at any size), an ICO for older browsers, and a 180px icon for adding the site to a phone's home screen. The browser's address bar colour on phones now matches the site's background.

## [3.1.0]

### Added
- The ChatGPT course, with its logo: two sections ("An Initial Introduction to ChatGPT" with 9 episodes and "Advanced Prompt Engineering Skills" with 2 episodes), taken from the course document. The logo was recoloured to the site's light text colour so it stays visible on the dark theme.

## [3.0.0]

### Changed
- The site is no longer just for Python. Content is now organised as **Course → Section → Episode** (e.g. Python → Beginner → 1 - Installing Python). The home page shows one box per course with its logo on the left and a progress ring on the right; clicking a course shows its sections, and clicking a section shows its episodes. "Back" buttons on each level take you one step up, and "Back to episodes" in the watch room returns you to the section you were in.
- **`videos.js` has a new format** (this is why this is a major version): it now holds a nested `COURSES` list instead of a flat list with a `section` field on every episode. Every existing episode keeps its `id`, so watch progress and chat history are untouched. The comment at the top of the file explains how to add an episode, a section or a course.
- Previous/Next in the watch room now walk through the episodes of the same course (across its sections) and never jump into a different course.
- Under the title, the watch room now shows "Course · Section" instead of "Episode X of Y".

### Added
- The Git course, with all 12 episodes organised into its four sections as listed in the course document, plus the Python and Git logos (in the new `assets` folder). A course without a logo shows its first letter instead.
- A friendly console warning if the same episode or section id is used twice in `videos.js`.

## [2.7.0]

### Changed
- The watch page now shares the home page's look: the same soft amber/teal glow in the background, a rounded video box with a deeper shadow, a glass-style chat sidebar (with a live dot, softer message bubbles, and a pill-shaped send button), pill-shaped header buttons, and a gentle fade-in on load. The episode number now sits in the same amber tile used on the home page, with the rest of the title next to it.

### Fixed
- The home page showed a vertical scrollbar with empty space at the bottom even when everything fit on screen. The extra bottom space (reserved for the "Start watching" bar) is now only added inside a section's episode list, where that bar actually appears.

## [2.6.0]

### Changed
- Watch page: the whole page now fits the screen with no vertical scrolling. "Copy episode link" and "Back to episodes" moved up into a compact header next to the title and who's watching. The video box now fills all the remaining height and width, and the chat sidebar is exactly the same height as the video box. Status messages ("Your friend paused", buffering notices) now appear as a small pill on top of the video and fade away on their own.
- "Back to episodes" now returns you to the section's episode list with the episode you were watching already selected.
- Home page fully redesigned: a big welcome with an animated pair of lamps, a "Continue watching" card that takes you to your next episode in one click, live stats (episodes finished, % of the course, episodes to go), and large section cards with animated progress rings. Opening a section shows its episodes as cards (number, title, progress bar), with search, and a "Start watching" bar once you pick one (double-clicking an episode starts it right away). Your name moved to a small field in the top corner; if it's empty when you press start, the field shakes and asks for it.
- Episodes whose titles don't start with a number (e.g. in the Git section) now show their position in the section on their card instead of a bullet.

## [2.5.0]

### Changed
- Redesigned the watch page into a Twitch/Kick-style layout: the video now sits on the left and is as large as the screen allows (it scales with the window, up to the full available height), while the chat moves to a full-height sidebar on the right. The title, who's watching, status, and episode-link buttons sit around the video. On narrower screens the chat drops below the video.

## [2.4.0]

### Added / Fixed
- Fixed the two of you drifting out of sync when one person's video buffers/stalls due to a slow connection. Previously the stalled side would silently fall behind and only catch up with a jarring jump once the other person did something (even just pausing). Now, the moment either side's playback stalls, it tells the other to pause and wait; once the stalled side recovers, both resume together automatically — avoiding the big catch-up jump and the confusing multi-second freeze.

## [2.3.0]

### Added
- A fully custom video player, replacing the browser's built-in controls entirely: hand-built play/pause, a draggable seek bar, volume with mute, and fullscreen — all styled to match the site. Previous/Next episode buttons and the emoji reactions now live directly in the player's control bar instead of being separate rows. Controls fade out automatically while playing and idle, and show again on movement or when paused.
- Chat messages — yours and your friend's — now also pop up briefly (3 seconds) in the top-right corner of the video itself, not just in the chat panel below.

## [2.2.1]

### Fixed
- Sending a message with line breaks (e.g. pasted code) collapsed it onto one line, because the chat box was a single-line input that couldn't hold newlines and submitted on Enter. It's now a growing text box where Enter sends and Shift+Enter adds a new line, and messages display with their original line breaks and spacing preserved.

## [2.2.0]

### Added
- A chat panel below the video, scoped to each episode: messages are saved (in a new `messages` table) and delivered instantly to whoever else is watching, so history is still there if you reload or come back later.
- Quick emoji reactions (👍 😂 ❤️ 😮) in the corner of the player — clicking one shows a small floating animation on both your screen and your friend's, instantly, with nothing to type.

## [2.1.1]

### Fixed
- Opening a section made both boxes grow to fit the full episode list (no scrolling, no fixed size), because the panel's height was based on its own content instead of being fixed. Both boxes now have a fixed height that never changes, and the episode list scrolls inside it as before.

### Added
- Episode/section rows now fade in with a small staggered animation when a section is opened or you go back, instead of appearing abruptly.

## [2.1.0]

### Added
- Episodes are now grouped into sections (Beginner: 107 episodes, Advanced: 45 episodes). The panel now shows the two sections first, each with its own progress bar (based on the section's full episode count), and clicking one opens that section's episode list.

### Changed
- The name/start card and the section/episode panel are now the same height and centered together, and both are larger, so the page doesn't feel as empty on wide screens.

## [2.0.0]

### Changed
- Removed room codes entirely. There's no more "Start a room" / "Join a room" with a shareable code — instead, every episode is its own fixed, always-on space (like a voice channel): pick an episode and you're taken straight to its watch page. If your friend picks the same episode, you're in sync together automatically; other episodes stay independent. This replaces the old flow, so old `room.html?room=CODE` links no longer work — that's why this is a major version bump.
- "Previous"/"Next" inside the watch page now only move you, not your friend (since there's no longer a shared "current video" per room to update).
- The `rooms` database table is no longer used by the site. The `progress` table is the only one still needed.
- Unified the site's fonts — headings no longer switch to a different typeface than the rest of the interface.

## [1.5.3]

### Fixed
- The "Continue"/"Up next" badge's outline was getting clipped, because it sat inside the same text element that truncates long titles (which needs `overflow: hidden`). The badge is now a separate element next to the title, with more row padding, so its border shows fully.

## [1.5.2]

### Fixed
- A fully-watched episode could still show the "Continue" badge instead of clearing it: when a video ended naturally, the browser's reported current time was sometimes a fraction of a percent short of the true duration, which rounded to "100%" on screen but didn't count as complete internally. Now, when a video actually reaches its end, it's explicitly marked as 100% watched, and the "Continue" badge logic compares against the same rounded percentage shown on screen.

## [1.5.1]

### Fixed
- If saving watch progress to Supabase failed for any reason (missing table, permissions, etc.), the failure was silently swallowed and never showed up anywhere, including the browser console — making it impossible to tell why a percentage wasn't updating. Now the actual error is logged to the console, so it can be diagnosed.

## [1.5.0]

### Changed
- The episode picker was redesigned again: instead of a compact number grid, there's now a full list panel (using the previously empty space on the sides of the page) showing every episode's title and a progress bar, so you don't have to guess what a number means.
- Added a search box above the list to filter episodes by number or title text.

## [1.4.0]

### Added
- "Previous" and "Next" buttons inside the watch room, to move to the previous/next episode without leaving the room and creating a new one. Clicking either one switches the episode for both people at once (no need to send a new room code).

### Fixed
- A bug that could incorrectly lower a finished episode's saved progress: when joining a room, if playback started or someone seeked backward before the real progress had finished loading from the server, the site would think you were starting from zero and overwrite the correct progress with a lower number. Now nothing is saved until the real progress has loaded.

## [1.3.1]

### Fixed
- The outline around a selected tile in the episode grid looked cut off on the left edge (clipped by the grid's own edge); fixed by giving the tiles some breathing room.
- The scrollbar next to the episode grid, which looked out of place, is now hidden; scrolling (by mouse or touch) still works.
- The grid's columns didn't line up with the "Jump to episode number" box and the card above it; fixed by using a fixed number of columns (6) and symmetric padding.

## [1.3.0]

### Changed
- The video-picking section was redesigned: instead of a long, scrolling list, there's now a small card at the top showing the episode you should continue watching (or the next one up), plus a compact grid of episode numbers and a "Jump to episode number" box that jumps straight to that episode when you type a number and press Enter.
- Fully watched episodes are marked with color only (no icon or dot).

## [1.2.0]

### Changed
- Watch progress is no longer stored only in the browser; it's now kept in a shared Supabase table, so both of you see the same percentage (whoever watched further, that's the percentage shown).
- This needs a new `progress` table — the SQL to create it is in the README.

## [1.1.0]

### Added
- The site's version number is now shown on the page.
- A percentage indicator next to each video in the list, which fills in as it's watched (progress is saved on whichever browser you watched it on).

## [1.0.0]

### Added
- Creating and joining a room with a code.
- Real-time play/pause/seek sync between two people, using Supabase Realtime.
- A fully English interface with entrance animations, a "friend is here" pulse, and a brief glow when playback syncs.
