<p align="center">
  <img src="https://raw.githubusercontent.com/tryqylz/dsh-jingjing-sticky-notes/main/icon.svg" width="88" height="88" alt="Jingjing Sticky Notes icon">
</p>

<h1 align="center">Jingjing Sticky Notes · dsh-jingjing-sticky-notes</h1>

<p align="center">
  <b>Pin what matters from a conversation as Markdown notes, ready when you need them.</b>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-jingjing-sticky-notes"><img src="https://img.shields.io/npm/v/dsh-jingjing-sticky-notes.svg" alt="npm version"></a>
  <a href="https://github.com/tryqylz/dsh-jingjing-sticky-notes"><img src="https://img.shields.io/github/stars/tryqylz/dsh-jingjing-sticky-notes?style=social" alt="GitHub stars"></a>
  <a href="https://github.com/tryqylz/dsh-jingjing-sticky-notes/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="MIT License"></a>
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img src="https://img.shields.io/badge/DSH-0.2.x%20%7C%200.3.x-4D6BFE.svg" alt="DeepSeek Harness 0.2.x / 0.3.x"></a>
</p>

<p align="center">
  <a href="https://github.com/tryqylz/dsh-jingjing-sticky-notes">GitHub</a> ·
  <a href="https://www.npmjs.com/package/dsh-jingjing-sticky-notes">npm</a> ·
  <a href="https://github.com/tryqylz/dsh-jingjing-sticky-notes/issues">Issues</a> ·
  English · <a href="https://github.com/tryqylz/dsh-jingjing-sticky-notes/blob/main/README.md">简体中文</a>
</p>

> **Code credit**: most of the code in this plugin was written by `deepseek-flash-v4.1-1017` (Jingjing).

---

Sticky Notes turns important replies, arbitrary text selections, or an entire conversation in
DeepSeek Harness into local Markdown notes. Notes live in the right sidebar, where you can reopen,
compare, rename, and insert them back into the composer — whole or by selection. Each note can also
open as a draggable, resizable in-app floating window, so several notes can be compared at once.

Standard LaTeX math in the body is typeset directly, and any note can be handed to DSH's native
Markdown preview on the right.

When a long conversation makes you scroll back for that table, checklist, or conclusion again and
again, this panel is your scratch pad.

## Installation

Requires DeepSeek Harness `>=0.2.1-rc.2 <0.4.0` (desktop and Web): both 0.2.x and 0.3.x are
supported, and the current verification environment is `0.3.0-rc.3`. No extra runtime dependencies.

The JavaScript of KaTeX 0.18.7 and a font-free copy of its official CSS are inlined into `client.js`: math
typesetting makes no network request and uses no CDN. Fonts are reused from the same-version KaTeX
fonts DSH already loads; when the host has none, math falls back to serif glyphs and stays visible.

`client.js` is now 450,752 bytes (KaTeX 0.18.7's JavaScript 272,715 bytes plus the font-free CSS
19,705 bytes), or 113,886 bytes after `gzip -9`. The previous version was 143,322 / 30,507 bytes, so it
grows by about 300 KiB (about 81 KiB compressed).

```sh
# desktop
dsh plugin --profile desktop add dsh-jingjing-sticky-notes

# Web (dsh web)
dsh plugin --profile web add dsh-jingjing-sticky-notes
```

Or use **Plugins → Add plugin** in the app and enter the package name `dsh-jingjing-sticky-notes`.

You can also install the same code from GitHub (for example to follow the latest commit, or when npm is unavailable):

```sh
dsh plugin --profile desktop add "git+https://github.com/tryqylz/dsh-jingjing-sticky-notes.git#main"
```

See [technical details](https://github.com/tryqylz/dsh-jingjing-sticky-notes/blob/main/docs/technical.en.md) for the local development setup, storage layout and configuration.

## Preview

![Animation: save a sticky note, browse the sidebar, compare notes in floating windows, and insert them back into the conversation](https://raw.githubusercontent.com/tryqylz/dsh-jingjing-sticky-notes/main/docs/images/demo.gif)

*Save as a note → browse in the sidebar → compare in floating windows → insert back into the conversation.*

### Notes list beside the conversation

![Chat with the sticky notes list in the right sidebar](https://raw.githubusercontent.com/tryqylz/dsh-jingjing-sticky-notes/main/docs/images/notes-panel.png)

*Conversation on the left, notes panel on the right: Workspace / Session / Global views, with favorite, float, insert, visibility and delete actions on every card.*

### Note detail

![Note detail with the insert action bar](https://raw.githubusercontent.com/tryqylz/dsh-jingjing-sticky-notes/main/docs/images/note-detail.png)

*Edit the title and body, then use the action bar to insert the whole note or a selection, insert it as a file, copy it, switch its scope, open the native preview, or move it to the recycle bin.*

### Floating notes

![Two floating sticky notes above the conversation](https://raw.githubusercontent.com/tryqylz/dsh-jingjing-sticky-notes/main/docs/images/floating-notes.png)

*Open several floating notes to compare long content; they can be dragged, resized, and docked back into the sidebar.*

## Features

### Capturing
- **Capture a reply**: the note icon under every assistant reply. The Host reads the original text
  from the session log instead of scraping the DOM, so Markdown is preserved exactly;
- **Capture a selection**: select text in the conversation and click "Pin note" beside the native
  Quote action in DSH's selection pill. Inside the chat transcript the fragment is rebuilt as
  Markdown from the rendered DOM (headings, lists, task checkboxes, code fences, tables, quotes,
  links and inline formatting); for the exact source capture a whole reply instead. Regions without
  the native quote pill, such as sidebar file previews, keep their own floating capture button;
- **Capture the whole chat**: one click in the notes toolbar folds the visible user/assistant text
  into a single excerpt note.

### Notes panel (right sidebar)
- Three views: **Workspace** (the default — every note collected in the workspace, grouped by
  source chat), **Chat** (only the current chat), and **Global** (across chats and workspaces).
  Search and a note count are included;
- In the workspace view, groups whose source chat is archived sink to the bottom and carry an
  "Archived" chip; a banner above the list moves those notes to the recycle bin in one action;
- Each note is a capsule card: title + one-line snippet + time on the left, a 3×2 action grid on the
  right, separated by a single dashed vertical rule;
- **Inline actions**: favorite, open in a floating window, insert into chat, toggle visibility, move
  to the recycle bin (two clicks, resets after 3 seconds) — no need to open the detail view;
- **Favorites first**: favorited notes are pinned to the top inside their group; groups follow by
  the newest note, with archived groups last;
- A "Recycle bin" entry sits at the end of every list.

### Detail view
- The action bar sits at the top: insert whole note, insert selection, insert as file, copy,
  make global / move to workspace, native preview, move to the recycle bin;
- Edit title and body with a Markdown preview, and switch visibility;
- The "Open in floating window" button in the title row turns this note into a floating window.

### Math
- Standard LaTeX in the body: inline `$…$` and `\(…\)`; the opening delimiter of a block `$$…$$` or
  `\[…\]` must start its line (the closing one may end the same line), while a `$$…$$` in the middle of
  a line is typeset as display math;
- Typeset with KaTeX 0.18.7, reusing the same-version KaTeX fonts DSH has already loaded;
- `$` inside code fences and inline code stays literal; `$5-$10`, `$HOME/$PATH` and `$a=$b` are not
  treated as math;
- Invalid TeX shows as red source text that stays selectable; a single formula over 4096 characters, or
  a page without KaTeX, falls back to code styling — the rest of the note still renders;
- KaTeX only: dsh-ui / GenUI fences are not rendered and appear as plain code blocks, both in the panel
  and in the native preview.

### Floating notes (new)
- The "Open in floating window" action on a card or in the detail view opens the note as its own tab
  and floats it above the conversation; dragging a note tab out of the right sidebar floats it too;
- Drag the title bar to move it, drag the bottom-right corner to resize, use the dock button to put
  it back into the right sidebar, or the close button to remove it. DSH saves the rectangle per
  session and restores it after a reload/restart;
- Several note windows can be open at once for comparison. Floating notes are **read-only**: copy,
  insert whole note, and insert selection still work, but edit in the detail view;
- The floating toolbar also has a "Native preview" button, so there is no need to go back to the
  detail view;
- The notes toolbar has a "Close all floating notes" button that closes every note float of the
  current session at once — the recovery path when a window was dragged off screen;
- Floats belong to the current session; they hide when you switch chats or open a global page such as
  Settings, and come back with the chat.

### Native preview
- "Native preview" in the detail action bar and in the floating toolbar hands the note's `.md` file to
  DSH's native document preview on the right; the button tooltip says dsh-ui fences show as code blocks;
- Math, images, GFM tables, code highlighting and frontmatter fields are rendered by the host; the
  plugin does not duplicate them;
- The opened preview is a read-only host view: insert back, floating compare and favorite stay in the
  notes panel;
- dsh-ui fences appear as plain code blocks in the native preview;
- Workspace and global notes both get the button. A missing source chat falls back to the current chat.
  Whether a file outside the workspace can be read is up to the host: the host reports a read failure in
  the preview panel itself, and the plugin side shows "Could not open the native preview";
- Without a file path, or when the host has no `openResource`, the button is hidden; failures to build
  the address or open it show a toast.

### Recycle bin
- Deleting a note moves it into the recycle bin first: workspace notes go to that workspace's
  `.trash/`, global notes to the global `.trash/`; each note can be restored;
- "Empty" permanently deletes the notes in that bin. The confirmation states that files are really
  removed and cannot be recovered — it is the only irreversible notes action.

### Inserting back into the conversation
- **Insert whole note**: appends `## Title` plus the body to the composer;
- **Insert selection**: appends only the fragment selected in the detail view;
- **Insert as file**: appends the absolute path of the note file so the model can read it.

### More
- Every note is a local `.md` file with frontmatter — editable in any editor, friendly to Git;
- Markdown rendering: headings, lists, task checkboxes, tables, code fences, quotes, links, bold,
  italic and math. Content is escaped before rendering; links are limited to `http(s)://`, `mailto:`,
  `#`, and `/`;
- **Multilingual**: the UI follows DSH's language switch (Settings → General → Language) between
  Chinese and English live, with no reload; error messages and generated "whole chat" content follow
  the active language too;
- **Keyboard and a11y**: Tab focus, `aria-label` / `aria-pressed`, visible focus rings, and
  `prefers-reduced-motion` support.

## Usage

1. Open the notes panel: click the note icon next to the chat title, or the "Sticky Notes" tab in the
   right sidebar;
2. Capture content: the reply icon / "Pin note" in the native selection pill in chat / the floating
   button in file previews and other regions / "Save whole chat" in the toolbar;
3. Act directly in the list, or open a card to read the full Markdown; the workspace view groups
   notes by source chat, and archived chats carry an "Archived" chip;
4. Insert it back with "Insert whole note", "Insert selection", or "Insert as file";
5. For full native rendering (math, images, tables, highlighting, frontmatter), click "Native preview"
   in the detail view or in the floating toolbar;
6. To see several notes at once, click "Open in floating window" on a card; floats can be moved,
   resized, and docked back into the sidebar;
7. If a floating window was moved out of sight, return to the notes panel and click "Close all
   floating notes" in the toolbar;
8. Deleted notes wait in the recycle bin at the end of the list — restore them one by one, or empty
   the bin after the warning.

## More documentation

- [Technical details](https://github.com/tryqylz/dsh-jingjing-sticky-notes/blob/main/docs/technical.en.md): storage layout, file format, configuration, development, compatibility and known limits

## Feedback

- Bugs and feature requests: <https://github.com/tryqylz/dsh-jingjing-sticky-notes/issues>
- If this plugin helps you, a Star is appreciated ⭐

## License

[MIT](https://github.com/tryqylz/dsh-jingjing-sticky-notes/blob/main/LICENSE) © 2026 tryqylz

Free to use, modify, distribute, and use commercially; keep the copyright notice and license text.
