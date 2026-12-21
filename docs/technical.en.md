# Technical details

[中文](technical.md) | English

[README](../README.en.md) keeps only the intro, installation, preview and usage. This document covers the storage layout, file format, configuration, development, compatibility and known limits.

## Card actions

```
┌─────────────────────────┊──────────────┐
│ Note title               ┊  ☆    ⧉    ↓   │
│ One-line snippet         ┊  ⊕    🗑        │
│ [Workspace] 14:20       ┊                │
└─────────────────────────┴──────────────┘
   ☆ favorite (pinned inside its group)
   ⧉ open in a floating window (move / resize)
   ↓ insert into the composer
   ⊕ switch global / workspace
   🗑 move to the recycle bin (two-step confirmation)
```

## Storage

Notes live in two places, and each store has its own recycle bin:

| Kind | Location | Notes |
|---|---|---|
| Workspace note (`scope: session`) | `<session working directory>/.dsh-notes/` | Shared by the whole workspace; can be backed up or versioned |
| Global note (`scope: global`) | `~/.dsh/sticky-notes/notes/` | Shared across every project |
| Workspace recycle bin | `<session working directory>/.dsh-notes/.trash/` | Notes deleted in this workspace; visible only here |
| Global recycle bin | `~/.dsh/sticky-notes/notes/.trash/` | Notes deleted globally; visible from every project |

> The package was renamed to `dsh-jingjing-sticky-notes` in 1.7.0; the storage paths above and the
> plugin's internal ids are unchanged, so notes already on disk keep working.

The session working directory comes from `SessionHeader.cwd` (the workspace path the session was
created in).

- **Workspace view**: every chat note in the current workspace directory (no longer filtered by
  `sessionId`), plus legacy chat notes stored in the global directory whose source chat resolves to
  this workspace;
- **Chat view**: narrows that set to the current `sessionId`;
- **Global view**: only `scope: global` notes;
- "Make global / Move to workspace" moves the file between the two directories. The archived mark
  comes from the DSH workspace registry's `archivedSessionIds`; when that is unavailable the mark and
  the bulk cleanup are hidden.

```
D:\Projects\some-project\.dsh-notes\          # workspace notes (directory name configurable)
├── 2026-10-21-issue-list-7f3a9c1d2e4b.md
└── .trash\                                  # workspace recycle bin
    └── 2026-10-20-old-note-4c2e1a9b8d7f.md

C:\Users\<you>\.dsh\sticky-notes\notes\        # global notes
├── 2026-10-21-shared-conventions-9a1c2b3d4e5f.md
└── .trash\                                  # global recycle bin
```

### File format

```markdown
---
id: "7f3a9c1d2e4b"
title: "Issue list"
scope: session
favorite: false
sessionId: "session-...."
sessionTitle: null
createdAt: 1761000000000
updatedAt: 1761000000000
trashedAt: 1761000009999
---

Body (the Markdown, saved as-is)
```

- `scope`: `session` (visible to the whole workspace) | `global` (visible everywhere);
- `favorite`: when `true` the note sorts first inside its group; older files without the key are
  read as `false`;
- `sessionId`: the source chat, used for grouping and the archived mark — retained even after
  switching to `global`;
- `trashedAt`: present only on notes inside a recycle bin; removed again on restore;
- Hand edits to frontmatter take effect on the next list refresh; broken files are skipped without
  hiding other notes;
- Older versions also stored workspace notes in the global directory. They still show up (visible
  from their own chat, and merged into the workspace view once the workspace resolves), and move to
  the project directory once edited or when visibility is toggled;
- Consider adding `.dsh-notes/` to the project's `.gitignore` (skip that if you want notes versioned;
  the recycle bin lives inside it too).

### Configuration

Override the row in the profile's `cordis.patch.yml` (a patch replaces the whole `config`, so restate
every key):

```yaml
- id: sticky-notes
  config:
    directory: ''                    # global note directory; empty = $DSH_HOME/sticky-notes/notes
    projectDirectory: '.dsh-notes'   # workspace note directory (scope: session), relative to the session working dir
    maxNotes: 2000
```

| Key | Default | Description |
|---|---|---|
| `directory` | `''` | Global notes directory; empty means `$DSH_HOME/sticky-notes/notes` |
| `projectDirectory` | `.dsh-notes` | Workspace notes directory (`scope: session`), relative to the session working directory |
| `maxNotes` | `2000` | Note count limit (checked on write) |

An absolute `projectDirectory` or one containing `..` falls back to the default `.dsh-notes`.

## Math rendering

Standard LaTeX in a note body is typeset by KaTeX 0.18.7 — the same release the DSH host page loads.
KaTeX's JavaScript (the official `dist/katex.min.js`) is inlined in `client.js`; the CSS is the same
release's official `katex.min.css` with every `@font-face` removed. Fonts are not shipped with the
plugin: formulas reuse the same-version KaTeX fonts the host page has already loaded (20
`@font-face` rules, family names unchanged). When the host has none, formulas fall back to serif
glyphs, stay visible and never throw. Script and styles are static inline text — no runtime
dependency, no network request.

Measured size (`client.js`, 2026-10-31): 143,322 → 450,752 bytes uncompressed (+307,430, about
+300 KiB), and 30,507 → 113,886 bytes under `gzip -9` (+83,379, about +81 KiB). The inlined KaTeX
JavaScript is 272,715 bytes and the font-free CSS is 19,705 bytes; hashes and byte counts live in
`vendor/katex.lock.json`.

Upgrade and verification: `node scripts/vendor-katex.mjs` fetches the package from the npm registry
again, verifies the sha256 values and rewrites the two inline spots in `client.js`;
`node scripts/vendor-katex.mjs --check` is read-only, with no network and no writes, and compares the
inlined JS/CSS with `vendor/katex.lock.json`. To upgrade KaTeX, update the `PACKAGE` fingerprint
constants at the top of `scripts/vendor-katex.mjs` (version, byte counts, sha256 values) first, then
run the default mode: it re-verifies the package, rewrites `client.js` and regenerates the lock.
Editing only the lock without the script is rejected by `--check`. `vendor/katex.lock.json` ships with
the npm package, so installed copies can verify the inlined assets too.

### Pipeline

1. **Fenced code first**: a block opened by three backticks or `~~~` is escaped and emitted as-is;
   `$` inside it is never math;
2. **Block structure line by line**: headings, rules, block math, tables, quotes, lists and paragraphs
   are tried in that order. A block formula needs its opening `$$` / `\[` at the start of a line; the
   closing delimiter may end the same line or a later one, and without one the text stays a normal
   paragraph and never swallows the headings, lists or code blocks below;
3. **Inline pass**: link destinations (`](url)`) and inline code are lifted into placeholder tokens
   first, then `$…$`, `\(…\)` and a mid-line `$$…$$` (typeset as display) are recognized. Math never
   reaches an `href`, and a `$` in a URL is never treated as a formula;
4. **Token, then escape**: the TeX source becomes a placeholder token before the text is HTML-escaped;
   KaTeX's HTML is restored last. That keeps `&` and `<` in TeX from being mangled by escaping and
   keeps KaTeX HTML out of link attributes. Restore order: links → inline code → math.

### Recognition rules

| Form | Rule |
|---|---|
| `$…$` | no whitespace after the opening `$`; must close on the same line; no whitespace before the closing `$`; nothing matching `[0-9A-Za-z_]` right after it |
| `\(…\)` | a matching backslash-bracket pair; the content goes to KaTeX |
| `$$…$$` | with `$$` starting a line it becomes a block; the closing delimiter may end the same line or a later one, and text after it renders as a paragraph; a mid-line `$$…$$` is display math too; runs of blank lines inside a block collapse to one newline |
| `\[…\]` | same, with a leading `\[` |
| `\$` | escaped dollar, emitted literally |

So `$5-$10` (the closing `$` is followed by a digit), `$HOME/$PATH` (followed by a letter) and
`$a=$b` are not math, while `$x$，` (followed by punctuation or CJK) typesets normally. Invalid TeX is
shown by KaTeX as red source text (`throwOnError: false`, content and copyability preserved); when
KaTeX is unavailable, a single formula exceeds 4096 characters, or rendering throws unexpectedly, the
spot falls back to code styling (`<code class="dsn-math-error">`) and the rest of the note keeps
rendering. KaTeX runs with `trust: false`, so commands such as `\href` / `\html` have no effect.

### Selection capture

When "Pin note" rebuilds Markdown from the rendered DOM, each rendered formula is read back from the
TeX source in `<annotation encoding="application/x-tex">`: display math becomes `$$…$$` and inline
math becomes `$…$`, so KaTeX's HTML structure never gets copied into the note.

In the chat transcript, "Pin note" is rendered to the right of Quote by the host's native
`conversation.chat.selection-actions` slot. The host owns visibility, placement and dismissal, so
there is no second floating overlay. The legacy `shell.overlay` button yields inside
`[data-chat-flow]` only while our native action is actually mounted in that pill. The fallback waits
for the pointer/Shift selection gesture to finish and yields immediately when the native action
mounts, so the old button never flashes before the native pill. Once the native pill has served a
selection, closing it with Escape, a right click, blur or an outside click does not restore the
legacy button for the same Range; fallback is only for selections that never received a native
entry. Streaming replies, selections spanning messages or multiple sources, and sessions where the
host does not offer the native pill keep the floating button. Non-chat surfaces such as sidebar
file previews, and older DSH versions without the slot, also keep it as a fallback.

## Native preview

The detail action bar and the floating toolbar both offer a "Native preview" button: the note's `.md`
file is handed to DSH's native document preview in the right sidebar. The button tooltip says dsh-ui
fences show as code blocks. Rendering is entirely the host's job (math, images, GFM tables, code
highlighting, YAML frontmatter fields); the plugin takes no part. The opened preview is read-only;
insert-back, floating compare and favorite stay in the notes panel.

The address is built by hand with the host's `sessionFileAddress` rules (no Harness client package is
imported):

```text
dsh-resource://file/session/<sessionId>/<path>
```

- every segment of `sessionId` and `path` is percent-encoded; `:` stays literal;
- `\` becomes `/`, and a leading `./` is removed;
- relative paths resolve against the workspace root; absolute paths are used as-is;
- without a file path (`note.path`), or when the host has no `openResource`, the button is hidden; a
  missing source chat (`note.sessionId`) falls back to the current chat id;
- workspace and global notes both get the button. A global note's file lives outside the workspace;
  the host's file read does not enforce workspace containment (only directory listing and watching
  do), so it may still open — whether it can be read is up to the host.

A click calls `ctx.get('sidebarRight')?.openResource(address)` without a `kind`: the host lets its
registry claim the address by pattern / `canOpen`, and `.md` lands on the text preview (`kind: 'text'`,
`fallback` tier), rendered by the host's Markdown renderer. `openResource` throws for an unclaimed
address, so the call is wrapped in try/catch: a failure shows a "Could not open the native preview"
toast and leaves the rest of the UI alone; a read error the host hits after opening is reported by the
preview panel itself.

Limits:

- dsh-ui / GenUI fences are plain code blocks in the native preview; this plugin only renders KaTeX;
- the preview is read-only; editing and insert-back stay in the notes panel;
- when the host has no `sidebarRight.openResource`, the button is hidden.

## Development

Source repository: <https://github.com/tryqylz/dsh-jingjing-sticky-notes>

For local development clone the repository, install it into a profile through a `link:`, and edit the
files here to change the running plugin:

```sh
git clone https://github.com/tryqylz/dsh-jingjing-sticky-notes.git
dsh plugin --profile desktop add link:D:/path/to/dsh-jingjing-sticky-notes
```

| File | Purpose |
|---|---|
| `index.js` | Host half: note service (13 Typert Remote endpoints), project directory resolution, session log capture, recycle bin and archived cleanup |
| `client.js` | Client half: sidebar panel (workspace groups / recycle bin), floating note tabs, capture affordances, Markdown renderer (including KaTeX math) and selection rebuild, native preview entry, insert-back, styles and copy |
| `scripts/vendor-katex.mjs` | KaTeX vendor script: by default fetches `katex@0.18.7` from the npm registry, verifies the sha256 values and rewrites the two inline spots in `client.js`; `--check` only verifies, with no network and no writes |
| `vendor/katex.lock.json` | KaTeX version plus sha256 values and byte counts for the tarball, JS and CSS, used for upgrades and audits |
| `lib/store.js` | Markdown store: frontmatter parse/serialize, ordering, store and recycle bin I/O |
| `lib/schemas.js` | Hand-written dependency-free request validators (no zod: a missing module there would take the Host down) |
| `lib/typert.host.js` | Host-side Typert manifest |
| `cordis.patch.yml` | Bundle declaration: plugin row and default config |
| `locale/*.json` | Localized plugin metadata (title / description) |
| `THIRD_PARTY_NOTICES.md` | Third-party notices: KaTeX 0.18.7 (MIT); fonts are provided by the DSH host and are not distributed with this plugin |
| `test/*.mjs` | Unit tests, Host/Client contract tests, and client smoke tests |

- **Host half** (`index.js`, `lib/*.js`, `cordis.patch.yml`, `package.json`) requires a **full client
  restart**;
- **Client half** (`client.js`) only needs a page reload; if an in-window reload does not re-run the
  plugin, reopen the chat page;
- No build step: the Client half is plain JavaScript served to the page as-is;
- Run tests: `node --test` (or `pnpm test`). Only Node's built-in `node:test` is used; no install
  required.

## Compatibility

- Targets DeepSeek Harness `>=0.2.1-rc.2 <0.4.0` (desktop and Web); both 0.2.x and 0.3.x are
  supported, and the current verification environment is `0.3.0-rc.3`;
- DSH 0.3 removed the `@deepseek-ai/dsh-session/surface` subpath export; the Host imports
  `deriveEventMessage` and `isAppendSurfaceEvent` from the `@deepseek-ai/dsh-session` package root;
- The Host uses only Node built-ins plus host-provided peer dependencies (`@deepseek-ai/cordis`,
  `dsh-session`, `dsh-typert-protocol`);
- The Client depends only on the host-injected `react` and bundles nothing extra; KaTeX's JS and
  font-free CSS are inlined in `client.js`, and math typesetting needs no network;
- Math fonts come from the host page; when the host has not loaded KaTeX fonts, formulas fall back to
  serif glyphs and stay visible;
- Native preview needs the host's `sidebarRight.openResource` and the host text preview registration;
  the button hides on older hosts.

## Known limits

- A note float is an in-app DSH floating pane, not an operating-system window: it cannot leave the
  DSH window, appear in Alt-Tab, or move to another display;
- Floats are saved per session: they hide when you switch chats or open a global page such as
  Settings, and return with the chat;
- Floating notes are read-only and never write note files; edits made in the list/detail view are
  re-read and shown automatically, and the refresh button in the float's toolbar re-reads manually;
- "Close all floating notes" closes the current session's note floats only; it never closes the notes
  manager tab itself;
- Floats come from DSH's right-sidebar docking layout (dockkit). When the host does not expose
  `openResource` / `float`, the float buttons hide and the list/detail views keep working;
- **Workspace view** shows notes from every chat in the same workspace — a visibility change from
  older versions, where chats stayed private. Use **Chat** when you only want the current chat;
- The archived mark and the workspace-view "Move to bin" bulk action only apply to the workspace
  view; global notes are never part of that bulk action and are deleted one at a time;
- The archived state comes from the DSH workspace registry. When it is unavailable (a host without
  the workspace feature), the mark is hidden and the bulk cleanup reports an error;
- Archiving is reversible at any time, but a note moved to the recycle bin is only recoverable until
  the bin is emptied; "Empty" really unlinks the files and cannot be undone;
- The workspace recycle bin lives in the project directory and is visible only there; the global
  recycle bin is visible from every workspace;
- If the session working directory is not writable (read-only mount, permissions), writes fail with
  an error; when the working directory is missing or the session header cannot be read, chat notes
  fall back to the global directory instead of being lost;
- Capture relies on the host's `sessionPersistence`; a very new chat that has not been flushed may not
  expose the reply text yet — send one message and capture again;
- "Save whole chat" joins the visible user/assistant text into one note and skips reasoning, tool
  calls, and tool output;
- "Pin note" rebuilds Markdown from the rendered DOM: headings, lists, code fences and tables survive,
  but the original markers (`*` vs `_`, reference links, footnotes, raw HTML) are normalized or lost,
  and a half-selected first/last block gets the marker of its heading / list / quote / code block.
  Use the reply capture button when the exact source matters;
- Note contents are never translated when the UI language changes — existing files stay as written;
- Only KaTeX math is rendered; dsh-ui / GenUI fences are not rendered and show as plain code blocks in
  both the notes panel and the native preview;
- Invalid TeX shows as red source text and keeps its content; a single formula over 4096 characters,
  a page without KaTeX, or an unexpected render throw falls back to code styling, and the rest of the
  note still renders;
- When the host page has not loaded the KaTeX fonts, formulas fall back to serif glyphs;
- The native preview is a read-only host view; insert-back, floating compare and favorite stay in the
  notes panel;
- A global note's file lives outside the workspace; whether it opens depends on the host's read
  permission. When the host cannot read it, the preview panel reports the error and the plugin side
  says the preview failed to open.
