# Install and settings

## What init adds

| File | What changes |
| --- | --- |
| `picks.config.json` | New. The project's name, person, topics and colors. |
| `.claude/settings.json` | One hook entry each for PostToolUse, Stop and UserPromptSubmit. |
| `.codex/hooks.json` | One hook entry each for PostToolUse and Stop. |
| `AGENTS.md`, or `CLAUDE.md` when it stands alone | A short marked block that says when to use Picks. |
| `.gitignore` | A marked block for local pictures and write locks. |

The hook line is the same in every project and holds no path from this computer. It starts Node only when a submission is waiting. Run `picks init` again after moving or updating anything. It changes only its own entries.

Leave out parts with `--no-hooks` or `--no-instructions`. Without hooks, a busy conversation is not reached. Use Copy my picks.

After `init`, restart open Claude Code and Codex conversations. Codex asks the person to trust the hook once.

## picks.config.json

```json
{
  "format": "metamodern-picks/1",
  "name": "Harbor Books",
  "person": "Sam",
  "topics": ["picks"],
  "theme": { "accent": { "light": "#2E5E63", "dark": "#7FB7B5" } }
}
```

| Field | What it does |
| --- | --- |
| `name`, `person` | Shown on the page, in the record and in messages. |
| `keeper` | Who looks after the page, such as `"Website Manager"`, when more than one conversation uses it. Then `connect` and `link` say that this one moves the page to a new version, and `picks start` only does it with `--move`. It always starts a page that is off. |
| `topics` | Folders to look in, up to four levels deep. A topic is `<folder>/<topic>/questions.json` or `<folder>/**/<topic>/picks/questions.json`. Topic names are unique in a project. |
| `log` | The decision log's path, or `false` for none. Name a `.mjs` file to keep the project's own log. Its default export gets `{id, round, seq, title, answers: [{title, answer}], record}` and returns the line to print. |
| `start` | A program inside the project that starts its page, for a page that is part of something bigger, such as a service that serves more. `start`, `link` and `connect` run it when the page isn't up, with no arguments. It ends with 0 once the page is starting, and leaves one that is up alone. If it fails, they say why and open nothing in its place. |
| `checks` | A `.mjs` file with rules only this project has. Its default export gets the questions and `{id, home, dir, answers}`, and returns `{problems, notes}`. `check` adds them to its own. |
| `skill` | The project's own skill for Picks, when it has one. A submitted round names it in place of this one. |
| `exploreFirst` | `true` when design questions explore until the person narrows them. |
| `board` | `true` to show this repository's branches, or `{"repo": "folder", "main": "main", "small": 15, "quiet": 4}`. `repo` is a folder in the project. `small` is how many files a small piece changes at most. `quiet` is how many days until a branch counts as still. `tools` is a list of areas that fold into one line, such as `["Tools"]`. `joins` is the area of branches that only bring others together. |
| `port` | The page's port. Each project gets its own by default. |
| `theme.accent` | One color, or one each for Light and Dark. It marks only what acts: the main button, a pick, the count. |
| `theme.onAccent` | The color of words on the accent. Worked out when left out. |
| `theme.mark` | The color of picture comments. Keep it different from the accent. |
| `theme.icon` | A square PNG, best at 512 pixels. It is the icon when someone adds Picks to a Home Screen. Fill the whole square, because the phone rounds the corners. Without one, Picks shows a placeholder. |
| `theme.share` | A PNG, best at 1200 by 630. It is the picture in a link's preview. Without one, Picks shows a placeholder. |
| `theme.tab` | The browser tab's own look: `open` and `done` are colors behind the count and behind the finished mark, and `mark` is an SVG on a 132 by 132 box. |
| `theme.css` | A CSS file loaded after the page's own. |
| `theme.fonts` | The project's font files that `theme.css` uses: WOFF2, WOFF, TTF or OTF. |

The page works out readable text colors from the accent. Without one it uses near-black on Light and near-white on Dark. Changes show on the next reload.

Keep the page quiet, so the pictures carry the design. Use `theme.css` for a font or a paper color. Run `picks check` on a topic afterward, because it catches CSS that breaks the page and a font that cannot load.

### A brand font

Name the font files in `picks.config.json`:

```json
"theme": { "css": "brand/picks.css", "fonts": ["brand/Harbor-Variable.woff2"] }
```

Then use each one in `theme.css` as `_fonts/` and its file name, without its folder:

```css
@font-face { font-family: "Harbor"; src: url("_fonts/Harbor-Variable.woff2"); font-weight: 400 600; font-display: swap; }
:root { --font-display: "Harbor", sans-serif; --font-body: "Harbor", sans-serif; }
```

`--font-display` sets headings and `--font-body` sets everything else. The page uses weights 400, 500 and 600, so name a variable font or one file for each weight.

The font needs a license that allows web use, because the page sends the file to the browser.

Only the named files are served, on this computer and on the phone page. Each must be a real font inside the project. A link that leads out of the project is refused. Fonts from other sites and fonts embedded in the CSS stay blocked.

## The server

`picks connect`, `picks link` and `picks start` start it in the background. `picks status` shows it and `picks stop` stops it. It listens only on this computer, answers only its own pages and runs one per project. After the skill updates, `picks start` moves the page to the new version. Run it when the person isn't answering, because an open page reloads. `connect` and `link` leave a running page as it is. `picks status` says when it is on another version.

On a Mac, macOS runs it, so it stays when the conversation that started it closes, and comes back after a crash. The job is a file in the project's private folder, not in LaunchAgents, and holds only the settings Picks needs, such as `PATH`. It never copies API keys. Where macOS won't take it, such as over SSH, and on other systems, it runs as a background process of its own. `PICKS_LAUNCHCTL=off` always does that.

It does not start after a reboot or a new login. Any of the commands above starts it again. A project with its own `start` is started by that, and `picks stop` stops the page but not a service that brings it back. Setting up a login service is the person's choice and is not part of this skill.

For an app's preview pane, run `picks start` and open the address it prints.

## Phone access

This uses Tailscale, so the page stays private to the person's own devices.

1. The person signs in to Tailscale on this computer and the phone.
2. Run `picks phone`. It saves this computer's Tailscale name and login privately and prints one command.
3. The person runs that command, or approves it. It changes how Tailscale serves this computer, so never run it unasked.
4. Open the printed address on the phone. `picks link` gives that address from then on, for the computer too.

The phone page takes one login on one address. It can read topics and the three tabs, answer, send, put things off, cancel, hold or put back, and turn rules on or off. It cannot park a topic, and it gives out only pictures a question shows and fonts the project names. Each project uses its own HTTPS port, so two projects do not collide. When a project keeps old pictures on another drive, with a link left in their place, add `--pictures=<folder>`. The phone then follows a link into that topic's own place there, and nowhere else. `picks phone --off` turns it off and prints the command that stops Tailscale serving it.

## Links that open an app

Some people answer in an app that shows the picks of several projects. Then the links can open that app instead of this page:

```bash
picks app --name "Name" --at=https://the-app.example/this-project
```

The app has to use these addresses: `<at>/waiting` for the project's list, and `<at>/<topic>` for a topic. A topic named `waiting` or `decided` is at `<at>/decision/<topic>`. The address is kept with the phone settings in the project's private folder, never in `picks.config.json`. `picks app` shows it, and `picks app --off` turns it off.

`picks connect` and `picks link` then print the app's address, and a waiting question on the Picks page has a link to it at the top. Nothing opens by itself. When the app sends someone to the Picks page because it can't show all of a topic, it adds `?from=app`, and the page leaves that link out. The Picks page keeps its own link, with a line that says why, when:

- the app doesn't answer
- nothing in the topic waits for the person, or it is parked
- no conversation is connected to the round
- the person has answers on the Picks page that aren't sent yet
- the person put the topic off
- the topic's folder really lies outside the project, or the app leaves the topic out. Name those with `--without=<topic>,<topic>`. They stay left out when the address changes, and `--without=` clears them

`picks start` still prints this computer's own address, for an app's preview pane.

## The browser for checks

`check` and the cut-outs look for a headless Chromium from this skill, the canvases skill or the project's own Playwright. If none is there, `picks install-browser` downloads one into the computer's cache folder. Ask before downloading.

## Run it when the computer starts

`connect` and `link` start the page when it is not running. To have it always there, let the computer's own login service run `picks serve --keep` in the project folder. It waits while another one runs, such as the one an update starts, and takes over at the same address when that stops.

## Move a project in that has its own Picks

Do this only when the person asks. Rehearse it on a copy of the project first, with `PICKS_HOME`, `PICKS_CLAUDE`, `PICKS_CODEX` and `PICKS_T3` pointing at stand-ins, so nothing reaches a real conversation.

1. Compare every topic before and after: rounds, answers, notes, picture comments, pictures, unsent drafts and deliveries.
2. Keep the address and the port, so links and open tabs keep working.
3. Move private drafts and deliveries into `requests/<topic>/<round>/` in the private folder that `picks status` prints. Each checkout has its own. Wait until no answer is on its way.
4. Leave small stand-ins for the old commands and the old hook. Open conversations keep using them.
5. Put rules only that project has in `checks` and `log`.
6. Write the way back, and try it.

## Remove it

Delete `picks.config.json`, the marked blocks in the instruction file and `.gitignore`, and the hook entries that name `metamodern-run-picks`. Run `picks stop` first, and `picks phone --off` if it was on. Keep the topics folder. It is the record of what was decided.

## Change the page itself

Its source is `assets/app` and its build is `assets/page`. Run `npm install` and `npm run build` there, then run the repository's tests. Change it only for a need that more than one project has.
