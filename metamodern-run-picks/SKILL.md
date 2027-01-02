---
name: metamodern-run-picks
description: Use when someone needs to choose between options, look at finished work, comment on a spot in a picture, or give a go for one named step, and when a project should get a picks page (also called pick pages or a decision page). Also use to add Picks to a new or existing project, to read, record or act on submitted picks, and when a message says picks were submitted. Also use when someone wants to try something before they choose, such as "make this a prototype". Also use to tell someone what was done for them, to show where every branch stands, and for the inbox and the board. Covers the page, its questions, rounds, delivery back to the Claude Code or Codex conversation that asked, the decision record, phone access and the project's colors.
---

# Metamodern Run Picks

## Purpose

Put a decision in front of the person who makes it, on one page: the options side by side as pictures, a recommendation, and a place to pick, comment and say no. The answers come back to the conversation that asked, and stay in the project as a readable record.

One engine lives in this skill. A project holds only `picks.config.json`, its topics and the hook entries, so every project gets fixes when the skill updates.

`picks` below means `node <this skill's folder>/scripts/picks.mjs`, run from anywhere inside the project. It needs Node 22.13 or newer and installs nothing.

## Add Picks to a project

1. Look for `picks.config.json` in the project or a folder above. If it is there, Picks is set up.
2. If not, and the person asked for Picks or agrees to it, run `picks init --person "<name>" --name "<project>"`. Add `--accent "#RRGGBB"` when the brand has one color for what acts. Show `--dry-run` first when the project has other people's settings in it. It adds hook entries to `.claude/settings.json` and `.codex/hooks.json`, a short block to the instruction file, and ignore rules. It keeps everything already there.
3. Read [Install and settings](references/install.md) for topic folders, phone access, colors and removing it.

A project that already has its own picks system keeps it. Move it only when the person asks.

## Decide whether to make a page

Make a page when seeing options side by side changes the answer, when finished work needs a look, or when one named step needs a go. Ask in the conversation when a sentence settles it. Handle routine details yourself and list them under `calls`. A comment on one frame of a design belongs in the design tool.

Read the project's decision log first. Do not ask what is already settled.

When the person says something like "make this a prototype" or "can I try it?", in a conversation or a comment, that is the ask: make one with [Prototypes](references/prototypes.md). Without being asked, make one only when the choice is about how something moves or follows a finger, and pictures can't show the difference.

## The home page

The link without a topic opens three tabs. `picks link` prints it.

- **Inbox.** What needs the person comes first and opens in place. Then what can wait, answers they never sent, and what was done for them. An ordinary topic needs them only while one of its questions is in `waiting`.
- **Board.** How the work is going, read from Git: what is being worked on, what is finished, by day, and what is on hold and why. It shows only when `picks.config.json` has `board`. Nobody moves a card.
- **Decisions.** What they decided, in their own words, and the rules they set.

For one thing that needs no page of its own, use an ask: `picks new <topic> --ask <kind> --area "<whose work>"`.

| Kind | Use it for | Fill in |
| --- | --- | --- |
| `finished` | A design or piece of work that is ready | `pictures`, `for` with the step a yes allows, `branch`, new names in `ask.names` |
| `question` | One short choice | Two or three options. Pictures are optional |
| `words` | Text that leaves the project | The exact text in `ask.quote`, and `for` |
| `told` | Something done or under way that needs no answer | `items` or `pictures`, then `picks progress` |

Then `check` and `connect` it like any topic. After a yes, keep `picks progress <topic> "Checks running"` true, and finish with `--done`. If it is on hold, `progress` refuses. Take no further step until the person lets it go on.

The person can cancel a question or answers they never sent, when they have moved on. No message comes. `picks open` and `picks record` list what was canceled. It is neither a yes nor a no: do not wait for it, act on it or ask it again. If your work cannot go on without it, say so in your conversation and take up something else. A new decision is a new question.

Hold, Go on and Put back reach you as a submitted round with a `go`. Do what its `for` says, then say with `progress` what happened. When a check changes how a finished thing looks after a yes, raise the round and ask again with both pictures.

Give each branch its title and area once, when it starts: `picks branch <name> --title "Title" --area "Checkout"`. Git supplies the rest. A branch inside another one is shown as part of it, so title the one that brings several together. Add `--waits <branch>` only when something else must join first. When nobody is working on it, say `--state hold`, or `--state finished` when nothing is left to do. Both end by themselves with its next commit. Give `--why "One sentence"` with a hold. `--state out` means it went into main and was taken out again.

A titled branch goes under Finished by itself once main has it, so write its title for the person who will read it there: what someone can now see or do, not the branch's name. Add a picture with `picks finished <branch> --picture <file>`. For work whose branch is gone, `picks finished <id> --title "Title" --area "Checkout" --commit <commit>`.

`picks rules` prints the rules the person set. A rule that is on counts as their yes for what it names, and nothing beyond it.

## Make a round

1. **Find the topic.** One topic is one subject, with one page and one link through every round. `picks open` lists what is waiting. Reuse a topic when the subject is the same. Use `picks new <topic>` when it is not. One conversation owns a round.
2. **Read the last submission first.** Record it (below) before you raise `round`. Keep every earlier question, option meaning and picture as it was.
3. **Make real choices.** When there is something to see, use real renders at the same size, with the same content, so only the decision differs. Every option should be one you would build. Recommend one and say why in its words, except while exploring.
4. **Write `questions.json`.** Follow [Questions](references/questions.md). One decision per question. Raise `round` by one and append. A question whose meaning changed gets a new id, and the old one gets `replacedBy`. A finished thing shown again says what's new in `changed`.
5. **Check it.** Run `picks check <topic>`. It checks the file, then uses a copy of the page in a real browser at five sizes, in Light and Dark. Then open the pictures in the topic's `working/check/` and look at each one yourself. A passing check does not say the pictures are right.
6. **Connect it.** Run `picks connect <topic> "<short conversation name>"` from the conversation that is asking. It starts the page and prints the link. In a project whose person answers in an app, that is the app's address. When it isn't, a line under it says why.
7. **Share the link in your reply.** Say what needs an answer, what waits for it and what goes on meanwhile. Then keep working on what does not wait.

Share the link exactly as `connect` or `link` prints it, and never build one yourself. Never put it in a file. It can hold a private device name.

## When picks arrive

Picks reach you as a message from the hook, a resumed conversation or pasted text that ends with `Picks · <topic> r<round>`. See [Rounds and recording](references/rounds.md) for each case.

1. Read the whole snapshot the message names: picks, notes, picture comments, Keep going and No.
2. Run `picks record <topic> --seq=<revision>` with the exact revision from the message. It prints every answer, draws a cut-out of each picture comment, and writes `picks.md` and the decision log.
3. **Say right away what you understood, before you start the work.** One or two sentences: what they picked, and what happens next. Someone who sent an answer and hears nothing doesn't know it arrived. Save the words with their answer, and say the same in your conversation, with the number of notes and picture comments:

   ```bash
   picks reply <topic> <<'EOF'
   Got it: a message each morning. The first one comes January 1.
   EOF
   ```

   Always this way, with the quotes around `EOF`. Anywhere else the shell changes your words: "$12,500" becomes "2,500", and what is in backticks runs.
4. Open every cut-out before acting on its comment. When one changes what you understood, correct your words the same way. Unanswered questions stay open.
5. When that work is done, add it to the same answer, with `picks reply <topic> --did <<'EOF'`.

What each answer means:

| Answer | Do this |
| --- | --- |
| Pick | Go this way. It sets direction. It does not approve a release. |
| Take further | On an exploring question: develop this idea. Nothing is settled. |
| Picked, done exploring | That question is settled. Do not explore it again unless the person reopens it. |
| Keep going | Develop this option further. It is not chosen yet. |
| Keep both | Carry both on, whole. Do not ask them to choose between the two again. |
| No | Drop this option. Do not bring it back. |
| None of these | Make new options from the notes. The message says so too. |
| Explore both, Explore options | Make a matching first version of each named path, then bring them back to compare. |
| Note or picture comment alone | It counts as an answer. Act on it. |
| Go | Do exactly the step named in `for`, once. Nothing more. |
| Not yet | Do not do that step. Ask again only when something changed. |
| "tried" after an answer | The settings they changed in a prototype. They belong to that option: build it that way. |
| Looks good | They looked at that finished thing and it's fine as it is. It is a look, never a go: see below. |

## Rules that hold every round

- Only a submission or the person's own words in the conversation are a decision. A saved draft, an open count or your recommendation is not.
- **Looks good is never a go.** It never publishes, releases, joins or sends anything, and it answers no question. It says one shown thing is fine as it is. A step that needs a yes still needs a `go`. When it comes by itself, there is nothing to record or reply to: go on with what was already agreed. If they take it back, a message says the thing is open again.
- **Finished work beside a question leaves the list with the answer.** It is marked `answered`, shown as "Sent with your answer". Something marked **cleared** left in a one-time clearing of an old backlog, and **removed** means they took it off the list because they didn't want to see it. In all three cases the person never said it looks good, so never report it as looked at, liked or approved.
- Put notes such as what you checked, or what differs from the picture they picked, in the question's own `why` or `items`. They are not finished work to look at.
- Never edit `answers.json`, `history/` or a submission. Never delete an answered question. Never move a topic back a round.
- Never connect or record another conversation's round to get its link.
- Record a decision once. If the person says it in the conversation, write it in the decision log with the date and their words, and close the matching question with a new round.
- Never report that picks were sent, received or recorded without seeing it. "Check conversation" on the page means a send could not be confirmed. For Claude Code, Picks looks again after a minute and sends it once more if it is not there. If the page still says it, look in that conversation before asking anyone to send again.
- Starting the next round, open with `heard`: one line for each picture comment, with the person's words and what changed.
- Do not change the page's design per topic. A project sets its accent, its comment color and, if needed, one CSS file with its fonts.

## Limits

- The page runs on this computer while it is on. `picks connect` and `picks link` start it when it has stopped. It does not start by itself after a restart.
- Claude Code reads the hook at start. A conversation that was already open when `init` ran does not receive picks by itself until it is restarted. Use Copy my picks there.
- In T3 Code, picks go to the T3 thread and wait while T3 is closed. See [Conversations in T3 Code](references/rounds.md#conversations-in-t3-code).
- Phone access needs Tailscale, and the person runs the one command that changes it. See [Install and settings](references/install.md#phone-access).
- `check` and the cut-outs need a headless Chromium. Everything else works without it.

## Closeout

Report the topic, the round, what was decided, what is still open and where the record is. If the check could not run or a delivery was not confirmed, say so.
