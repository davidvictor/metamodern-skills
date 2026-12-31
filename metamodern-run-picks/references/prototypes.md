# Prototypes

Something the person can play with before they choose: a sheet that opens in two ways, a list that follows a finger. It is one small HTML file with every version in it.

## When to make one

**When the person asks.** "Make this a prototype", "can I try it?" or "I need to feel this", in a conversation or a comment, is the ask. They need no button and no form. Make it, and say when it will be there.

**Without being asked,** only when all of these are true:

- The choice is about how something moves, follows a finger, or goes from one step to the next.
- Pictures can't show the difference.
- The screens themselves are settled. Every change to a drawing means packing and trying again.

Never for layout, color or words. Those are pictures. Never more than one moment in each: a longer path is two prototypes, or a walkthrough of its own.

## How to make one

1. **Settle the moment.** Write the question, the versions, one line on what to try in each, and at most four settings. A setting is only for something nobody is sure of yet, named by what it does: "Bounce", not "Damping".
2. **Copy the example.** `assets/prototype/example/` in this skill has every part. Name the folder for its round, such as `r2-sheet`. Keep it with your work, not in the topic.
   - `recipe.mjs` gives back `{ play, html }`. It gets `screen(file, name)`, which turns an Elyx screen into HTML in Light and Dark, `font(…)`, which trims a font to the letters used, `picture(file)`, which makes one small, and `kit`. Every picture goes in through `picture(file)`, so its source stays known. With one that came in another way, a phone doesn't get the prototype. Without Elyx, write the HTML by hand.
   - `play` in the recipe also holds what the page from a link shows: `title`, `question`, `note`, `version` and `answer`, which says where to answer. Always give `answer`, because that page can't take one itself. `kind` is `one` or `several`. None of these go into the question.
   - `piece.css` has what a drawing can't say: how it fills other sizes, and what lies over what.
   - `piece.js` has the one moment. This is the real work. The kit brings springs, drags, throws and the messages. Layers keep their Elyx names as `data-name`. The first `set` arrives at the start: show that state without moving to it.
3. **Pack and try it:** `picks prototype <folder>`. It stops when anything points outside the file. Then it opens the prototype sealed, on every device, in both looks and every version, in Chrome's and Safari's engines: nothing breaks, also when it is tapped all over, nothing is asked of the network, nothing is wider than the screen. Without a browser it only packs and says "Not tried". Such a prototype isn't ready to show.
4. **Look at the picture it made, then play with it yourself,** with real drags and throws. The check finds nothing wrong with a card that can't be dragged.
5. **Say what it can't show.** It isn't the real app: dragging can be a little behind the finger, and glass, the keyboard and a tap you can feel are missing. If the question is about how something feels, somebody opens it on a real phone before the person decides.

It needs `elyx` for Elyx screens, `cwebp` for pictures and `pyftsubset` (fonttools with brotli) for fonts. Safari's engine is used when a Playwright here has it. The command says when it isn't.

**The goal is 300 KB when sent.** 3 MB is the most.

## Showing it

**From a private link,** which always works. A small server on this computer hands out `<folder>/out/<name>.html`, with a private network such as Tailscale in front:

- Only pages on a fixed list, only for reading, and never public. The person says yes to the address first, and nothing starts by itself at sign-in.
- Always with this header, which seals the page, also when it is opened directly: `Content-Security-Policy: sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:`
- Started so that it doesn't end with the session that started it. A page that went down with its agent looks broken to the person. Open the link again yourself right before you send it.
- Never from Picks' own address, where its code could read and save answers.

The question on the picks page shows still pictures and has the link in `why`.

**Inside the question,** only when an app that plays prototypes shows this project's picks, and the person or that app's manager says it is ready. Then set `"play": true` in `picks.config.json`. Until then `picks check` refuses `play`, because an app that doesn't know the field can stop taking answers for that question. Picks' own page never plays one. It shows the pictures and keeps the settings.

`picks prototype <folder> --topic <topic>` puts the file into the topic and writes `<name>.play.json`, the part for the question:

```json
"options": [{ "v": "a", "name": "It rises from the bottom", "img": "img/r1-a.webp", "try": "Throw the card up, down and halfway." }],
"play": {
  "format": "play/1", "file": "play/r1-card.html", "hash": "sha256-…",
  "devices": ["iphone", "duo-closed", "duo-open", "duo-upright"], "looks": ["light", "dark"],
  "knobs": [
    { "id": "bounce", "name": "Bounce", "kind": "range", "min": 0, "max": 0.6, "step": 0.05, "value": 0.2, "says": "with bounce at {value}" },
    { "id": "day", "name": "Day", "kind": "choice", "value": "usual", "options": [["usual", "Usual"], ["busy", "Busy"]], "says": { "busy": "on the busy day" } },
    { "id": "dim", "name": "Dim the list", "kind": "switch", "value": true, "says": { "off": "without dimming" } }
  ],
  "pictures": ["play/pictures/1f0c….webp"]
}
```

- It works on `one`, `several` and exploring questions. The options are the versions, and each still needs its picture, for when the prototype can't open.
- `says` is how a setting reads in the answer. It is optional.
- Keep a `choice` to about seven options with short names. More, or longer ones, take extra rows and push the other settings down.
- `pictures` lists every picture inside the file. When one of them may open only on the Mac, or the list is missing, so may the whole prototype. The command writes it, and says so when that is the case. Don't add to it by hand.
- A new version gets a new file name.

## What comes back

The settings the person changed come with the options they picked, kept going or wrote about, in `tried`. The record says them in words: "A · Follows; tried: A with bounce at 0.35, on the busy day". So "too bouncy" comes with how bouncy it was. Trying something is never an answer by itself. "On an earlier version" means the file has changed since, and the settings are given as they were sent.

## For an app that plays them

- `/data` has `keepsTried: true` when this Picks keeps settings, and `plays`: for each prototype, whether it is still the file the question names (`ok`), its `size`, and whether a phone may have it (`phone`).
- `/picks/<topic>/play/<question>` gives the exact file, only as a download, with its `X-Play-Hash`. `?for=phone` asks by the phone's rule: `403` means only on the Mac, and only an answer with `X-Play-For: phone` was checked. `409` means the file isn't the one the question names.
- Open it in a frame with `sandbox="allow-scripts"` and never `allow-same-origin`, at an address that has nothing else, with the header above.
- The app sends `set` with `choice`, `knobs` and `look`, all three every time, and `reset`. The prototype sends `ready` with `format`, `state` with `changed`, `problem` with a short `text`, `touch` for every finger that lands on it, so a tap with two can send it twice, and `controls` for a tap with two fingers. Take them only from that frame, and never show their text as your own words.
- Save the draft before opening one. An endless loop in a prototype can stop the page around it, and only a reload helps.
- Send `tried` with the answer: `{ "<question>": { "hash": "…", "choices": { "a": { "knobs": { "bounce": 0.35 } } } } }`. A save without `tried` keeps what was there. `{}` takes it out.

## What a prototype can't have

A pinch of its own. The player needs two fingers for its controls, and a pinch would zoom the page around the prototype, so it is kept from doing anything.

## What went wrong before

| What happened | What to do |
| --- | --- |
| A card couldn't be dragged, because its own code rewrote its style | Change single styles, never `style.cssText` |
| On an open Duo the screen sat a third off to the side, and the check passed | Look at the picture of every device |
| Names were cut off on narrow sizes | Look at the longest name on the smallest size |
| Code made from text, storage and changing the address did nothing | They don't work when sealed. Keep everything in memory |
| Fonts were most of the size | Only the letters used |
| One bold word in a sentence lost its bold | The converter gives a text one style. Fix it in `piece.css` |
| The prototype drew a clock under the phone's real one | Leave the status bar out |
| Someone was playing while the page was replaced with a broken one | Try a new version at another address first |

Tried so far: Safari's and Chrome's engines on a Mac, and real touches in Chrome's. Nobody has tried one on a real phone yet. Nobody has tried the kit with VoiceOver, on an older phone, or with sound, a camera, a map or typing.
