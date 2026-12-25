# Course Together

A site where you and a friend watch a video at the same time — when one of you pauses/plays/seeks, the same thing happens for the others. Anyone can register; friends form private **groups** of up to four with its own progress and chat.

## How it works

- Videos aren't uploaded to the site; only their direct links (in `videos.js`) are used.
- You sign in with a username and password and belong to exactly one group of up to four people (see "Accounts and groups" below). Everything private — progress, chat, playback sync, who is online — belongs to the group and is invisible to other groups, even when they watch the same episode.
- Each episode is its own always-on space inside your group — like a voice channel in Discord. There's no "create a room" step: you just pick an episode and go. If your friend picks the same episode, you're automatically in sync together there; different episodes stay completely independent.
- Everything is organised as **Course → Section → Episode** (for example Python → Beginner → 1 - Installing Python). The home page shows the courses (each with its logo and a progress ring), a course opens into its sections, and a section opens into its episodes.
- To pass playback messages between the two browsers instantly, this uses **Supabase Realtime** — a free service that works from anywhere without a VPN.
- A small database table stores the group's shared watch progress, so both of you see the same percentage for each episode (it also updates live on the home page).
- If the progress service can't be reached (e.g. no VPN), progress is kept in this browser (`localStorage`, per group) and sent automatically when the service answers again; a newer value already stored by your friend wins. A device that was signed in keeps opening from a saved copy of the account, so you can still browse and watch alone.
- The home page has a search box that looks through every episode of every course at once.
- The site is installable (PWA) and keeps its own files in a cache (`sw.js`, version taken from `APP_VERSION`), so it opens even on a slow or missing connection. Videos and Supabase are never cached.
- The home page shows when your friend is online, or which episode they are watching, with a Join button (a shared realtime "lobby" channel; nothing is stored).
- Keyboard shortcuts on the watch page: Space (play/pause), ← / → (5 seconds), F (fullscreen), M (mute), P (picture-in-picture), B (bookmark this moment).
- Bookmarks: save any moment with an optional note and jump back to it later; both of you see each other's bookmarks for the episode. They are saved as chat messages starting with `[mark]` (no extra table needed).
- Picture-in-picture: a button next to Fullscreen floats the video in a small window (browsers that support it).
- Chat extras: "Ali is typing…" indicator, replies with a quoted message (hover a message → Reply), and times like `1:15` in a message are clickable and jump the video there. Replies are saved as chat messages starting with `[re]` (no extra table needed).
- Chat messages can be edited, deleted (your own only) and reacted to (👍 ❤️ 😂 😮 🔥 💡) — hover a message. Edits, deletes and reactions are saved as chat messages starting with `[edit]`, `[del]` and `[react]` (no extra table needed). While the tab is in the background, new messages show a count in the title and play a soft sound (🔔 button in the chat header to turn it off).
- "What's new": a button in the home page's top bar opens a panel with the release history (relative times, expandable releases, a dot for updates you haven't seen). The notes are written in plain language in `releases.js`; add one there each time you bump `APP_VERSION` (the way is explained at the top of that file). The panel code is `whatsnew.js`.
- The player has a playback speed menu (0.75x–2x); the speed is shared, so you both stay in sync.
- The video player is fully custom-built (no browser default controls), with Previous/Next, quick emoji reactions (👍 😂 ❤️ 😮 🔥 💡 💀), and a chat panel — messages also pop up briefly over the video itself. GIFs can be sent in the chat (press Win + . and pick a GIF, or paste a GIF / GIF link).

## Step 1: Create a free Supabase project

1. Go to [supabase.com](https://supabase.com) and sign up with GitHub or email.
2. Click "New project".
3. Give it a name (e.g. `course-together`), set a database password (you only need to save it somewhere, you won't need it again), and pick a nearby region.
4. Wait a few minutes for the project to finish setting up.

## Step 2: Create the database (accounts, groups, progress, chat)

All SQL lives in `supabase/migrations/`. In the dashboard open **SQL Editor** and run the files **in order** (each one as a new query):

1. `20261219000000_backup_legacy_tables.sql` — copies the old `progress` / `messages` tables (if you have them) into backup tables. Harmless on a new project.
2. `20261219000100_groups_and_auth.sql` — creates `profiles`, `watch_groups`, `group_members`, `group_invitations`, `group_course_progress`, `chat_messages`, the group functions, all row level security policies and the Realtime authorization policies.

3. `20261220000000_group_dashboard.sql` — (4.1.0) group name and pictures, the private `avatars` storage bucket, shared notes, the activity log, invitation regenerate/revoke and the `group_dashboard()` function. Additive only; the site keeps working without it, but the dashboard's name, pictures, notes and activity stay off until it is run.
4. `20261221000000_four_member_groups.sql` — (4.2.0) raises the group size to four. Changes functions only.

Nothing in these files deletes or changes the old tables, so the previous version of the site keeps working until you switch over (see "Upgrading from 3.x" below).

## Accounts and groups

**Dashboard settings (required once):**

- **Authentication → Providers → Email:** keep it enabled, turn **"Confirm email" OFF** (usernames are turned into addresses that can't receive mail), and set the minimum password length to 8.
- **Authentication → Rate limits / Attack protection:** leave the defaults, or enable CAPTCHA if the site gets public traffic.
- **Realtime → Settings:** the policies in step 2 protect the private channels the site uses. After the switch-over also turn **"Allow public access" OFF** so only private channels work.
- Nothing secret goes into the site: only the project URL and the public `anon` key (in `supabase-config.js`). Never put the `service_role` key anywhere in this project.

**How it works:**

- Register on the login page (`auth.html`): username (3–20 letters, numbers, underscores; not case-sensitive) + password (8–72 characters). Supabase Auth stores the hashed password. The username becomes a login address `<lowercase username>@users.watchtogether.app` (`AUTH_EMAIL_DOMAIN` in `supabase-config.js`; it is never emailed, and must not be changed once people have registered).
- Then on the group page (`group.html`): **Create group** gives an 8-character invitation code for your friend; **Join group** takes a code. A group holds up to four people, a person can be in only one group, and a code works until the group is full. Joining or refreshing during a video syncs you to the others. The membership is in the database, so next time you just log in and are back in your group.
- Anything about membership goes through database functions (`create_group`, `join_group`, `leave_group`, `my_group_info`); the browser cannot edit membership tables directly. Progress and chat rows carry the group id, and row level security only shows a group its own rows. Realtime channels are named `g:<group id>:...` and are private, so only members can join them.
- **Group dashboard** (`group.html`): overview with statistics and the next episode, your courses, an activity feed, shared notes, and settings (group name and picture, your picture, invitation code copy/regenerate/revoke, leave group). Statistics come only from your group's real progress rows; watching time is progress × episode length (lengths missing from imported progress are read from the videos when the dashboard opens). Imported progress counts toward hour and teamwork achievements only after running `supabase/manual/credit_imported_watch_time.sql`. Activity is written by database triggers, so it only covers what happens after the 4.1.0 SQL is installed. Notes can be read by all members; each person edits/deletes only their own. Pictures are stored privately (bucket `avatars`) and shown with short-lived links. Before uploading, a picture editor (`image-editor.js`) lets you crop, rotate, flip and adjust it; only the edited result (max 512 px, WebP or JPEG) is uploaded. "Online" is shown only while your friend really has the site open.
- If a group's last member leaves, the group and its progress/chat are deleted. If someone leaves, the others keep everything and get a new invitation code.

**Database tests:** `supabase/tests/` (RLS, isolation, limits, concurrency — run against a throw-away PostgreSQL). Browser smoke tests: `tests/frontend-smoke.test.js` and `tests/room-sync.test.js` (four viewers).

## Upgrading from 3.x (shared progress/chat, no accounts)

1. Run the two migration files (Step 2). The old site keeps working.
2. Test the new version (e.g. on the `feature/groups` branch). Create your group, and optionally copy the old progress into it with `supabase/manual/import_legacy_progress_into_group.sql` and the old chat with `supabase/manual/import_legacy_chat_into_group.sql` (instructions at the top of that file).
3. When you merge to `main`, run `supabase/manual/lock_legacy_tables.sql` so the old open tables can't be read by the public, and switch off "Allow public access" in Realtime settings. The old data is kept, not deleted.

## Step 3: Find the values you need for the code

1. From the left sidebar, go to **Project Settings** (the gear icon near the bottom) → **API**.
2. You'll need two values from this page:
   - **Project URL** → goes into the `SUPABASE_URL` variable
   - **anon public** key (under Project API keys) → goes into the `SUPABASE_ANON_KEY` variable
3. These are already filled in inside `supabase-config.js`.

> Note: the anon public key is meant for public/browser use and is safe to have in your site's code. The one you should never put anywhere is the `service_role` key, which this project doesn't need at all.

## Step 4: Adding videos

Everything the site can play is described in `videos.js`, and the comment at the top of that file explains what you can add:

- **An episode:** add an `{ id, title, url }` block to the `episodes` list of the right section. The `id` must be unique and must never change afterwards (progress and chat are saved under it). A title that starts with a number (`"40 - Training"`) shows that number on its tile; titles without one are numbered by their position inside the course.
- **A section:** add `{ id, title, totalEpisodes, episodes: [] }` to a course's `sections`. `totalEpisodes` is how many episodes the section has in total, including ones you haven't added yet; progress is measured against it.
- **A course:** add `{ id, title, logo, sections: [...] }` to `COURSES` and put its logo image in the `assets` folder (e.g. `assets/python.webp`). Without a logo, the course shows its first letter. For a course whose lessons aren't ready yet, add `comingSoon: true` and leave `sections: []`: it appears with a "Coming soon" tag and can't be opened until you remove that line and fill in its sections.
- **A course source (optional):** add `source: { name: "Codeyad", url: "https://codeyad.com/" }` to a course. The course page then shows a small "Source: Codeyad" chip under the title, and the name opens the website in a new tab. Leave it out and nothing is shown.

## Hosting on Cloudflare Pages
Connect the repo as a Pages project (production branch `main`, no framework) with:
- Build command: `mkdir -p dist && cp *.html *.js *.css manifest.webmanifest dist/ && cp -r assets dist/`
- Output directory: `dist`

Only the site files are published. Cloudflare serves `room.html` as `/room`; the site handles both.

## Step 5: Upload to GitHub and turn on GitHub Pages

1. Create a new repository and push all the files in this folder (`index.html`, `room.html`, `auth.html`, `group.html`, `group.js`, `group.css`, `image-editor.js`, `image-editor.css`, `style.css`, `common.js`, `videos.js`, `releases.js`, `whatsnew.js`, `supabase-config.js`, `sw.js`, `manifest.webmanifest`, and the `assets` folder with the course logos and app icons).
2. Go to the repository's settings → **Pages** → under Branch, pick `main` and `/root`, then Save.
3. After a few minutes, your site will be live at something like `https://username.github.io/repo-name/`.

## Usage

1. Open the site and log in (or create an account, then create/join your group). Click "Continue" to jump straight to your next episode, or pick a course, then a section, then an episode from its list, and click "Start watching".
2. You're taken straight to that episode's watch page. If your friend opens the site and picks the same episode (or opens the "Copy episode link" you send them), you'll both land in the same space and stay in sync — play, pause, and seek follow each other.
3. Inside the watch page, "Previous"/"Next" (in the player's control bar) moves *you* to the next episode, without affecting your friend if they're somewhere else — just like switching voice channels.
4. Use the chat sidebar next to the video, or the quick emoji reactions (👍 😂 ❤️ 😮 🔥 💡 💀) in the player, to react in real time — chat messages also pop up briefly over the video itself. To send a GIF, click the chat box, press Win + . (Windows) and pick one from the GIF tab; pasting a GIF or a Tenor/Giphy link works too.

## Achievements

Run `20261222000000_achievements.sql` once, then `supabase/achievement_catalog.sql`. **After adding videos** run `node tools/gen_catalog.js` and run the catalog SQL again. Days and night/early badges use Tehran time. Progress from before the update counts; watching offline does not count toward badges.

**Secret, showcase, Perfect Course (4.4.0):** run `20261223000000_advanced_achievements.sql`, then the private secrets SQL (kept out of this repository so nobody can read the rules; without it there are simply no secrets). The showcase holds up to three unlocked achievements. Perfect Course needs every episode watched (at least 40%, and 60 seconds) by some member, and every member (at least two) to have done at least one of them. Watch time from before 4.3.0 does not count for it.

## Time spent (4.6.0)

Run `20261224000000_time_spent.sql` once (after the achievements SQL). The home page then shows, at the bottom of the Up next card, the group's watching time, added up over members (two people watching together count twice). The card shows today, this week and this month. Days use Tehran time; weeks run Monday to Sunday; months are calendar months. Only time while a video is really playing online counts. Goals are `TIME_GOALS` in `timespent.js`.

Run `20261225000000_time_goal_achievements.sql` for the goal achievements (4.7.0). Then run `20261226000000_new_time_goals.sql` (4.11.0: 20 min a day, 2 h a week). Changing the daily or weekly goal means changing it in the SQL and in `timespent.js`.

## Subscriptions (5.0, in progress)

Groups need a plan (`plans` table) to invite friends and use synced playback. Video links will be served from `episode_sources` to subscribers only. The group owner can start one three-day trial after verifying an e-mail address. For the database tests run `supabase/tests/subscriptions_test.py` on a fresh database; before the older tests also load `supabase/tests/grant_access.sql`.

**E-mail:** deploy `supabase/functions/send-code` and set the Edge Function secrets `SMTP_USER` (a Gmail address) and `SMTP_PASS` (its app password). Never commit them.

## Versioning

This project follows **Semantic Versioning** (`MAJOR.MINOR.PATCH`). See `CHANGELOG.md` for what changed in each version, and the app version is shown next to the site name.
