# Questions

A topic is a folder with `questions.json` and its pictures. `picks new <topic>` makes one. Two complete samples are in `assets/example/`, and `picks example` copies them into a project to try.

## The topic

| Field | What it holds |
| --- | --- |
| `title` | The subject, short. It names the page in the list and the record. |
| `kind` | `design` (the default) or `plan`. In a design topic every option shows a picture. |
| `round` | A whole number from 1. Raise it by one for new questions. Never lower it. |
| `date` | The day of this round, such as `January 5, 2026`. |
| `heading`, `lede` | The page's first line and one or two sentences under it. |
| `questions` | Every question from every round, in order. |
| `waiting` | The ids you cannot go on without, or `[]`. A `look` never waits. |
| `meanwhile` | What you are doing while the page is open. The page writes "Meanwhile: " in front, so start in lower case. |
| `after` | Optional. What happens once the answers are in, as a short list. |
| `noteFields` | Optional. Extra note boxes at the end: `{id, label, short}`. |
| `heard` | Optional. What you heard last round. See below. |
| `source` | Optional. Where the pictures came from: an https link, or `{label, url}` with either or both. |
| `design` | Optional. What the pictures were made from: `{branch, commit, screen}`. `screen` is the file, and can be left out. |
| `blocks`, `blocksTitle` | Optional. Short facts to read before the questions: `{tag, title, items, quotes}`. |
| `done` | `true` once the topic is finished. |

`parked` is written by the page and by `picks park`. Do not set it by hand. Neither is `canceled` in `answers.json`, which the page writes when the person lets go of a question.

## A question

| Kind | Use it for | Rules |
| --- | --- | --- |
| `one` | One choice | At least two options. Each `v` is one letter: `a`, `b`, `c`. |
| `several` | Any number of choices | At least two options. Each `v` is a short word. |
| `go` | Permission for one step | `for` names that exact step, starting with a verb: `publish the homepage to the private test address`. The page shows it as "Go means I will ...", and the record keeps it with the answer. No options. `goLabel` and `notYetLabel` change the button words. |
| `look` | Finished work to see | `pictures` or `items`. No options. `changed` says what is new since they last saw it, in up to 160 characters. |

Every question has a lasting `id`, its `round`, `kind` and `title`. `why` adds one line of context. `pictures` puts pictures above the options: `{img, caption, alt, maxWidth}`. `calls` lists small things you settled yourself. `layout: "rows"` shows each option as a wide row, which suits wide pictures. `source` works here and on an option too.

`play` puts something to play with into the question, and `try` on an option says what to try. See [Prototypes](prototypes.md). `picks check` refuses it until the project has `"play": true`.

An option has `v`, `name`, `img`, `alt`, `words`, and optionally `caption`, `maxWidth`, `source`, `design` and `rec: true` for the one you recommend. A `one` question has at most one recommendation.

Text takes `**bold**` and `[words](https://link)`. Nothing else is read as markup.

## Looks

The person taps Looks good, or writes a comment. Either takes that thing off their list, one thing at a time.

When they send an answer, the finished work that was on the page beside that question leaves the list too, marked "Sent with your answer". That is not a liking. Something added or changed since they saw the page stays, something they put back by hand stays until they look at it by itself or it changes, and so does everything in a round without a question. So use a `look` only for finished work. Notes such as "What I checked" belong in the question's `why` or `items`.

It comes back only when there is something new: the same `look` raised to a new `round`, or a picture that shows something else. New words, or the same picture saved again, bring nothing back. So replace a picture only when the work changed, and say what changed in `changed`. The page then shows "New version" with those words. Without them, it only says that it is a new version.

Everything that has left the list stays under Decisions, Finished work.

## Exploring

Mark a `several` question `"exploring": true` to find out what is worth pushing. Each option then has Pick, Take further, No and its own comment. Taking ideas further settles nothing. A pick settles that question and ends its exploring.

Show ideas that differ in kind, say what each is good at and weak at, and recommend none. An exploring question never goes in `waiting`. With `"exploreFirst": true` in `picks.config.json`, a design topic must explore until the person narrows it. Then put their words in `"narrowed"` on the question.

## Asks

An ask is a topic with one question that the person answers on the home page. `picks new <topic> --ask <kind> --area "<area>"` writes the shape. These fields go beside `questions`:

| Field | What it holds |
| --- | --- |
| `area` | Whose work it is. Ordinary topics can have it too, and it groups the board. |
| `ask` | `{kind, quote, names, habit}`. `quote` is the exact text that will go out. `names` lists new names. `habit` is `{id, rule}`: after five yeses in a row the page offers `rule` to the person. |
| `branch` | The branch this is about. It links the topic to its card on the board. |
| `builds` | Optional. What is built on it, shown before Put back. |
| `progress` | What happened since. Only `picks progress` and the page write it. |

## Writing them

- One decision per question. If the title needs "and", split it.
- Ask it as a question a person can answer by looking: "What should people see first?"
- Name options by what they are, such as "The harbor, edge to edge". Avoid "Option 2" and invented names.
- In `words`, say what the option does and what it costs. One or two sentences.
- Same screen, same size, same words in every option. Change only what is being decided.
- Quote the person where their words led to an option.
- A `go` is for steps that are hard to undo or that others will see. "Is this right?" about finished work is a `look`.

## Pictures

Paths start at the topic's folder, usually `img/<name>`. For a topic in a larger folder (`plans/site/home/picks/questions.json`) they start at that larger folder: `picks/img/<name>`.

- PNG, JPEG, WebP, AVIF, GIF or SVG, at most 1,600 px on the long side.
- A picture that moves plays on the Picks page. An app can show only its first moment. When the choice is about the movement, send a [prototype](prototypes.md), or say in the question that it moves and to open it on the Picks page. `picks check` names such pictures.
- A new picture gets a new file name. Never overwrite one that has comments on it.
- To name the parts of a picture, put `<picture>.pieces.json` beside it: `[{"name": "Header button", "x": 64, "y": 484, "w": 190, "h": 54}]`, in picture pixels. The record then says which part a comment points at.
- `init` keeps `img/` out of git, because renders are large. Run `picks init --track-pictures` to keep them in it.

## Plan topics

`kind: "plan"` is for ways of working, order and scope, where there is no screen to show. Questions also get Explore both and Explore options, which ask for a first version of each path before a choice.

A name and words are enough for an option when there is nothing to see. Show something only when it says what the words don't:

- **Steps in a row:** `"mock": "<span class=\"node\">Shop</span><span class=\"arrow\">→</span><span class=\"node\">Events</span>"`, with plain text in each step and nothing else. Every app that shows picks can show these.
- **Anything else to see:** a picture, in `img`.
- **A free HTML drawing** in `mock` shows only on Picks' own page. Another app can't show it, so the person can't answer there. `picks check` says so.

Drawing classes: `flow` with `node` and `arrow`, `mini` with `mbar`, `mline`, `w60`, `w40` and `dim`, `mcard`, `pages`, `chips`, `ordered`, `tag`, `muted`. A drawing uses the page's own colors, so it never reads as a design.

## The next round

Raise `round`, set the new `date`, `lede`, `waiting` and `meanwhile`, and append questions with the new round number. Leave earlier questions where they are. The page moves settled ones out of the way.

Start with `heard`, one line for each picture comment from the last round:

```json
"heard": [
  { "id": "r1-button", "cut": "working/marks/r1-opening-a-area1.png", "said": "Make this button larger", "did": "It is now 64 px tall, the same height as the search field." }
]
```

`said` is the person's own words. `did` is what changed. `cut` is the cut-out that `record` drew. The person can answer Not what I meant, and that comes before everything else in the next submission.

## Changing or retiring a question

Fix a typo in place. For any change in meaning, add a new question with a new id and set `"replacedBy": "<new id>"` on the old one. The old one leaves the page and stays in the record.
