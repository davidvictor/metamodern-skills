# Rounds and recording

## Where answers live

| Place | What it holds |
| --- | --- |
| `answers.json` in the topic | Submitted answers, by round. Written only by the page's server. |
| `picks.md` in the topic | The readable record, newest round first. Written by `picks record`. |
| `decisions.md` in the topics folder | One short entry per recorded round, with a link to its record. `log` in the config moves it or turns it off. |
| `working/marks/`, `working/check/` | Cut-outs and check pictures. Git ignores them. |
| `~/.metamodern/picks/` | Private to this computer: drafts of connected rounds, submissions, receipts, logs and phone settings. Each project's `small/` holds smaller versions of its pictures, up to 200 MB. It can be deleted at any time. |

A connected round saves each tap as a private draft. The topic gets the answers only when the person sends them.

## A connected round

`picks connect` ties the round to the conversation that runs it. The page then has a Send button with two choices. Steer reaches a working conversation at its next step. Queue waits for its turn to end.

What the page shows, and what it means:

| On the page | Meaning |
| --- | --- |
| Submitted | The picks are saved and on their way. A working conversation's hook takes them at its next step. If none has after a few seconds, the server sends them itself and keeps trying. The page says when the conversation is closed, can't be reached, or is holding the message for the person's OK. |
| Sent | The message is in the conversation. For Claude Code, Picks looks for it in the conversation's own history. |
| Queued | Codex accepted the message, or it is in line in T3 Code until the current turn ends. |
| Delivered | The hook handed the picks to the working conversation. |
| Recorded | `picks record` ran for that revision. The agent's own words are under it. |
| Check conversation | The send could not be confirmed. The picks may have arrived. Nothing is sent twice by itself. Resend looks for them first. |

An idle Claude Code or Codex conversation is told at once. A closed one resumes in its own history. A resumed conversation runs without anyone at the keyboard, so it cannot ask for permissions. If it stops for that reason, say so and let the person open it.

### Conversations in T3 Code

T3 Code runs Claude Code and Codex, and closes an idle one after a few minutes. Picks sends to the T3 thread, so T3 starts it again and the reply shows there. It uses T3's own `t3` command, and finds the thread by itself:

- **`connect` run inside T3** notes the thread. A new session in the same thread keeps the round.
- **A round asked before the conversation moved to T3** goes to the thread T3 made for it. While the conversation has never run in T3 and is still open in its own app, it is told there.
- **T3 is not running:** the picks wait, the page says so, and they go when it opens. A conversation that runs in T3 is never resumed outside it.
- **T3 has no thread for the conversation, or the person archived it:** a conversation that never ran in T3 and is open in its own app is told there. Any other waits, and the page says nobody has the picks yet. They go once T3 has the conversation again. An archived thread is never reopened.
- **To take over a topic whose conversation is archived:** raise `round` in its `questions.json`, add the new questions, and run `picks connect` from the conversation that takes over. A new round has no owner until then. Earlier rounds keep theirs, so bring up an earlier answer that never arrived as a new question.
- **The conversation waits for an answer to its own question:** the picks wait too. T3 would take them as that answer.
- **A send was cut off:** Picks looks in the thread. It repeats the message once, and only when the thread is idle and does not have it.

Someone who has T3 Code but does not use it for this work runs `picks stop`, then starts the page with `PICKS_T3=off`. A page that is already running keeps the old setting. Closed conversations then resume as they do without T3. A round already tied to a T3 thread still waits, because resuming it elsewhere could run one conversation in two places. So remove the setting before a conversation moves to T3.

Then:

1. Match the message to the topic, round and revision. Read the snapshot file it names.
2. Run `picks record <topic> --seq=<revision>`. A newer revision, the wrong conversation or a missing delivery stops it. Follow what it says. Do not guess a number.
3. Act on that revision only. A later edit arrives as its own submission.

### What you say back

`picks reply <topic>` saves what you understood and do next, and `picks reply <topic> --did` what you did about it later. Each is plain text of up to 240 characters. Saying it again corrects it. The words come in on standard input:

```bash
picks reply <topic> --did <<'EOF'
The first message is set up.
EOF
```

Keep the quotes around `EOF`. Then amounts, backticks and apostrophes arrive as you wrote them. Words on the command line are refused, because a shell may already have changed them. `picks record <topic> --seq=<revision> --reply <<'EOF'` records and saves them in one go.

- The words belong to the answer you recorded last, or to the one `--seq` names. An answer the person changes afterward starts without them, and the old words stay with the old answer.
- An answer that isn't recorded gets none. When a newer one has been sent, read and record that first.
- **An answer you recorded and never closed comes up once.** When you record another one in the project, `picks record` names those older than two hours that have no `--did`, with the command for it. It wakes nobody, and asks only once.
- They are kept with the receipts, never in `answers.json`. They are no answer and no decision, and an answer in progress never changes because of them.

In `/_decisions`, a line about a question they are still exploring has `furtherNames` and `noNames`: the names of the ideas that go further and of those that don't, in the order they were shown. Either can be empty. Both are left out when nothing was said about an idea, or one has no name here.

A line about a yes to a step has `goLabel`: the exact words on its button when the answer was sent, such as `Publish it!`, from the copy Picks saved then. When the words changed between a tap and sending it, these are the ones the page showed at the end, as with the step in `answer`. `goLabelDefault: true` beside it means the project gave the button no words of its own, so it read `Go`. An app with another word for that can use its own there. A `Go` the project wrote itself comes without it. It is left out for anything else, when there is no such copy, and for Hold, Go on and Put back. `answer` stays as it is.

A row in `/_decisions` has `namedNotes` when they wrote in one of the topic's `noteFields`: `{title, words}` for each, with the field's label and the whole text, in the order the page shows them. They come from the copy Picks saved with that answer, and are left out without it. They are never in `lines`, because they answer no question. An answer with nothing but these is a row with `lines: []`, and only comes with `/_decisions?named=1`, because an app that doesn't know them would show it empty.

A row in `/_decisions` also has `chosen` when there is a picture of what they chose: the option they picked, the first idea that goes further, or the first picture of a yes or no and of finished work. It is the first of those, in question order, that still is the picture they saw and may be shown on a phone, with its `file`, `stamp`, `width`, `height`, `alt` and `caption`. `picture` and `image` can be of something they didn't choose.

Apps that read Picks get `received` with `seq`, `at` (when it was recorded), `reply` and `did`, each with `text` and `at`. It is in `/data` for the answer shown, in the rows of `/_home` and `/_list` for the last one sent, in the rows of `/_decisions` for the answer each is about, and in `/round`. Something the person let go of has none there. `/stamp` has a short `received` that changes with it. No other stamp does.

A row in `/_looked` about a comment has `saved`, with the `round` and the `seq` of the submission that brought the comment as it is now: its words, its places in the picture and the version it is on. Its `at` is from then too. A later answer in the same round doesn't move it, so a reply to that one is never shown as a reply to this. `saved.exact` is `true` when that is certain. An older Picks gives `saved` without it, and then the `seq` may be a later answer's, so don't show its reply. `saved` is left out when nobody was told yet, and when nothing can say, as for a comment sent before 0.15.6.

Each entry in `lines` has `questionId`. A row has `said` when the round has comments, sent earlier with `keepOpen`, that the newest answer doesn't have any more: the IDs of their questions. Their words are in `answers.said` in `/round`.

`/round/<round>?seq=<seq>` has `questionReceipts`, a list of `{questionId, received}`, when a reply belongs to one question for certain: for the send that last changed a question, and for every comment sent on it with `keepOpen`, and only when that send was about this one question. Words in a named field count as something of their own. A question whose last change came with others is left out, and so is everything sent before Picks kept what a send was about. So a question can be there more than once, each time with another `received.seq`.

### Answers that wait for each other

An app that sends each question by itself can let the answers of one round arrive together. `/data` says `groupsAnswers: true` when this works. Then it sends `group: true` with `/send`, next to `round`, `seq`, `stamp` and `mode: "steer"`. Each answer is saved at once, and only the message to the conversation waits.

- The answer is `{"delivery": "waiting", "detail": "grouping", "sendAt": "…"}`. `sendAt` is two minutes after the first one. Later ones join it and never move it.
- **It goes earlier** when nothing is open any more, with a yes to a step, with any `/send` without `group`, and when the round is over. They all take along what waits.
- One message brings them all. It names each revision and the questions it says something new about. `picks record` takes the newest revision, and that records every one in the message. Each can have a reply of its own, with `--seq`.
- `GET <topic>/round/<round>?seq=<seq>` says where one revision is, at any time. They wait in a file, so a stopped server loses none.
- Without `group`, everything goes at once, as always. Taps on "Looks good" have their own message.

### A comment that answers nothing yet

An app can send words without an answer, for example to ask something first. It puts the question's ID in `keepOpen` when it saves: `{"round": 1, "expectedSeq": 10, "seq": 20, "notes": {"color": "What about green?"}, "keepOpen": ["color"]}`. Notes on options and picture comments count too. `/data` says `keepsComments: true` when this works. Then `/send` as always.

- The question stays open and in every list. In `/_decisions` the row has `comment: true`.
- **Reply to it, and go on waiting.** `picks record` says "only a comment, still open".
- The next answer doesn't have it again. Picks moves what was sent to `said` in the round, and the record keeps it. A save with only the same words is refused.
- It is refused with `409` when the question also has an answer, has no new words, or is a look.
- **Points on a picture are numbered on.** After two comments on a picture, the first point in the answer is point 3, in the message, the record, the cut-outs and on the page. `n` is always set here, never taken from an app. A new version of the picture starts at 1, and its cut-outs have `-v2` in their names. `/data` says `numbersOn: true`.
- `picks record` also shows the comments that came before the answer and that no earlier record showed.
- **A second comment on finished work doesn't take the first one's place.** When a comment that went out is sent over with something new, the one before it is kept in the round's `sentIn.<question>.earlier`, with the `print` of what it was on, and `/round` has it as `replaced`. The answer itself stays as it was sent. Both are in the record and in the words of the line in `/_decisions`, the older one first. Each has a message of its own, and `picks record --seq=<its revision>` still works for the older one. Leaving words out, with nothing new beside them, takes them back. `/data` says `keepsReplaced: true`.
- **A spot on a picture that changed since** comes from an app with `stale: true`, and `/data` says `staleMarks: true`. Its words count, also when that picture is gone. It's saved without `px`, `of` and `stamp`, gets no cut-out, and the record says that the spot may be somewhere else. Go by the words.

### Looks good

A tap on finished work is saved in `answers.json` under `looked`, apart from the round, so it never sends answers the person hasn't finished. Picks waits ten seconds after the last tap in a topic, then tells the conversation once for all of them. An Undo within that time tells nobody. A later one says the thing is open again. The page shows where the message is, and offers Check when nobody can confirm it arrived.

It is a look, never a go. There is no submission to record. Finished work that left with an answer is marked `answered` and brings no message of its own, because the answer already told the conversation. `picks record` adds "looks good" to `picks.md` when the round is recorded.

## Clearing an old list, once

A project that ran before Looks good existed can have a long list of finished work the person dealt with long ago. `picks clear-looks` shows what would leave the list and what stays, with the reason for each. Nothing changes until the person agrees and you add `--write`.

It takes what they commented on. What was only there when they answered stays, because an answer doesn't show they saw it: another app may leave finished work out, or behind a tap. When you know the answers were given on the Picks page, add `--answered-here`, and it also takes what was already there, with the same pictures. When you know it for some topics only, do those one at a time: `picks clear-looks <topic> --answered-here`. Anything added or changed since stays, and so does anything Picks can't be sure of. No conversation is told. Each thing is marked `cleared` with the date, which is not a look and not a yes. It writes a list first, and `picks clear-looks --undo=<list>` puts everything on it back. A tap or a comment made since then stays.

## An answer from before

`/picks/<topic>/round/<round>?seq=<revision>` returns one saved answer as it was: the questions from Picks' own copy when it kept one (`asked` is `sent`), or as they are today (`now`), what the person sent, where it was delivered, and for each picture whether it still shows the same (`since`). A canceled one opens by the time it was canceled, `?canceled=<at>`. It only reads.

## Taking things off the list

The person can let go of a question or an unsent answer (`/picks/<topic>/cancel`), and take finished work off the list (`/picks/<topic>/looked`). Nothing is deleted, no conversation is told, and each can be put back.

Finished work whose picture is missing can be taken off too, with the `print` that `/data` gives for it, such as `1.?`. It is `removed`, never a liking, and it holds only while the picture is missing: once every picture of it shows, whether the old one or another, it is on the list again. "Looks good" stays refused, because nobody saw it. `picks open` names everything that still waits and has lost a picture.

Nobody can judge finished work they can't see, so Picks keeps it off the list while a picture of it is missing. A question stays, because something waits for the answer.

- A row in `/_home` and `/_list` has `missing`, how many are held back like that. They aren't in `look` or `lookAgain`. In `/data` such a thing has `missing: true` in `looks`, and `/stamp` has their names in `missing`. It counts as neither seen nor removed.
- It is back by itself at the next look once every picture opens.
- When a file is gone, the conversation that asked gets one message after ten minutes, never a second one for the same thing. A drive that isn't connected brings none, however long. Put the file back, or show the work again. Pictures that Git leaves out don't come along to another computer.

- `{"to": "removed", "round": 2, "prints": {"<question>": "<print>"}}` takes one or several finished things off. `prints` is what the person saw, from `looks` in `/data`. The answer names what went in `done`, and what stayed because it had changed in `changed`. `{"to": "back", …}` with the same shape puts them back. It is marked `removed`, which says nothing about whether they liked it. A new version comes up again.
- `/cancel` takes `expectedSeq`, `stamp` and `expectedCanceled`, as sending an answer does, and refuses with `409` when something changed since. Finished work beside a canceled answer stays on the list.
- `outside: true` on a topic in `/_home`, `/_list`, `/data` and `/round`, and on its rows in `/_decisions` and `/_looked`, means its folder really lies outside the project, through a link, or that nobody can tell. Another app can leave it out. A list can be older than the next request, so a picture or prototype asked for with `?for=phone` says it again, as it is then, in `X-Topic-Outside`.

## Showing pictures in another app

Some pictures open only on the computer, because the phone address refuses them. An app that shows pictures on a phone, but reads them on this computer, asks by the same rule: `/picks/<topic>/files/<picture>?for=phone`, also with `&w=320` or `&w=1280`. It is checked at that moment. `403` means only on the Mac, and `404` means it is gone. Show the picture only when the answer has the header `X-Picture-For: phone`, because an older Picks ignores the question and gives the picture out. The lists say it ahead of time: `macOnly` in `/data`, and `phone` with each picture in `/_looked`, `/_decisions` and `/round`. When one of these is missing, take it as no.

A picture that moves has `moves: true`, and every picture has `bytes`, the size of its file: in `/_looked`, `/_decisions` and `/round`, and in `pictureInfo` in `/data`. An app that can't play it asks for its first moment with `&still=1` beside `w`. The answer is a new AVIF with `X-Picture-Still: 1`, or no picture at all: `503` means not ready yet, so ask again, and `422` that none can be made. It never gives out the original instead. Ask only when `moves` is there, and drop an answer without the header, because an older Picks ignores `still`.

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
