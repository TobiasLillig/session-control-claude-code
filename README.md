# Session Control for Claude Code

**A Stream Deck plugin that tells you when Claude is waiting for you.**

[![Support me on Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20me-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/tobi_mit_1000_ideen)

You hand Claude a task and get back to your own work while it thinks. Then Claude needs your OK to run a command, or has a quick question, and nothing happens. Claude waits, you keep working, and twenty minutes later your project hasn't moved.

Session Control puts every Claude Code session on its own Stream Deck key. The moment Claude needs an approval or has a question, the key blinks red. One press opens exactly that chat in the Claude desktop app.

![Every session at a glance](media/gallery-1.png)

## Features

- **One key per session:** title, model, effort, permission mode and a context window bar
- **Live status:** 🔴 waiting (blinks, shows how long), 🟡 working, 🟢 done, ⚫ ready
- **One-press jump:** opens the session in the Claude desktop app
- **Waiting key:** counts what needs you and jumps to the session that has waited longest. You choose what it does when something is waiting (jump to the chat or open the Claude profile) and when nothing is (open the Claude profile, open your last session, or do nothing).
- **Bundled "Claude" profile:** 10 session keys, a waiting key and a back key
- **Display options per key** and **English / German** UI
- **Local only:** the plugin listens on `127.0.0.1` and sends no data anywhere

![Never miss an approval](media/gallery-2.png)

## Requirements

- Windows 10 or later (macOS is not supported yet)
- Stream Deck app 7.1 or later
- Claude desktop app with Claude Code (Code tab)

Sessions started in a terminal show their status too, but jumping to them only works for desktop app sessions.

## Install

1. Download `io.sessioncontrol.claudecode.streamDeckPlugin` from the [latest release](../../releases/latest).
2. Double-click it. The Stream Deck app installs the plugin.
3. Drag a **Claude Session** key onto your deck (category "Session Control for Claude Code").
4. Click the key and press **Set up** in its settings. This adds the hooks to your Claude Code settings (`~/.claude/settings.json`). A backup of the file is made first and your other entries stay untouched. The same button removes the hooks again.
5. Done. Running and new sessions appear on your keys.

Add more **Claude Session** keys for more sessions. They fill up row by row. Or use the bundled **Claude** profile.

## How it works

Claude Code [hooks](https://docs.claude.com/en/docs/claude-code/hooks) send events (prompt submitted, tool use, permission request, stop, …) via HTTP to the plugin on `127.0.0.1:47321`. The plugin always answers with an empty response, so it never makes decisions for Claude. It also reads the local session files of Claude Code and the desktop app for titles, model and status after a restart, and the session transcript for the context size.

Jumping uses the desktop app's `claude://` links. These are not an official, documented API, so a future app update may break them.

## Build from source

Requires Node.js 20+.

```sh
npm install
npm run build        # bundles src/ into io.sessioncontrol.claudecode.sdPlugin/bin/plugin.js
npm run link         # links the plugin folder into the Stream Deck app (restart the app afterwards)
npm run profile      # regenerates the bundled Claude profile
npx streamdeck pack io.sessioncontrol.claudecode.sdPlugin -o dist   # builds the .streamDeckPlugin file
node scripts/make-media.mjs                                       # regenerates the images in media/
```

| Path | What |
|---|---|
| `src/plugin.js` | Stream Deck actions, key slots, hook receiver |
| `src/sessions.js` | Session state machine (hooks + local session files) |
| `src/render.js` | Key images (SVG) |
| `src/hooks.js` | Installs / removes the hooks in `~/.claude/settings.json` |
| `io.sessioncontrol.claudecode.sdPlugin/` | Manifest, property inspectors, icons, profile |

## Support

Session Control is free. If it saves you time, you can buy me a coffee on [Ko-fi](https://ko-fi.com/tobi_mit_1000_ideen). Bug reports and ideas are welcome as [issues](../../issues).

## Disclaimer

This is an independent project. It is not affiliated with, endorsed by or sponsored by Anthropic or Elgato. "Claude" and "Claude Code" are trademarks of Anthropic. "Stream Deck" is a trademark of Corsair / Elgato.

## License

[MIT](LICENSE)
