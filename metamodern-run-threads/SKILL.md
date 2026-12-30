---
name: metamodern-run-threads
description: Use when a project runs more than one long-lived Claude Code or Codex conversation and they need to know who looks after what. Covers setting it up in a new or existing project, adding or replacing a manager, starting a worker, when to message another conversation, what to bring to the person and what to just do, and handing a full conversation over to a new one. Also use when conversations send each other too many messages, wait on the same question, edit the same files or ask for permission too often.
---

# Metamodern Run Threads

## Purpose

Each piece of work has one conversation that looks after it, called its manager. Managers read shared facts in place of sending status, message each other only when something changes for the other, and bring the person only what is theirs to decide.

The base rules live in this skill, so every project gets the same ones and gets improvements when the skill updates. A project holds only its managers' pages and its own rules, which win where they differ.

`threads` below means `node <this skill's folder>/scripts/threads.mjs`, run from anywhere inside the project. It needs Node 22.13 or newer and installs nothing.

## The shape

| Kind | What it does | How many |
| --- | --- | --- |
| Coordinator | Keeps the order of work, settles disagreements, and looks after anything without a manager. Does not relay messages. | One |
| Manager | Looks after one area for good: its files, its questions and its finished work. | One for each area |
| Worker | Does one job with its own branch, for one manager, then ends. | At most two for each manager |

Set it up only when there is enough going on: three or more conversations that last for days. With fewer, one conversation is simpler.

## Set it up in a project

1. Look at the conversations and the folders first. Work out which areas exist and who touches which files. Show the person the list of managers, in plain names, before writing anything.
2. When the person agrees, run `threads init --person "<name>"`. Show `--dry-run` first when the project has other people's settings in it. It adds a `threads/` folder, a short marked block in the instruction file and one hook each in `.claude/settings.json` and `.codex/hooks.json`. Codex runs a project's hook only after the person trusts it once. It keeps everything already there.
3. Add each manager: `threads add "Checkout Manager" --owns "src/checkout,tests/checkout" --about "everything between the cart and the receipt"`. Then fill in the rest of its page.
4. Run `threads check`. It names files two managers both own, and pages that miss something.
5. Put rules that hold only in this project in `threads/README.md`, under Rules of this project. Do not copy the base rules there.
6. Each manager's conversation runs `threads claim "Checkout Manager"` once. After that the hook gives it its page whenever it starts, is reopened or is shortened. The claim goes by the conversation's own id, so renaming it changes nothing. In T3 Code it goes by the T3 thread, which stays the same when T3 starts a new session in it. A claim made before a conversation moved to T3 still holds.

Renaming, moving, messaging or archiving existing conversations needs the person's yes. Start with a few managers, and add the rest once it helps.

## Link them in Claude

- Managers stand alone at the top level. Claude wakes a conversation each time one it started ends a turn, so managers started by the Coordinator would wake it all day.
- A worker is started by its manager and sits under it. There the wake-up helps.
- Give all managers the same permission mode. Claude can hold a message for approval when two differ.
- Moving a conversation out from under another cannot be undone. Ask first.

## Link them in T3 Code

- T3 runs Claude Code and Codex, and starts a closed conversation again when a message arrives. Send with T3's own thread tools.
- Do not open the same conversation in its old app as well. It would run in two places.
- When T3 gives a manager's thread a new session, run `threads claim` once more there. It needs no `--replace`. Claude is reminded to. Codex is not, because T3 does not tell its hooks which thread they run in.

## While working

Follow [the base rules](references/rules.md). In short: stay in your files, keep facts where others can read them, message only when it changes something for the other, ask the person only what is theirs, and never make up a yes.

Use `metamodern-run-picks` for the person's side when it is there: finished designs, questions and words to send wait in one inbox, and the board shows where every branch is. Without it, ask in the conversation.

## Check whether it helps

Before starting, count a normal day: messages between conversations, how many went to the busiest one, and how often the person was asked. Count again after three working days. If it is not better, take the rules out and keep the names.

## Closeout

Report which managers exist, which conversations claimed them, what `threads check` found, and what still waits for the person's yes.
