// What's new: the release notes shown in the "What's new" panel on the home page.
//
// HOW TO ADD A RELEASE (do this together with bumping APP_VERSION in common.js):
//   Put a new block at the TOP of RELEASES (newest first):
//
//   {
//     version: "3.16.0",                // same as APP_VERSION
//     date: "2026-12-10T09:30:00Z",     // when it went live (ISO, UTC)
//     title: "Short headline",          // plain words, a few words long
//     items: [
//       { type: "new",      text: "Something you can now do." },
//       { type: "improved", text: "Something that works or looks better." },
//       { type: "fixed",    text: "Something that was broken and isn't anymore." }
//     ]
//   }
//
//   Write for the people using the site, not for developers (the technical details
//   stay in CHANGELOG.md). The panel works out everything else by itself: the
//   "3 days ago" text, the month groups, the "New" dots and the size of each dot
//   on the timeline (major / minor / patch).
//
// Only releases whose real date is known are listed here. Older versions (before 2.6.0)
// are in CHANGELOG.md, which the panel links to.

const RELEASES = [
  {
    version: "5.2.1",
    date: "2026-12-25T14:06:00Z",
    title: "Ready for a new home",
    items: [
      { type: "fixed", text: "Signing in and offline opening now work on the new hosting too." }
    ]
  },
  {
    version: "5.2.0",
    date: "2026-12-25T09:49:00Z",
    title: "E-mail verification",
    items: [
      { type: "new", text: "Verify your e-mail with a short code before starting a free trial." }
    ]
  },
  {
    version: "5.1.0",
    date: "2026-12-25T09:25:00Z",
    title: "Free trial",
    items: [
      { type: "new", text: "Try any group plan free for three days, once." }
    ]
  },
  {
    version: "5.0.0",
    date: "2026-12-25T09:16:00Z",
    title: "Group plans",
    items: [
      { type: "new", text: "Groups get monthly plans for two, three or four people. Watching together needs an active plan." }
    ]
  },
  {
    version: "4.12.2",
    date: "2026-12-25T14:06:00Z",
    title: "Ready for a new home",
    items: [
      { type: "fixed", text: "Signing in and offline opening now work on the new hosting too." }
    ]
  },
  {
    version: "4.12.1",
    date: "2026-12-24T13:41:00Z",
    title: "No more empty dashboard",
    items: [
      { type: "fixed", text: "A loading animation now shows while your dashboard is opening." }
    ]
  },
  {
    version: "4.12.0",
    date: "2026-12-24T11:00:00Z",
    title: "A new name",
    items: [
      { type: "improved", text: "The site is now called Course Together." }
    ]
  },
  {
    version: "4.11.1",
    date: "2026-12-24T08:37:00Z",
    title: "No more page jumping",
    items: [
      { type: "fixed", text: "The page stays still when you switch between sections." }
    ]
  },
  {
    version: "4.11.0",
    date: "2026-12-23T18:00:00Z",
    title: "New watching goals",
    items: [
      { type: "improved", text: "Goals are now 20 minutes a day, 2 hours a week and 8 hours a month." },
      { type: "new", text: "See how long your group watched this month (it replaces last week)." }
    ]
  },
  {
    version: "4.10.0",
    date: "2026-12-23T17:25:00Z",
    title: "Two new courses",
    items: [
      { type: "new", text: "Python Requests is here, with 7 episodes." },
      { type: "new", text: "JavaScript is on the way (coming soon)." }
    ]
  },
  {
    version: "4.9.0",
    date: "2026-12-23T18:00:00Z",
    title: "A tidier home page",
    items: [
      { type: "improved", text: "Up next and your group's watching time now share one compact card." }
    ]
  },
  {
    version: "4.8.0",
    date: "2026-12-23T16:00:00Z",
    title: "Picture editor",
    items: [
      { type: "new", text: "Crop, zoom, rotate, flip and adjust your profile or group picture before saving it." },
      { type: "improved", text: "New pictures look sharper." }
    ]
  },
  {
    version: "4.7.0",
    date: "2026-12-23T13:00:00Z",
    title: "Goal achievements",
    items: [
      { type: "new", text: "Seven new achievements for reaching your daily and weekly watching goals." }
    ]
  },
  {
    version: "4.6.0",
    date: "2026-12-23T12:00:00Z",
    title: "Time spent",
    items: [
      { type: "new", text: "See how long your group watched today, this week and last week, with daily and weekly goals." }
    ]
  },
  {
    version: "4.5.1",
    date: "2026-12-22T11:00:00Z",
    title: "Watching time is back",
    items: [
      { type: "fixed", text: "Episodes watched before accounts existed now count in the dashboard's watching time." }
    ]
  },
  {
    version: "4.5.0",
    date: "2026-12-22T10:36:00Z",
    title: "A tidier achievements page",
    items: [
      { type: "improved", text: "Achievements are easier to scan, with medals, your overall progress and the ones you're closest to." },
      { type: "new", text: "Show only unlocked or locked achievements." },
    ],
  },
  {
    version: "4.4.0",
    date: "2026-12-22T07:21:00Z",
    title: "Secrets, showcase and Perfect Course",
    items: [
      { type: "new", text: "Some achievements are now hidden until your group discovers them." },
      { type: "new", text: "Show off three favourite achievements in your group's showcase." },
      { type: "new", text: "Earn a golden Perfect Course when everyone helps finish a whole course." },
    ],
  },
  {
    version: "4.3.0",
    date: "2026-12-22T12:00:00Z",
    title: "Group achievements",
    items: [
      { type: "new", text: "Your group can now unlock badges by watching together. See the Achievements tab on the group page." },
    ],
  },
  {
    version: "4.2.0",
    date: "2026-12-21T12:40:00Z",
    title: "Groups of four",
    items: [
      { type: "new",      text: "A group can now have up to four people, all watching in sync with one invitation code." },
      { type: "improved", text: "Joining or refreshing during a video takes you to where the others are." },
      { type: "fixed",    text: "Playback waits until everyone who was buffering has caught up." }
    ]
  },
  {
    version: "4.1.0",
    date: "2026-12-21T12:00:00Z",
    title: "Group dashboard",
    items: [
      { type: "new", text: "Your group page is now a dashboard: group name and pictures, your shared progress, your courses, recent activity and settings in one place." },
      { type: "new", text: "See how far you two have come: finished episodes, started courses and time watched, all worked out from what you actually watched." },
      { type: "new", text: "Shared notes: write, edit and delete notes that only the two of you can see." },
      { type: "new", text: "Recent activity shows when someone finishes or starts an episode, joins or leaves, renames the group or adds a note." },
      { type: "new", text: "Give your group a name and a picture, add your own picture, and make a new invitation code (or switch the old one off) while there is a free seat." },
      { type: "improved", text: "You can see when your friend is online, and what they are watching." }
    ]
  },
  {
    version: "4.0.0",
    date: "2026-12-19T20:00:00Z",
    title: "Accounts and private groups",
    items: [
      { type: "new", text: "Sign up with a username and password. You stay logged in on this device until you log out." },
      { type: "new", text: "Every group is just two people. Create a group, send the invitation code to your friend, and they join with it." },
      { type: "new", text: "Your group stays your group: log in any day and you are back with your friend, no code needed again." },
      { type: "improved", text: "Progress, chat and play/pause/seek sync are now private to your group, even when other groups watch the same episode." },
      { type: "improved", text: "The percentages on the home page update by themselves when your friend keeps watching." },
      { type: "new", text: "Leave a group from the new group page (it asks to confirm first)." }
    ]
  },
  {
    version: "3.17.0",
    date: "2026-12-14T12:00:00Z",
    title: "Progress is kept offline",
    items: [
      { type: "improved", text: "If the progress service can't be reached (for example without a VPN), what you watch is now saved on this device and sent automatically once the connection is back." },
      { type: "improved", text: "While it's unreachable, the home page still shows the progress you made on this device." }
    ]
  },
  {
    version: "3.16.0",
    date: "2026-12-04T10:00:00Z",
    title: "Better chat",
    items: [
      { type: "new", text: "Edit or delete your own messages: hover a message and use Edit or Delete." },
      { type: "new", text: "React to any message with an emoji (hover it and press the smiley); click a reaction to add or remove yours." },
      { type: "new", text: "When this tab is in the background, new messages show a count in the tab title and play a soft sound. The bell in the chat header turns the sound off." }
    ]
  },
  {
    version: "3.15.0",
    date: "2026-12-04T07:16:00Z",
    title: "What's new, right here",
    items: [
      { type: "new", text: "This panel: see what changed in every version, newest first, with how long ago it happened." },
      { type: "new", text: "A small glowing dot on the \u201cWhat\u2019s new\u201d button tells you when there is an update you haven\u2019t seen yet." }
    ]
  },
  {
    version: "3.14.0",
    date: "2026-11-30T08:18:18Z",
    title: "Typing, replies & clickable times",
    items: [
      { type: "new", text: "\u201cAli is typing\u2026\u201d shows under the chat while your friend is writing." },
      { type: "new", text: "Reply to a chat message: hover it and press Reply. Click the quote to jump to the original." },
      { type: "new", text: "A time in a message, like 1:15, is now a button that jumps the video to that moment for both of you." }
    ]
  },
  {
    version: "3.13.0",
    date: "2026-11-30T08:06:26Z",
    title: "Bookmarks & picture-in-picture",
    items: [
      { type: "new", text: "Bookmarks: save any moment with a note (or press B) and jump back to it later. You both see each other\u2019s bookmarks." },
      { type: "new", text: "Picture-in-picture: pop the video into a small floating window (or press P). Play and pause stay shared." }
    ]
  },
  {
    version: "3.12.0",
    date: "2026-11-15T13:31:48Z",
    title: "Course sources",
    items: [
      { type: "new", text: "Course pages show where the course comes from, with a link to the source website." }
    ]
  },
  {
    version: "3.11.0",
    date: "2026-11-14T18:17:42Z",
    title: "GIFs in chat",
    items: [
      { type: "new", text: "Send GIFs in the chat: press Win + . and pick one, or paste a GIF or a GIF link." }
    ]
  },
  {
    version: "3.10.1",
    date: "2026-11-14T08:17:12Z",
    title: "Brand links home",
    items: [
      { type: "fixed", text: "The \u201cTogether\u201d name and lamps now take you back to the home page, from any page." }
    ]
  },
  {
    version: "3.10.0",
    date: "2026-11-12T14:37:07Z",
    title: "Install it as an app",
    items: [
      { type: "new", text: "Install Together as an app on your computer or phone, with its own icon and window." },
      { type: "improved", text: "The site opens even on a slow or missing connection, using a saved copy of its files." }
    ]
  },
  {
    version: "3.9.0",
    date: "2026-11-12T10:23:38Z",
    title: "See your friend online",
    items: [
      { type: "new", text: "The home page shows when your friend is on the site, or which episode they are watching, with a Join button." }
    ]
  },
  {
    version: "3.8.0",
    date: "2026-11-12T09:41:27Z",
    title: "Keyboard shortcuts",
    items: [
      { type: "new", text: "Space plays and pauses, arrow keys skip 5 seconds, F is fullscreen and M mutes. Your friend follows along." }
    ]
  },
  {
    version: "3.7.0",
    date: "2026-11-12T09:39:26Z",
    title: "Speed & search everywhere",
    items: [
      { type: "new", text: "Playback speed from 0.75x to 2x. It is shared, so you both stay in sync." },
      { type: "new", text: "Search every episode of every course at once from the home page." }
    ]
  },
  {
    version: "3.6.0",
    date: "2026-11-11T11:37:38Z",
    title: "Python Beginner: episodes 3\u201337",
    items: [
      { type: "new", text: "35 more Python Beginner episodes. The section is now complete: 107 of 107." }
    ]
  },
  {
    version: "3.5.2",
    date: "2026-11-10T19:11:59Z",
    title: "Refresh stays on Home",
    items: [
      { type: "fixed", text: "Refreshing the Home page after coming back from an episode no longer jumps you into that episode\u2019s section." }
    ]
  },
  {
    version: "3.5.1",
    date: "2026-11-10T19:08:29Z",
    title: "Cleaner chat box",
    items: [
      { type: "fixed", text: "Removed the small scrollbar with arrows that appeared inside the chat message box." }
    ]
  },
  {
    version: "3.5.0",
    date: "2026-11-08T17:54:22Z",
    title: "Three new reactions",
    items: [
      { type: "new", text: "New quick reactions: \uD83D\uDD25 \uD83D\uDCA1 \uD83D\uDC80. They float over the video for both of you." }
    ]
  },
  {
    version: "3.4.0",
    date: "2026-10-31T03:33:59Z",
    title: "Python Beginner: episodes 70\u2013107",
    items: [
      { type: "new", text: "38 more Python Beginner episodes, up to the end of the Beginner section." }
    ]
  },
  {
    version: "3.3.1",
    date: "2026-10-29T04:52:27Z",
    title: "Smooth background",
    items: [
      { type: "fixed", text: "The background no longer changes shade with a visible edge at the bottom of long pages." }
    ]
  },
  {
    version: "3.3.0",
    date: "2026-10-28T10:46:15Z",
    title: "HTML & CSS courses on the way",
    items: [
      { type: "new", text: "The HTML and CSS courses now appear on the home page as \u201cComing soon\u201d." }
    ]
  },
  {
    version: "3.2.1",
    date: "2026-10-25T12:33:37Z",
    title: "Works when the service is blocked",
    items: [
      { type: "fixed", text: "The home page no longer gets stuck on \u201cLoading your progress\u2026\u201d when the progress service can\u2019t be reached; it shows a short notice instead." },
      { type: "fixed", text: "In a watch room you can still watch and use every player control alone when sync and chat are unavailable. Sync reconnects by itself." }
    ]
  },
  {
    version: "3.2.0",
    date: "2026-10-24T18:22:35Z",
    title: "Site icon",
    items: [
      { type: "new", text: "A site icon: the two glowing lamps. It also works as a phone home-screen icon." }
    ]
  },
  {
    version: "3.1.0",
    date: "2026-10-24T17:48:20Z",
    title: "ChatGPT course",
    items: [
      { type: "new", text: "The ChatGPT course: 2 sections and 11 episodes." }
    ]
  },
  {
    version: "3.0.0",
    date: "2026-10-24T10:01:26Z",
    title: "Courses, sections & episodes",
    items: [
      { type: "improved", text: "The site is no longer just for Python. Everything is organised as Course \u2192 Section \u2192 Episode, with a logo and progress ring for each course." },
      { type: "improved", text: "Previous and Next in a room now stay inside the same course." },
      { type: "new", text: "The Git course, with all 12 episodes in 4 sections." }
    ]
  },
  {
    version: "2.7.0",
    date: "2026-10-22T20:40:54Z",
    title: "Watch page gets the home look",
    items: [
      { type: "improved", text: "The watch page now matches the home page: soft glow, a rounded video box, a glass-style chat and pill-shaped buttons." },
      { type: "fixed", text: "The home page no longer shows an empty scroll area at the bottom." }
    ]
  },
  {
    version: "2.6.0",
    date: "2026-10-22T20:31:23Z",
    title: "A redesigned home & watch page",
    items: [
      { type: "improved", text: "Home page redesign: a welcome with animated lamps, a \u201cContinue watching\u201d card, live stats and section cards with progress rings." },
      { type: "improved", text: "The watch page fits the screen with no scrolling: a big video with the chat at exactly the same height." },
      { type: "improved", text: "Back to episodes returns you to the section with your episode already selected." }
    ]
  }
];
