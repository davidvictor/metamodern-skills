# Rounds and recording

## Where answers live

| Place | What it holds |
| --- | --- |
| `answers.json` in the topic | Submitted answers, by round. Written only by the page's server. |
| `picks.md` in the topic | The readable record, newest round first. Written by `picks record`. |
| `decisions.md` in the topics folder | One short entry per recorded round, with a link to its record. `log` in the config moves it or turns it off. |
| `working/marks/`, `working/check/` | Cut-outs and check pictures. Git ignores them. |
| `~/.metamodern/picks/` | Private to this computer: drafts of connected rounds, submissions, receipts, logs and phone settings. |

A connected round saves each tap as a private draft. The topic gets the answers only when the person sends them.

## A connected round

`picks connect` ties the round to the conversation that runs it. The page then has a Send button with two choices. Steer reaches a working conversation at its next step. Queue waits for its turn to end.

What the page shows, and what it means:

| On the page | Meaning |
| --- | --- |
| Submitted | The picks are saved and on their way. A working conversation's hook takes them at its next step. If none has after a few seconds, the server sends them itself and keeps trying. The page says when the conversation is closed, can't be reached, or is holding the message for the person's OK. |
| Sent | The message is in the conversation. For Claude Code, Picks looks for it in the conversation's own history. |
| Queued | Codex accepted the message. |
| Delivered | The hook handed the picks to the working conversation. |
| Recorded | `picks record` ran for that revision. |
| Check conversation | The send could not be confirmed. The picks may have arrived. Nothing is sent twice by itself. Resend looks for them first. |

An idle Claude Code or Codex conversation is told at once. A closed one resumes in its own history. A resumed conversation runs without anyone at the keyboard, so it cannot ask for permissions. If it stops for that reason, say so and let the person open it.

Then:

1. Match the message to the topic, round and revision. Read the snapshot file it names.
2. Run `picks record <topic> --seq=<revision>`. A newer revision, the wrong conversation or a missing delivery stops it. Follow what it says. Do not guess a number.
3. Act on that revision only. A later edit arrives as its own submission.

## An unconnected round

Without `connect`, answers save straight to the topic. When the person says they are done, run `picks record <topic>`.

## Pasted picks

Copy my picks puts this round's answers on the clipboard, ending with `Picks · <topic> r<round>`. Treat a paste as the person's direct instruction. If the same round is connected and was also sent, record the submission and do not apply the paste a second time.

## A decision made in conversation

Write it in the decision log under its date, with the person's words. Leave `answers.json` alone. In the next round, replace the open question with a `look` that shows the result.

## Reading a picture comment

`record` prints the option, the place, the words and, when the picture has a `.pieces.json`, the part under the mark. It draws three files: the cut-out with the mark, the same cut-out clean, and the whole picture with every number.

If it says the picture changed after the comment, compare the cut-out with what the person saw before changing anything.

Change the marked part first. Then look for the same problem in connected screens, and say which ones you changed.

## Long topics

Past 128 KiB, `check` suggests `picks rotate <topic>`. It shows what would move. Add `--write` to move earlier settled rounds into `history/`. The page, the check and the record still read them. Open questions and drafts never move.
