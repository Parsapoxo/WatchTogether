# Together

A site for you and a friend to watch a video at the same time — when one of you pauses/plays/seeks, the same thing happens for the other.

## How it works

- Videos aren't uploaded to the site; only their direct links (in `videos.js`) are used.
- Each episode is its own fixed, always-on space — like a voice channel in Discord. There's no "create a room" or "room code" step: you just pick an episode and go. If your friend picks the same episode, you're automatically in sync together there; different episodes stay completely independent.
- Everything is organised as **Course → Section → Episode** (for example Python → Beginner → 1 - Installing Python). The home page shows the courses (each with its logo and a progress ring), a course opens into its sections, and a section opens into its episodes.
- To pass playback messages between the two browsers instantly, this uses **Supabase Realtime** — a free service that works from anywhere without a VPN.
- A small database table stores shared watch progress, so both of you see the same percentage for each episode.
- If the progress service can't be reached (e.g. no VPN), progress is kept in this browser (`localStorage`) and sent automatically when the service answers again; a newer value already stored by your friend wins.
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
3. Give it a name (e.g. `watch-together`), set a database password (you only need to save it somewhere, you won't need it again), and pick a nearby region.
4. Wait a few minutes for the project to finish setting up.

## Step 2: Create the database tables

From the left sidebar, go to **SQL Editor**, click "New query", and run this for shared watch progress:

```sql
create table progress (
  video_id text primary key,
  fraction float8 not null default 0,
  updated_at timestamptz default now()
);

alter table progress enable row level security;

create policy "anyone can read progress"
  on progress for select
  using (true);

create policy "anyone can insert progress"
  on progress for insert
  with check (true);

create policy "anyone can update progress"
  on progress for update
  using (true);
```

And this for chat history:

```sql
create table messages (
  id bigint generated always as identity primary key,
  video_id text not null,
  sender_id text not null,
  name text not null,
  body text not null,
  created_at timestamptz default now()
);

alter table messages enable row level security;

create policy "anyone can read messages"
  on messages for select
  using (true);

create policy "anyone can send messages"
  on messages for insert
  with check (true);
```

These are the only two tables the site needs. (An earlier version of this project also used a `rooms` table for room codes — that concept doesn't exist anymore, so if you have a leftover `rooms` table from before, it's safe to ignore or delete.)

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

## Step 5: Upload to GitHub and turn on GitHub Pages

1. Create a new repository and push all the files in this folder (`index.html`, `room.html`, `style.css`, `common.js`, `videos.js`, `releases.js`, `whatsnew.js`, `supabase-config.js`, `sw.js`, `manifest.webmanifest`, and the `assets` folder with the course logos and app icons).
2. Go to the repository's settings → **Pages** → under Branch, pick `main` and `/root`, then Save.
3. After a few minutes, your site will be live at something like `https://username.github.io/repo-name/`.

## Usage

1. Open the site and enter your name (top corner). Click "Continue" to jump straight to your next episode, or pick a course, then a section, then an episode from its list, and click "Start watching".
2. You're taken straight to that episode's watch page. If your friend opens the site and picks the same episode (or opens the "Copy episode link" you send them), you'll both land in the same space and stay in sync — play, pause, and seek follow each other.
3. Inside the watch page, "Previous"/"Next" (in the player's control bar) moves *you* to the next episode, without affecting your friend if they're somewhere else — just like switching voice channels.
4. Use the chat sidebar next to the video, or the quick emoji reactions (👍 😂 ❤️ 😮 🔥 💡 💀) in the player, to react in real time — chat messages also pop up briefly over the video itself. To send a GIF, click the chat box, press Win + . (Windows) and pick one from the GIF tab; pasting a GIF or a Tenor/Giphy link works too.

## Versioning

This project follows **Semantic Versioning** (`MAJOR.MINOR.PATCH`). See `CHANGELOG.md` for what changed in each version, and the app version is shown next to the site name.

## Christmas theme (branch `Christmas`)

A temporary seasonal version of the site: `christmas.css`, `christmas.js`, `assets/christmas/`, and recoloured `style.css`. The version badge shows `+christmas`. To publish it, set GitHub Pages to deploy from `Christmas`; switch back to `main` afterwards.
