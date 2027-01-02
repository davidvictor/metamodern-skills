# Changelog

## 1.46.15 — 2027-01-02

- `metamodern-run-picks` 0.15.15: a comment that left a question open is always shown to the agent.
  - Recording an older message with a comment on finished work also shows the comments on questions that came in it. Test: PL-37.
  - A finished thing whose last comment was taken back still shows the ones before it in later rounds.
  - `/round` has as `replaced` only what that answer or one before it took the place of. Test: PL-38.
  - An earlier comment stays when Picks' own copies can't be listed, or not in time, and when taking it back didn't go out. Tests: PL-39, PL-40.
  - Random sessions with comments on questions. Test: PC-17.

## 1.46.14 — 2027-01-02

- `metamodern-run-picks` 0.15.14: a second comment on finished work doesn't take the first one's place.
  - The one before it stays in the record, on the page and in the list of decisions, and the agent can record each by its own revision. Tests: PL-27, PL-28, PL-34.
  - Taking a comment back, adding to it or correcting one that wasn't sent works as before. Tests: PL-29 to PL-31.
  - Nothing is lost after a send that failed or that nobody can confirm, or when Picks' own copy of an answer is damaged. Tests: PL-32, PL-33, PL-35, PL-36.

## 1.46.13 — 2027-01-02

- `metamodern-run-picks` 0.15.13: a comment that went out isn't sent again when its picture has changed since.
  - A mark that comes back with `stale: true` is recognized by its place and words on the same option, or on the same picture above the options. Each sent comment stands for one mark at most, and when in doubt it's another comment, so none gets lost. Tests: PC-14 to PC-16.
  - On the page, a comment on a changed picture says which option or picture it was on.

## 1.46.12 — 2027-01-02

- `metamodern-run-picks` 0.15.12: a spot someone put on a picture before it changed keeps its words, and is never shown on the new picture.
  - An app sends such a mark with `stale: true`. It has no pixels, size or version, gets no cut-out, and the record says to go by the words. `/data` has `staleMarks`. Tests: PC-12, PC-13.
  - On the page, a comment that was saved as a draft and then sent keeps its number.

## 1.46.11 — 2027-01-01

- `metamodern-run-picks` 0.15.11: points on a picture keep counting through comments and the answer.
  - Two comments sent with `keepOpen` and an answer on the same version of a picture are points 1, 2 and 3 everywhere. Another version, picture or question starts at 1. `/data` has `numbersOn`. Tests: PC-08, PC-09.
  - `picks record` shows comments that came in the same message as the answer, once. Tests: PC-08, PC-10.
  - Cut-outs on a new version of a picture, or on another file for the same option, have names of their own. When a picture changed, a comment from before gets no new cut-out from the wrong picture, and the one from then is kept. Test: PC-10.
  - "Not what I meant" on something with the same ID as a question is never taken for the question. Test: PD-44.

## 1.46.10 — 2027-01-01

- `metamodern-run-picks` 0.15.10: an answer that was never closed comes up once, and a reply can be shown with its own question.
  - `picks record` names earlier answers of the same conversation that have no `--did`, two hours after they were recorded, once each. Answers from before this version are left alone. Test: PD-47.
  - The message about "None of these" asks for new options, in Picks' words. Test: PD-46.
  - `/round` has `questionReceipts`, and `/_decisions` has `questionId` on each line and `said` on a row. Tests: PD-44, PD-45, PC-07.
  - A message a stopped server had claimed is found without anyone opening the page, and never one that is still on its way, also when the computer slept in between. Tests: PD-42, PD-43.
  - When a round ends while answers wait, the message calls no question open that may have been answered. Test: PD-46.

## 1.46.9 — 2027-01-01

- `metamodern-run-picks` 0.15.9: an app can let answers wait for each other, and send a comment that answers nothing yet. Both only happen when an app asks for it. Picks' own page works as before.
  - `group: true` with `/send` saves each answer at once and brings all of a round in one message, two minutes after the first, or earlier when nothing is open, with a yes to a step, or with a send without it. Each keeps its own receipt and reply. `/data` has `groupsAnswers`. A waiting file that can't be read goes at once and holds up nothing. Tests: PD-34 to PD-38, PD-40, PD-41.
  - `keepOpen` with `/answers` names questions someone only wrote a comment on. They stay open. `/data` has `keepsComments`. Tests: PC-01 to PC-06, PD-39.
  - Every message about an answer says how many questions of the round are still open, and which.

## 1.46.8 — 2026-12-31

- `metamodern-run-picks` 0.15.8: what someone wrote under "Anything else" is in the list of decisions.
  - Rows in `/_decisions` have `namedNotes`, the words in the topic's named fields with each field's label, apart from `lines`. An answer with nothing but these is a row with `?named=1`. The page shows them too. Test: PT-20.

## 1.46.7 — 2026-12-31

- `metamodern-run-picks` 0.15.7: a yes says which button was pressed.
  - Lines in `/_decisions` about a yes to a step have `goLabel`, the exact words on that button when the answer was sent. It is left out when nobody can tell. `goLabelDefault` says that the project gave the button no words of its own. `answer` stays as it was. Test: PT-19.

## 1.46.6 — 2026-12-31

- `metamodern-run-picks` 0.15.6: a reply is never shown on another comment.
  - A comment in `/_looked` keeps the submission that brought it. Until now a later answer in the same round moved every earlier comment to itself, so its reply showed on all of them.
  - **`saved.exact`** is `true` when that is certain. `saved` is left out when it isn't, as for comments sent before this version. Test: PT-17, PT-18.

## 1.46.5 — 2026-12-31

- `metamodern-run-picks` 0.15.5: a project can say who moves its page.
  - **`keeper`** in the settings names who moves the page to a new version, so nobody else does it by mistake. Test: PS-18.
  - Every answer and picture goes out with its length, and `picks check` loads a failed picture once more before it calls it a problem. Test: PS-19.

## 1.46.4 — 2026-12-31

- `metamodern-run-picks` 0.15.4: an app can tell when a picture moves.
  - Pictures in the lists, in `/round` and in `/data` (`pictureInfo`) have `bytes`, and `moves: true` when they move. That now includes GIFs.
  - **`?w=320&still=1`** gives the first moment of a picture, never the original. Without `still` a moving picture still comes whole. Test: PT-15.
  - **An update no longer restarts a page at a random moment.** `picks connect` and `picks link` leave a page on another version as it is, and say so. `picks start` moves it. Test: PS-18.
  - `picks check` names pictures that move, and says what to do. Test: PT-16.

## 1.46.3 — 2026-12-31

- `metamodern-run-picks` 0.15.3: decisions show what was picked.
  - Rows in `/_decisions` have `chosen`, the picture of what the person picked, only while it is still the picture they saw. It is left out for none, a canceled question and a picture that changed. `picture` stays as it was. Test: PT-14.
  - In the frame around a prototype, long names of a setting's options go on a second row instead of running past the edge.

## 1.46.2 — 2026-12-31

- `metamodern-run-picks` 0.15.2: decisions name the ideas.
  - Lines in `/_decisions` about a question still being explored have `furtherNames` and `noNames`, so an app can show the ideas by name. `answer` stays as it was. Test: PR-12.
  - A phone gets no link to an app at this computer's own address, also over https. Test: PR-13.

## 1.46.1 — 2026-12-31

- `metamodern-run-picks` 0.15.1: links can open the app the person answers in.
  - **`picks app --name "Name" --at=https://…`** keeps an app's address with the project's private settings. `picks connect` and `picks link` then print it for what the person can answer there now. Anything else keeps the Picks link, with the reason under it. Without the setting nothing changes. Test: PS-17.
  - **A waiting question on the Picks page has "Open in …"** at the top, when the app answers. Nothing opens by itself. Test: PG-14.

## 1.46.0 — 2026-12-31

- `metamodern-run-picks` 0.15.0: finished work nobody can see waits for its pictures.
  - **Finished work with a missing picture is off the list** until every picture of it opens, and then it is back by itself. It counts as neither seen nor removed. Questions stay. Rows have `missing`, `/data` has it on the thing, and `/stamp` changes with it. Test: PL-22.
  - **The conversation that asked hears about it once,** after ten minutes, when the file is really gone. A drive that isn't connected, or a computer that slept, sets nothing off. Test: PL-23.
  - `picks open` looks for the files before it reads any picture, and the message about another writer says what to do when nobody writes any more.

## 1.45.3 — 2026-12-31

- `metamodern-run-picks` 0.14.3: the list does its work once.
  - One reading of the home page searched every folder twice and asked for the same dates and conversations again. It does each once now. With 212 topics a reading took 47 ms instead of 78, in the middle of 90 tries of each in turn. What the lists say doesn't change, and nothing is remembered from one reading to the next that wasn't before. Test: PH-25.

## 1.45.2 — 2026-12-31

- `metamodern-run-picks` 0.14.2: finished work without its picture can go.
  - **Remove works when a picture is missing.** It was refused, which is just when someone wants the thing gone. It is never a liking, and it holds only while the picture is missing: once every picture shows, the thing is on the list again. Test: PL-21.
  - `picks open` names everything that still waits for the person and has lost a picture. Test: PL-21.
  - **A pinch on a prototype no longer zooms the page around it,** and the player hears of every finger that lands. A prototype that is packed already has to be packed again. Test: PY-10.
  - On a drive without links, a claim that is being made is never taken for one that was cut off. What a stopped process leaves stays out of Git. Test: PD-33.

## 1.45.1 — 2026-12-31

- `metamodern-run-picks` 0.14.1: small fixes.
  - **A tap with two fingers in a prototype counts when both land in the same moment.** Nothing comes for the first finger alone then, so the time of an earlier touch was used and the tap seemed late. Each finger's own landing is noted now, and each is followed by its identifier. A prototype that is packed already has to be packed again. Test: PY-10.
  - What the agent said stays on Picks' own page when the topic is finished or parked, and a long word breaks onto the next line. Test: PG-13.
  - `picks check` also names a drawing without any words beside plain steps. Test: PR-11.
  - **An answer never fails because a command writes at that moment.** The page answered with an error when `record`, `reply`, `rotate` or `progress` held the topic just then. Everyone waits their turn now, up to five seconds. Test: PD-33.
  - An agent's words have a turn of their own, away from the answers, so `record --reply` and `reply --did` keep both. Test: PD-33.

## 1.45.0 — 2026-12-31

- `metamodern-run-picks` 0.14.0: the person hears at once that their answer arrived, and what happens next.
  - **`picks reply`** saves one or two sentences with the exact answer: what the agent understood and does next. `record` ends by asking for them, with the command. `--did` adds later what was done. Up to 240 characters each. They come in on standard input only, so a shell can't change an amount or run what is in backticks. Tests: PD-29 to PD-31.
  - **`received`** has them, with the time the answer was recorded, also for old answers. It is in `/data`, `/_home`, `/_list`, `/_decisions` and `/round`, and short in `/stamp`. No stamp or check that an answer depends on changes with it. Picks' own page shows the words under Recorded. Tests: PD-29, PG-13.
  - `/_decisions` rows have `delivery` and `detail` for the exact answer each is about, read from what is written down. A receipt that can't be read costs only its own row. Tests: PD-29, PD-32.
  - **A choice in a plan can be only words.** It no longer needs a picture or a drawing. `picks check` says when a drawing shows only on Picks' own page, and the guide says what to use instead. The example uses words and plain steps. Test: PR-11.

## 1.44.0 — 2026-12-31

- `metamodern-run-picks` 0.13.0: prototypes to play with, and a way to take anything off the list.
  - **Prototypes.** `references/prototypes.md` says when to make one, how, and how to show it. "Make this a prototype" is enough to ask. `picks prototype <folder>` packs an HTML prototype into one sealed file, tries it on every device in Chrome's and Safari's engines, taps every version all over, and puts it into a topic. `assets/prototype` has the motion kit, a plain player and an example.
  - **In a question.** `play` (`play/1`) and `try` on an option. `picks check` refuses them until the project has `"play": true`. `/<topic>/play/<question>` gives out the exact file as a download, also by the phone's rule. `/data` has `plays` and `keepsTried`. Tests: PY-04, PY-05, PY-07 to PY-09.
  - **The settings go with the answer,** in `tried`, for the options they picked, kept going or wrote about, and the record says them in words. A changed prototype never costs an answer. Picks' own page shows them and can leave them out. Tests: PY-01 to PY-03.
  - **Finished work can be removed.** `/looked` takes `to: "removed"` with `prints`, for one thing or several. It is a mark of its own, never a liking, nobody is told, and a new version comes up again. Test: PL-19.
  - **`/cancel` refuses when something changed since,** with `expectedSeq`, `stamp` and `expectedCanceled`. Finished work beside a canceled answer stays on the list. Test: PL-20.
  - **Remove, on Picks' own page.** It is last in the dots of everything on the list, also finished work, in red, and asks first. It takes the place of Cancel. The box asks about exactly what is there when it opens, and removes that or nothing. Tests: PV-10, PV-17, PV-18, PG-10.
  - `outside` on a topic says that its folder really lies outside the project, through a link. Test: PY-06.

## 1.43.1 — 2026-12-30

- `metamodern-run-picks` 0.12.1: no smaller picture stays empty in Chrome. macOS stores one with a side from about 1,024 px in tiles, and Chrome draws nothing, without an error, when its height is odd. The height is always even now. A black-and-white picture, or one in print colors, kept a color profile that browsers refuse in an AVIF, so it is made in ordinary color. One that comes out otherwise than asked isn't used, and the original goes. Those made by 0.12.0 are made again. Test: PT-13, which reads the pixels in a browser.

## 1.43.0 — 2026-12-30

- `metamodern-run-picks` 0.12.0 opens answers from before, and sends smaller pictures.
  - **One saved answer:** `GET /<topic>/round/<round>?seq=` returns it as it was: the questions from Picks' own copy when it kept one, what the person sent, where it was delivered, and the pictures, with whether each has changed since. The private draft is never in it. A canceled one opens with `?canceled=`. It only reads. Tests: PT-01 to PT-03.
  - **Lists know more.** `/_decisions` rows have `seq`, `questions` and `image`. `/_looked` rows have `print`, `opens`, `picture`, `questions` and, for a comment, `saved`. Test: PT-04.
  - **Small pictures:** `?w=320` and `?w=1280` on a picture's address, with `X-Picture-Width`. Made once by macOS as AVIF and kept with Picks' private files. The original goes when there is no smaller one, or when making it takes over 2.5 seconds. Each project keeps up to 200 MB, drops the longest unused first, and the folder can be deleted at any time. An animation always goes out whole. The home page uses them. Tests: PT-05, PT-07, PT-11, PT-12.
  - **Every kind of picture has a size** in `/data`: JPEG, AVIF and GIF too. A photo stored turned counts as it is shown, and its small version stands upright. Test: PT-09.
  - **A picture's address no longer follows every link.** It gives out what is in the topic's folder, and a picture a question names through a link. Test: PT-06.
  - Picks notes what every picture looked like when an answer is sent, so a later reader can tell whether one has changed. A picture that fails or hangs never stops or delays the answer. Tests: PT-08, PT-12.
  - **What the phone may show, for apps that read Picks on the Mac.** `?for=phone` on a picture's address checks the phone address's own rule at that moment: `X-Picture-For: phone` when it may, `403` when it opens only on the Mac. `/data` has `macOnly`, and pictures in `/_looked`, `/_decisions` and `/round` have `phone`. The rule is in one place, `phone-pictures.mjs`, and what can't be checked is refused. Test: PT-10.
  - The settled list on a topic's page is called "Settled".
  - **`clear-looks` no longer takes an answer for a look.** Finished work that was only there when the person answered stays, unless `--answered-here` says they answered on the Picks page. Another app may not have shown it. A comment on the thing still counts. Test: PL-09.

## 1.42.0 — 2026-12-30

- `metamodern-run-picks` 0.11.0 lets an answer take the finished work beside it off the list.
  - **"Sent with your answer".** When the person sends an answer, the finished work that was on the page beside that question leaves the list. It is marked `answered`, never as liked, and no extra message goes. A saved draft takes nothing. Something added or changed since they saw the page stays, a later new picture brings it back, and each can be put back. What they put back by hand stays on the list until its own look or a new version, whatever else they answer. `/<topic>/send` takes `prints`, what the page showed. Without it, nothing is marked. Tests: PL-10, PL-16, PL-17, PG-12, PR-01.
  - **An open page draws a replaced picture by itself.** `/stamp` and `/data` have `shown`, which changes when a picture of finished work does. Test: PG-12.
  - `/_home` rows have `lookAgain`: how many of `look` were looked at in an earlier version. The home page says "new version". Test: PL-17.
  - The skill says where notes such as "What I checked" go: in the question, not as finished work.

## 1.41.0 — 2026-12-30

- `metamodern-run-picks` 0.10.0 lets finished work leave the list.
  - **"Looks good"** on each finished thing, with Undo. One tap, or a comment, takes it off the list, and it comes back only for a new round of its own or a changed picture. It is saved apart from the round, so it never sends an unfinished answer. The conversation is told once for everything tapped together, and the message says it is a look, never a go. Answering a question marks nothing beside it. `/answers` takes `prints`, optional, so a comment counts for the picture the page showed. A message that still waits is replaced by the newest news, so an Undo never arrives before the tap it takes back. Tests: PL-01 to PL-07, PL-10 to PL-12, PL-14, PL-15, PG-11. PR-01 mixes taps, undos, replaced pictures, a busy conversation, lost replies, failed writes and restarts in random order, and the conversation has to end up knowing what was last said.
  - **"New version"** on something they saw before, with the agent's own few words in `changed`. Test: PL-08.
  - **The home page** has "To look at", newest first, and Decisions has "Finished work" with everything that has left the list.
  - **`picks clear-looks`** clears an old backlog once. It shows everything first, writes a list, tells nobody and can be undone. What it clears is marked `cleared`, never as liked. Tests: PL-09, PL-13.
  - `/_home` rows have `look`, `/data` has `looks`, `GET /_looked` lists everything looked at and `POST /<topic>/looked` marks one thing. What was there before reads the same.
  - `/_later` refuses "when it's needed" for something that nothing could ever need, or that is needed now. It would have hidden it for good. Test: PH-07.

## 1.40.0 — 2026-12-30

- `metamodern-run-picks` 0.9.0 lets a project start its page its own way.
  - **`start` in `picks.config.json`** names a program inside the project. `picks start`, `link` and `connect` run it when the page isn't up. It suits a page that is part of something bigger, such as a service that also serves other pages, which a plain Picks page would push aside. If it fails, they say why and open nothing in its place. Projects without it work as before. Test: PS-16.
  - A second topic with a name that's taken is named once in `missed`, however many ways it is reached. Test: PH-24.
  - The tests end every server they started, also when one fails or is cut off.

## 1.39.0 — 2026-12-30

- `metamodern-run-picks` 0.8.0 fixes four things found in daily use.
  - **The inbox says when it isn't complete.** A topic whose file couldn't be read, or a folder that didn't open, was left out with a line in the log, so the inbox could say nothing was waiting. Now the page names what it couldn't open and never calls that done, and `/picks/_home` has `complete` and `missed`. The folder for answers on their way counts too, and so does a second topic with a name that's taken. A new project without a topics folder is complete. `/picks/_list` is the same plain list. Tests: PH-21, PH-22, PH-24, PV-16.
  - **A page stays when the conversation that started it closes.** An app can end everything a conversation started, including a detached server. On a Mac the server now runs as macOS's own job, until `picks stop` or a restart. Nothing starts at login. Anywhere else it starts as before. Test: PS-15.
  - **A save can't take back a cancel it hasn't seen.** Canceling doesn't change the saved answers' number, so an older page's save still matched and undid it. `/answers` takes `expectedCanceled` and `stamp`, both optional and compared inside the save queue. The page sends them. Callers that don't work as before. Tests: PH-23, PG-09.
  - **`calls` can be a list.** It ran together as one text. Test: PG-09.

## 1.38.0 — 2026-12-30

- `metamodern-run-picks` 0.7.0 reaches conversations that run in T3 Code. T3 closes an idle session after a few minutes. Picks took that for a closed conversation and resumed it itself, outside T3, where the reply didn't show and one conversation could run in two places. Now the message goes to the T3 thread through T3's own command, whether it is open, busy or closed.
  - `connect` notes the T3 thread, so a new session in it keeps the round. Hooks still go by the conversation's own id, so a separate run inside the thread can't take its answers. A round asked before the move goes to the thread T3 made for that conversation.
  - Without T3 running, the picks wait and the page says so. A conversation that runs in T3 is never resumed outside it, also when its thread can't be found.
  - With T3 Code installed, a closed conversation that T3 doesn't have, or that the person archived there, is not resumed in the background either. The picks wait, and the page and the inbox say nobody has them yet.
  - T3 takes a message to a thread with an open question as the answer to that question. Picks waits until the person has answered it.
  - A send that was cut off is looked for in the thread. T3's queue doesn't show, so a busy thread is no proof that it's missing. It is sent once more only when the thread is idle and doesn't have it.
  - Claude Code and Codex without T3 work as before. `PICKS_T3` names another command, and `PICKS_T3=off` turns this off, except for a round already tied to a T3 thread, which waits.
  - Tests: PD-19 to PD-28. Also tried with one real Claude and one real Codex thread in T3 Code 0.1.18.
- `metamodern-run-threads` 0.2.0 ties a claim to the T3 thread when there is one. A new session in that thread is asked to claim its page again. A separate run started inside it is never told it is the manager. Claims made before the move still work. `init` adds the reminder to `.codex/hooks.json` too, which Codex runs once the person trusts it. Tests: TH-06, TH-07.

## 1.37.0 — 2026-12-30

- `metamodern-run-picks` 0.6.0 has a new board: how many are joining, being worked on, finished this week and on hold, then what is being worked on, finished and on hold as lists, in that order. **Finished** is by day, with a picture. The board writes a line down the first time it sees a titled branch on main, so the line stays after the branch is gone. When main has an upstream, work counts once it is pushed. `picks finished <id> --title "Title" --area "Checkout" --commit <commit>` names older work or corrects a line, and `--picture` can be any picture in the project. A link is followed only inside the project or into the folder pictures were moved to. Areas in `board.tools` fold into one line at the end of a day. `board.joins` is the area of branches that only bring others together, so those are never listed as finished. **On hold** says why, from `--why`. A menu shows one area. `--state out` is for work that went into main and was taken out again, which Git can't tell. Tests: PH-18, PV-01, PV-07, PV-13.
- The board is accurate when many branches go in together. A branch whose work is all inside another open one is part of it, where the board used to say the bigger one waited for it. A group is one line with its parts inside. A branch waits only when someone sets it with `--waits`. `picks branch <name> --state hold|finished` takes a branch out of the count and the first line until it gets a new commit. A branch leaves the board once main has its work, also as copied commits or when its last commit was only a merge. A group with two or more designs the person said yes to shows as joining. Tests: PH-10, PH-17, PV-14.

## 1.36.1 — 2026-12-29

- `metamodern-run-picks` 0.5.1 keeps the inbox quick on a busy computer. The page waits for one look before it asks for the next, where slow ones used to pile up and slow each other down. Looks that overlap share one reading, which always starts after they were asked for. A long topic is read again only when it changed or has unsent answers, and the board only when something was put off until it's needed. With 190 topics on an overloaded computer, a look that took up to several seconds takes well under one. Tests: PH-15, PH-16, PV-11, PV-12.

## 1.36.0 — 2026-12-29

- `metamodern-run-picks` 0.5.0 lets the person cancel something they moved on from. Every row in the inbox, every open topic in the list and every open question on a topic's page has a menu with Cancel, and a right-click on a row opens the same one. It asks first. Canceling answers nothing, sends nothing and tells nobody. Answers that were never sent are kept, and Undo or Put back in Decisions brings everything back. The topic stays open to new questions. It works on the phone. `picks open` and `picks record` say what was canceled, so a conversation doesn't wait for it or ask it again. Tests: PH-13, PH-14, PV-10, PG-08.
- It also has an icon for a Home Screen and a picture for a link's preview. A project sets its own with `theme.icon` and `theme.share`, and gets a placeholder until then. `theme.tab` sets the browser tab's colors and mark. Added to a Home Screen, Picks opens on its own at the inbox. Tests: PS-13, PS-14.

## 1.35.1 — 2026-12-29

- `metamodern-run-picks` 0.4.1 suits a phone better. Locking the phone or switching apps right after a tap sends the answer, where it used to wait until the page was open again. The home page no longer slides sideways in Safari on an iPhone. Test: PV-09.

## 1.35.0 — 2026-12-29

- `metamodern-run-picks` 0.4.0 lets a project that has its own Picks move in.
  - A project can add its own `checks`, keep its own decision `log` and name its own `skill` in the message a conversation gets.
  - Pictures can say which branch and commit they came from. A source can be a plain link. A link to the page's own address works on a phone too.
  - The phone can show pictures that moved to another drive, with `picks phone --pictures`.
  - `picks serve --keep` suits a login service. A page that answers late on a busy computer is no longer taken for stopped, which could start a second one.
- Fixed in Picks:
  - "Stop asking about this?" counts what each round said. Earlier noes could count as yeses when a topic ended in one. Hold and Put back count as a no.
  - The exact words someone approves are kept with their yes.
  - Decisions includes the settled rounds a long topic has moved to its history, and no longer stops at 400.
  - Tests: PG-07, PH-12, PP-10, PS-11 and PS-12, and additions to PH-08, PH-09 and PR-06.

## 1.34.0 — 2026-12-29

- `metamodern-run-picks` 0.3.0 makes the home page an inbox. What needs the person opens in place, a sidebar pops out, and a tap can be taken back for five seconds. Below it are what can wait, answers never sent, and what was done, with Hold and Put back. The old list is in Decisions, by topic.
  - **Asks** put one finished design, question or text to send in the inbox without a page of its own.
  - **The board** reads each branch's stage, size and what it waits for from Git, by area. It never writes to a branch. When Git cannot be read, the last good version stays and says when it is from.
  - **Exploring questions** take ideas further with a comment on each, and a pick settles them. `exploreFirst` makes that a project's default for design. Two options can both be kept.
  - **Delivery** gives a busy computer more time. A send that was cut off is looked for after a minute and sent once more if it never arrived. One slow send no longer holds up the others.
  - Tests: PD-17, PD-18, PR-08 to PR-10, PG-06, PH-01 to PH-11 and PV-01 to PV-08.
- `metamodern-run-threads` 0.1.0 is new. It gives each piece of work one manager conversation. The base rules stay in the skill, and a project holds its managers' pages and its own rules, which win. A conversation claims its page by its own id, and a hook gives the page back when the conversation starts or is shortened. Tests: TH-01 to TH-05.

## 1.33.0 — 2026-12-22

- `metamodern-run-picks` 0.2.0 lets a project use its own font files. Before, `references/install.md` said to use `theme.css` for a font, but no font file could load. The page's policy blocks fonts embedded in the CSS and fonts from other sites, and the server had no address for a file in the project. A brand font showed only on a computer that had it installed, and never on a phone without it. Now `theme.fonts` in `picks.config.json` names the files, and `theme.css` loads each one from `_fonts/<file name>`.
  - **Only named fonts are served**, on the computer page and the phone page. The config refuses a path outside the project, a type other than WOFF2, WOFF, TTF or OTF, and two files with one name. The server refuses a link that leads out of the project and a file whose content is not a font, whatever its name says. The page's policy is unchanged, so other sites and embedded fonts stay blocked.
  - `picks check` names a font that is missing, is not a font or is a link out of the project. Before, it showed only the browser's own error.
  - The install guide has one short example and says that a font needs a license that allows web use.
  - Reproduced in a throwaway project at 360 and 1280 px, then tested there with a second, unrelated typeface. Tests: PP-09 (the config), PS-10 (what the server and the phone page give out) and PG-05 (the font in a browser on both pages at both widths, and the check).
- `catalog.json` had stayed at 1.32.0 when the collection moved to 1.32.1. Both now say 1.33.0.

## 1.32.1 — 2026-12-22

- `metamodern-run-picks` 0.1.1 fixes submitted picks that did not reach their conversation. Three causes, each reproduced before the fix:
  - **Picks sat waiting after the turn had ended.** Claude Code reports a conversation as busy while a background task runs, and a hook fires only during a turn, so nothing collected them until the person typed. A running turn's hook still gets the first three seconds. After that the project's server sends the picks itself, and tries again at longer intervals up to 30 seconds.
  - **A slow lookup counted as a send that might have happened.** Listing the open conversations has an 8-second limit. Hitting it marked the picks "Check conversation" although nothing had been sent. Only the call that carries the message can now be uncertain; any earlier failure waits and is tried again.
  - **"Sent" could be wrong.** Claude Code reports success even when the conversation holds or refuses the message. Picks now looks for the message in the conversation's own history. A held one stays in the inbox, where the hook still brings it in.
  - Two open conversations with the same name, in any project, no longer block each other. A conversation that closes while picks wait stays closed until someone opens it or taps Send now.
  - The page says what is happening and what to do. "Check conversation" has a Resend button that looks for the picks before sending them. The server log keeps the reason for each failure.
  - Tested with real Claude Code conversations (idle, mid-turn, finished with a background agent, holding and refusing messages, and two with one name) and in PD-08 to PD-14.

## 1.32.0 — 2026-12-22

- New skill, Picks 0.1.0 (`$metamodern-run-picks`): a page where a person picks between options, looks at finished work, comments on a spot in a picture, or gives a go for one named step. The answers return to the Claude Code or Codex conversation that asked, and stay in the project as a readable record and a decision log. It comes from a picks system built inside one product's design repository, where the tool, the page's colors, the rules and the paths all named that product. Here one engine lives in the skill and a project holds only `picks.config.json`, its topics and its hook entries, so a fix reaches every project.
  - **`picks init`** adds it to a project in one command: the config, hook entries for both apps, ignore rules and a short instruction block. It keeps existing settings, holds no path from the computer that ran it, and changes nothing on a second run.
  - **The page** is prebuilt, so a project needs Node and no install. A project sets one accent, a comment color and, if needed, a CSS file; readable text colors for Light and Dark are worked out from the accent.
  - **One set of rules** (`scripts/lib/rules.mjs`) decides what counts as an answer for the page, the server, the check and the record.
  - **`picks check`** uses a copy of the topic in a real browser: five sizes in Light and Dark, then taps, notes, picture comments, a reload, a copy and a new round under an open page, in about 8 seconds. It measures width with the page's clipping off, because content that was cut off used to pass.
  - **Private by default.** The server answers only this computer. Drafts of a connected round stay outside the project until they are sent. The optional phone page takes one Tailscale login on one address, and the person runs the command that turns it on.
  - The page includes four free Arc components, Radix, Lucide, Motion, React, Inter and Figtree; see `assets/THIRD_PARTY_NOTICES.txt`.
  - Tests: PR-01 to PR-07 (rules and colors), PP-01 to PP-08 (install, topics, file check, build), PS-01 to PS-09 (server and phone page), PD-01 to PD-07 (delivery with stand-ins for both apps, records, rounds) and PG-01 to PG-04 (the page in a browser, a page broken by a project's CSS, cut-outs, comments by touch).

## 1.31.0 — 2026-11-23

- `metamodern-switch-account` 0.2.0 syncs every Claude account on the Mac in one run. Before, `copy <from> current` filled only the signed-in account from one other account, so keeping three accounts the same took six one-way copies run by hand, and an account skipped in one switch fell behind until a later sync remembered it. The new `sessions.py sync` takes every session list with sessions, plus the signed-in one even when empty, leaves out the empty lists the app makes for organizations never used, and gives each list every session it lacks, copied from the list where that session was used last, so a session that continued in one account arrives with its newest title and date. It keeps the guarantees `copy` has: no entry already in a list is overwritten (even one the app creates during the run), no source list changes, entries whose transcript is gone are left out unless `--include-empty`, Remote Control handles are cleared, each copy goes in that list's undo list, and `--since`, `--folder`, `--filter`, and `--dry-run` apply to every list. The output shows each list with its counts per folder, names the signed-in list's sessions used later in another account and counts the others', and prints the undo command for each list it changed. `SKILL.md` now makes `sync` the step every run takes and keeps `copy` for one-way requests, and says a session deleted from one list comes back from the others unless it is archived or deleted everywhere. Tested on the case that prompted it, a three-account Mac synced by hand with six copies on 2026-11-20, and on a distinct case in tests SA-09 (three lists and an unused empty one, freshest entry chosen, a repeat sync copying nothing, per-list undo) and SA-10 (scope options, and a refusal when only one list has sessions).

## 1.30.0 — 2026-11-13

- `metamodern-work-in-figma` 0.2.0 makes auto layout the rule for everything it builds. Before, the connector workflow said to use auto layout only "where it improves a repeatable module or product behavior, not to make editorial art direction inflexible", so editorial and deck work came out hand-placed by x and y, with empty spacer frames standing in for gaps. The director then had to rebuild the structure by hand. Now `SKILL.md`, the connector workflow, the core rules, and the deck and editorial references say to build every page, slide, screen, section, photo grid, and text stack with nested auto layout: gaps and padding for spacing, fill and hug for sizing, nested stacks where gaps differ, no spacer frames, and absolute positioning only for deliberate overlap (a tilted card, a fade over a photo) inside an auto layout parent. Each photo stays a selectable image child in a clipped frame, so its crop remains adjustable. Structural verification now confirms auto layout on every container. Tested on the case that prompted it, seven 16:9 event slides rebuilt as nested auto layout with no visual change, and on a distinct overlap case: a fade-style slide with a full-bleed photo, a fade, and tilted cards absolutely positioned inside an auto layout slide.

## 1.29.0 — 2026-10-23

- New skill, account switch 0.1.0 (`$metamodern-switch-account`): after signing in to a different Claude account on the same Mac, brings the other account's Code sessions into the desktop app's list for the current one, so they open and continue there. The app keeps one session list per account and organization while every account shares the transcripts in `~/.claude/projects`, so `scripts/sessions.py` copies only the list entries: `accounts` shows each list with its newest titles and marks the one the desktop app is signed in to (from the app's own record, not the command line's sign-in), `copy <from> current` copies the entries missing from the current list (scoped with `--since`, `--folder`, or a `--filter` file; `--dry-run` first), leaves out entries whose transcript is gone, clears the old account's Remote Control handles, never overwrites an entry (even one the app creates during the copy) or touches the source, and names sessions that continued in the other account after both had them; `undo current` removes untouched copies from a recorded list. The skill also says what a switch cannot carry (claude.ai Projects, chats, memory, connector sign-ins, artifact access) and that the app shows copies only after a full restart. It comes from two real switches, one in each direction; tests SA-01 to SA-08 cover listing, the desktop account, copying, scoping, filters, undo, and refusals.

## 1.28.0 — 2026-10-22

- New skill, PDF export 0.1.0 (`$metamodern-export-pdf`): exports Figma frames or slides to one PDF from the live frames, resizes pages, keeps Figma text links, and adds links Figma cannot export (logos, buttons) from a manifest. `check_pdf.py` blocks delivery until the file passes: page sizes, links, live text, a lint for soft masks with transfer functions (Figma inner shadows, and drop shadows with show-behind off), and page by page comparison with the source in pdfium, Poppler, and Apple PDFKit drawn whole and in zoomed tiles. A page can waive the lint only with a recorded director approval. `compare_renders.py` proves a temporary export copy still looks the same as the original frame before its PDF is used. It comes from a client delivery where pages looked right in Chrome but showed white areas and solid boxes in Preview; both causes and their fixes are in its renderer pitfalls reference. Tested on a 14-page Design file report and a Figma Slides deck.
- `metamodern-work-in-figma` 0.1.3 routes PDF delivery of frames, decks, and editorial work to PDF export.

## 1.27.0 — 2026-10-21

- `metamodern-work-on-canvases` 0.4.0 makes the render check fast enough to run after every change. Before, `canvas render` loaded every board afresh in every theme variant, each in a new browser context, checked every board on every run, and then waited about 30 s for Chromium to shut down; a builder change took two builds and two renders before new heights applied. On AUTOSTAK's design project (2,049 boards, 5,934 renders), a check with nothing changed now takes about 2 s instead of a full run (31 min under load), rebuilding one canvas with a changed board takes 11 s instead of 84 s, a cold canvas renders 1.8 to 2.6 times faster, and a kit sync that changes one component re-checks about 109 boards in about 1 min when the kit declares part hashes (1,245 boards without them).
  - **Only what changed.** Each board is keyed by everything its render depends on: the content of every file it loaded (recorded from its own requests: the board, imported boards, styles, pictures, fonts, the runtime, the skin and the kit), its size, kind and kit choice, its variants, `canvas.config.json`, the package and Chromium versions, and how variants are drawn. A board whose key is unchanged keeps its result and pictures (`"reused": true` in the report), a failing one included, since the same inputs fail the same way; a board whose failure can pass by itself (a timeout, a failed navigation or request), `--board` boards and `--force` runs are always checked. Keys live in `<out>/<canvas>/cache.json` (`canvas-render-cache/1`); the report gains `checked` and `reused`.
  - **Kit part hashes.** `kit.json` may declare `parts: {shared, components: {<path>: hash}}` (contract 3, optional; `validateKitManifest` checks it). A board that mounts such a kit is keyed by `shared` and the parts it names (`<Ns>.Button`, `<Ns>.sample.x`, or `A.x` after `const A = window.<Ns>;`), so a kit sync re-checks only the boards that use what changed; a board that reaches the kit any other way is keyed by the whole kit. `partHashes({metafile, root, shared, components})` computes them from a bundler's module graph.
  - **Variants in place.** Each board loads once, in its own context (storage still never crosses boards), and is switched to each further variant through the runtime's `props` and `render()`, as the viewer's controls do; the check waits for mounts and frames and finishes the CSS transitions the switch started. Problems from the load go with the first variant, problems after a switch with that variant. `"reload": true` in a canvas's `tools/render.json`, or `--reload-variants`, loads each variant afresh as before. On AUTOSTAK's design project, of 2,157 pictures of boards unchanged between a 0.3.0 and a 0.4.0 run, 1,750 are identical, 366 differ by anti-aliasing (64 pixels or fewer), and the other 41 are all motion or loading boards, whose first, freshly loaded variant differs between runs too.
  - **`canvas build [--canvas <id> ...]`** runs each canvas's `tools/build.mjs`, checks what changed, and when measured heights changed builds and checks again (up to three rounds), so new heights apply in one command.
  - **`canvas render --watch`** keeps the browser open and re-checks the canvases whose files, skin or kit changed, using the viewer's watcher.
  - **Faster shutdown.** The browser runs as a Playwright browser server the check connects to and kills at the end; `browser.close()` could take 30 s on macOS (the package's RC-01 and RC-05 tests took about 32 s each for that).
  - Parallel boards default to all processors but two, from 2 to 8 (was half): 8 boards finished lab-selection in 27.5 s against 33.3 s with 5 on a loaded machine.
  - `createRenderSession()`, `watchRender()`, `buildAndCheck()`, `summary()` and the key helpers (`boardInputs`, `boardKey`, `kitReferences`, `partFor`, `fileHasher`, `readKitParts`) are exported from `render-check.mjs`; `switchProps()` from `lib/check-board.mjs`; `watchProject()` from `lib/viewer-server.mjs`. Tests: RF-01 to RF-11 (keys, kit references and aliases, part hashes, inputs, skipping and re-checking, kit parts, in-place and reload variants, `canvas build` with heights, the watch), and RC-04 now loads half its boards dark first so a shared context would still fail it.

## 1.26.0 — 2026-10-21

- `metamodern-work-on-canvases` 0.3.0 records exploration rounds. Before, an exploration canvas had no record of rounds: when the decision-maker commented and the options were redrawn, the earlier options were lost or piled up on Directions. Now Directions holds the current round only, and every earlier round is kept as the decision-maker saw it, with their words:
  - **`canvas explore round <id> --said "<the decision-maker's words>" [--learned text] [--board <file> ...] [--renders <dir>] [--date YYYY-MM-DD]`** (`roundExploration`) keeps the options on Directions (every board on the page but its intro and row banners, or the `--board` subset) as the picture of their last render at `project/assets/round-<n>/<stem>.png`, with their source at `source/round-<n>/<file>`, and adds `{n, date, said, learned, boards: [{file, title, image, w, h, source}]}` to `rounds` in `tools/explore.json`, whose `round` (1 for a new canvas) moves on. It uses the same render lookup as `canvas review archive`, and a render that failed is kept as it was seen. Before writing anything it refuses an empty `--said`, a board that changed since its render (the picture would not be what the decision-maker saw), a board that is not on Directions, a round whose boards and sources are all the same as the last round's (a command run twice), and a decided canvas.
  - **`explorationSpec(canvasDir, {directions, lead, precedent})`** gives an exploration's builder script the template's pages from `tools/explore.json`: Start here with the question, the state and the rounds, plus an optional Precedent board of `{title, href, note}` links (each `href` an http(s) link or a viewer path, checked as `ws.facts` links are); a Directions intro naming the current round and quoting the last round's `said` and `learned`, then the builder's rows or boards; Lead; and Archive, a row per round, newest first, of picture boards `R<n>_<stem>.dc.html` drawn with the archive canvas's picture board. Round pictures are drawn on every build, so they stay on Archive after their options leave Directions, and a second build writes nothing. `canvas explore create` builds through it, and `canvas explore decide` keeps the rounds and lists them on the decided Start here.
  - `review-sets.mjs` exports `renders`, `byTheme` and `pictureBoard` (the archive's picture board shell) for this; the archive canvas's output is unchanged. An `explore.json` written by 0.2.0, without `round` or `rounds`, reads as round 1.
  - The method gains Rounds under Exploring (Directions holds the current round only; `canvas explore round` when the decision-maker has commented and the next round starts; the builder then draws it) and Cleaning up after a decision (decide freezes the canvas with every round on Archive and moves it to the decided group; after the lead goes live, `canvas review archive` keeps the replaced boards and the decision log names the exploration canvas). Tests: RS-12 (a round's pictures, words and source; stale renders, a repeated round, a decided canvas and empty words refused with nothing written; the command line) and RS-13 (the template's pages through `explorationSpec`, rounds newest first surviving rebuilds after their options leave Directions, a second build writing nothing, precedent links and their check, and the decided Start here).

## 1.25.0 — 2026-10-21

- `metamodern-work-on-canvases` 0.2.0 lets a screen board be just the screen, and makes the home page read like a project's own:
  - **Bare screen boards.** `boardShell({ bare: true })` writes a board with no header and no footer, whose stage is the whole board, so a screen board is the screen at its real size (with `fit: false`, the height cache keeps it at the viewport's height). `where`, `summary`, `tags` and `foot` are refused on a bare board. A board's facts move to `canvas.json` as `ws.facts`, `[{label, text, href?}]` (`href` an `http(s)` link or a path on the viewer), and the viewer's side panel lists them, with their links, above the kit switch.
  - **Home page.** A canvas's about line is its `ws.about`, else the first paragraph of its `README.md`, and its icon is `ws.icon`, the path of an `.svg` file inside `project/`, drawn as a mask in the tile's ink (else the first letter of its title). Cards have a soft tinted head, one tone per canvas and stable by its id, with the icon and title, and the whole card opens the canvas while its page links still open their page; the app banner takes a tone and its icon too. `canvas.config.json` may name groups its own way with `groupNames` (such as `{"lab": "Components"}`), used for the home page's headings and the canvas menu.
  - **Quieter kit banners.** The banner above each board shows only when it tells boards apart: while every board on a page shows the pinned kit, banners are hidden and the properties panel still names the kit; when any board on the page shows a live kit, every board's banner shows, so a pinned board beside a live one is still named.
  - Validation covers `ws.about`, `ws.icon` (forward slashes, not under `support/` or `ds/`, which board requests answer from elsewhere), `ws.facts` (an http(s) link must parse with a host; a viewer path never starts `//` or holds a backslash, which browsers read as another host) and `groupNames`. The home page refreshes when an icon file is added or removed. Tests: CF-09 (the new fields), BB-08 (a bare board and its facts), VW-08 (the index's about line, icon, facts and group names) and VW-17 (the home page's headings, icons, tones, whole-card links and the card's keyboard focus ring, banners on an all-pinned page and beside a live board, and the panel's facts) in headless Chromium.

## 1.24.1 — 2026-10-20

- `metamodern-work-on-canvases` 0.1.1 fixes the motion controls for pseudo-element motion. A CSS transition or animation on `::before`, `::after` or `::marker` that started after the rate was set ran at full speed: the runtime applied the rate to new animations with `getAnimations()` on the event's target, which leaves out the target's pseudo-elements, so at a quarter a switch's track slowed while its thumb's fade did not (a page-wide pause still caught them, since it lists the whole document). The runtime (0.0.4) now takes the element's own animations and its pseudo-elements' with `{ subtree: true }` (never its descendants', which keep their own rates), falling back to the document's animations on that element, so new pseudo-element motion starts at the board's rate, slows to a quarter and stays still at 0. A CSS transition or animation is announced one update after it was created, and an animation with a delay only when its delay ends, so it had already run at full speed (6 to 30 ms of a 400 ms run when paused, which showed as a small drift after pausing, and a whole delay at a quarter); while the rate is not 1 the runtime now also adopts new animations on every frame, and adopts each once: if it was created after the last rate change, the time it ran at full speed is scaled to the rate (to its start while paused), then the rate is set. Replay at full speed also resets the speed of animations that stay on the board. Pausing now holds an animation at once: the runtime sets its rate to 0 (which keeps its current time) before pausing it, because Chrome commits a pause only at the next update and an animation whose start was still resolving ran on for up to about 70 ms after the board paused; the direction is kept for when the board plays again. The board's rate also keeps an animation's direction, so one a script reversed stays reversed. A runtime test times a `::before` transition at a quarter (about 4 times as long), holds an `::after` animation and a transition started while paused at their start, checks the first frame at a quarter, times a delayed animation at a quarter, and checks that a parent's transition leaves a child at its own speed and a reversed child reversed.
- The render check no longer fails boards that hold a script-free frame. It marked the runtime ready through a Playwright init script, which Playwright injects into every frame; in a sandboxed `srcdoc` frame without `allow-scripts` (an email preview) Chromium refused it and logged "Blocked script execution in 'about:srcdoc'", so every such board failed although it was clean. The check now reads the runtime's `ready` promise from the main frame after load and injects nothing into frames. Nothing is filtered: an error a frame's own script logs still fails the board, and a test covers both.
- `canvas comments`: a comment's `link` (in `list`, `wait` and `take`) now points at the viewer that recorded the comment, on its own port, taken from the comment's recorded `url`; the config's port is used only when a comment has none. Before, every link used the config's default port, so an agent following a link from a viewer on another port reached no viewer.
- `canvas comments take` names the innermost harness: Codex's own session variables (`CODEX_THREAD_ID`, `CODEX_SESSION_ID`) are checked before Claude Code's, so a Codex session started from inside Claude Code (which inherits `CLAUDECODE`) is recorded as `codex/<session>`. Other `CODEX_*` variables, such as `CODEX_HOME` or a Claude Code plugin's `CODEX_COMPANION_SESSION_ID`, leave a Claude Code session named as one.

## 1.24.0 — 2026-10-20

- `metamodern-work-on-canvases` 0.1.0, the first release of the shared canvas package. It brings together the work of MM-01 to MM-05:
  - **Format and runtime (0.0.1):** `canvas.json` v3 with `ws` additions and `canvas-config/1`, board resolution with traversal refused, a board runtime written from scratch that runs the existing board language unchanged, the kit contract (`canvas-kit/1`, `canvas-tokens/1`, legacy kits on a vendored React 18.3.1), a neutral fixture kit and boards, and a compatibility check for existing boards.
  - **Viewer (0.0.2):** `canvas view` on 127.0.0.1 with a grouped home page, stable links, pan and zoom, a finder, live reload, a kit switch and banner per board (pinned or a named live worktree kit), a properties panel and motion controls (replay, quarter speed, pause) that also drive the board's JavaScript clock.
  - **Builder, render check and review sets (0.0.3):** one board builder library for every project builder script (shells, layout, heights, `canvas.json`, byte-identical reruns, never a hand board or a frozen canvas), `canvas render` in headless Chromium in each declared theme, review sets (`canvas-review/1`) with lock briefs and an archive canvas, and exploration canvases.
  - **Comments (0.0.4):** click-to-comment in the viewer, comment files in Agentation's annotation format, threads and states, Send all to agent, re-attachment after regeneration, and `canvas comments list | wait | take | reply | done`.
  - **Method, install and update (0.1.0):** the skill is now the method: the rules (one lead per set, options only on exploration canvases with at most two open per area, components before flows, builder then render check before showing, the pinned kit for anything that counts, locks only with the decision-maker's words and never for database, API or permission changes, no hand-edited boards or tooling copies) and the loops in `references/method.md` (Foundations, component lab and live mode, app canvas, exploring, choosing a lead, locking, keeping Live current, archiving, the comment loop). `canvas install` puts the package into a project at a pinned Git ref or from a folder, in `.agents/skills/metamodern-work-on-canvases/` with a Claude Code loader in `.claude/skills/`, records a committed `canvas.lock.json` (`canvas-package-lock/1`: version, ref, commit, a sha256 per installed file, kept files) and creates the project's config, skin, a start canvas with its builder script, `.gitignore` and a `canvas` npm script only when absent. `canvas update` follows the package for unchanged files, never writes project-owned paths (config, skin, canvases and builder scripts, comments, review.json, builds, decisions, kit, `.canvas/`), and refuses an edited or added installed file, writing nothing, until `--replace` or `--keep` decides it. Install and update write only real folders inside the project (a symbolic link on the way is refused), refuse a lock whose folder or paths leave the installed folder, refuse a `--from` inside the project, and check `--name` and `--namespace` before writing; the lock is written last, so a stopped update finishes when run again. `canvas verify` checks the installed copy against the lock. Tests cover a pinned install into an empty folder, an update that changes, adds and removes package files with project files left byte-identical, refusals, `--keep`, `--replace` and the package's hygiene.
  - **Fixes found by the first consumer:** the render check opens each board and variant in its own browser context, keeping its parallel pages, so state a board stores (such as a kit theme kept in `localStorage`) no longer leaks between variants, where a dark variant could show a neighbour's light theme and still pass; a test runs boards that persist their theme with four pages at once. A live kit built in a detached worktree (`kit.json` branch `HEAD`) shows as `detached` with its short commit on the board banner instead of `branch HEAD`.

## 1.23.0 — 2026-10-20

- `metamodern-work-on-canvases` 0.0.4 adds comments (contract 4, `references/comments.md`). In the viewer, `C` turns comment mode on: click any element on any board at any zoom (boards run live from 10% zoom while commenting), drag a box for an area, or comment on the selected board (Shift C); Enter posts and Esc cancels. Each comment is a numbered pin on its board that follows pan and zoom, and a thread in the new Comments tab, listed by canvas and board, with Open, Resolved and All; clicking one flies to its pin. **Send all to agent** bundles every open comment into one batch. Comments are files in the project, one per comment at `comments/<canvas>/<id>.json` in Agentation's annotation format (AFS 1.1) with the package's facts under `canvas` (canvas, page, board, kind, stable label, rect, kit, the board's values, moved, batch, the element's text); batches are `comments/batches/<id>.json`; every write is atomic under a short lock. States: open (`pending`), addressed (`acknowledged`, by the agent), resolved (only by a person in the viewer), reopened by a person's reply. The agent's command line, `canvas comments list | wait | take | reply | done` (Node built-ins, JSON out), is the same on every harness; `wait` delivers a sent batch to a listening session well within a second. The runtime (0.0.3) implements `canvas:pick`, `canvas:picked`, `canvas:locate` and `canvas:located`: labels from `data-canvas-id`, `data-kit-component` with its position, `data-test`/`data-testid` or a CSS path, picking on pointer release, and re-attachment only on unambiguous evidence (locate answers carry the question's request number; long words keep a digest of the whole text): the element's own unique label, else its own words when no other element of its tag has them (inside a repeated structure, checked against its row's evidence, so words never follow into another or a new row), else an identity among look-alikes (a stable anchor, a shape hash so differently drawn items differ while new class names and generated ids do not, up to three levels of own and other tokens that reject any row holding another row's words, and its place among identical items only while their number is unchanged); after a board loads, comments re-attach (the pin follows the element) or show as moved at their last place, and are never lost. Moved is preferred to a doubtful attachment, and places are written only while the board shows the comment's own values. The viewer server answers same-origin JSON POSTs for comments only and sends a `comments` event when the files change. A spike before the build: 64 of 64 scripted picks on the intended element across zoom 0.25, 0.5, 1 and 2 with pan offsets, 130 of 130 re-attached after regeneration, 11 of 11 removed elements shown as moved, none wrong or lost; with cases added over four reviews (textless images, shared "Edit" labels, identical and differently drawn icons, ranked and re-sorted rows, edited cells, rows added and removed, words moving between rows and into new rows, rows taking another row's words, nested cards, regenerated ids, status badges in table cells and cell wrappers, long texts alike for 200 characters: 639 comments in all), 567 re-attached to the same element, 70 shown as moved as designed, 2 accepted as indistinguishable by design, none false-moved and none on a neighbour; a textless icon on a 601-row board is found in about 4.5 ms.

## 1.22.0 — 2026-10-20

- `metamodern-work-on-canvases` 0.0.3 adds the board builder, the render check, review sets and exploration canvases. The builder (`scripts/board-builder.mjs`) is one library for every project builder script: it lays out pages, rows and sets, writes each board's shell (header, stage, footer, `data-kind`, `data-page`, `data-row`, `data-set`, `data-source` and `data-kit` facts, and `data-canvas-id` labels), applies the height cache (`tools/heights.json`) and writes `canvas.json`. The same input gives byte-identical files, a rerun writes nothing, and a build removes only boards it generated, never a hand board, and never writes into a frozen canvas. The render check (`canvas render`) opens every board of one canvas or all of them in headless Chromium through board resolution, in each declared theme (light, dark and high contrast from a board's controls, or a canvas's `tools/render.json`), several pages at a time, and fails on page and console errors, missing files, images with no picture, clipped text, content past the board's size and empty mounts; it saves a screenshot per board per theme, reports the time per board and writes heights back. Review sets (`canvas review`, contract 5, `canvas-review/1`) validate `review.json`, map statuses to rows, create sets, set their status, lock them (the date, the decision-maker's words and the harness, and `builds/<set>.md` with What changes, Lead boards with viewer links and rendered pictures, Pieces, Waits on, Acceptance and Out of bounds; sets that wait on another are built with it) and archive their boards as pictures on an archive canvas, keeping their source. `canvas explore create` makes an exploration canvas from the template (Start here, Directions, Lead and Archive, the pinned kit, copies of the boards it needs), and `canvas explore decide` freezes it. A neutral fixture builder script shows a Foundations page, a component lab page and an app page with Live, Deciding, Building, Next and Later rows.

## 1.21.0 — 2026-10-20

- `metamodern-work-on-canvases` 0.0.2 adds the viewer: `node scripts/canvas.mjs view` serves every canvas of the project that holds `canvas.config.json` on 127.0.0.1 at the config's port. A home page groups canvases by `ws.group` (else `decided` when frozen, else `exploring`) in the config's order, with each canvas's about line from its README; canvases open one page at a time with pan and zoom, a sidebar, a minimap, a finder and keyboard shortcuts, on the contract's links. Each board runs in its own frame through the shared board resolution, so a board can show the pinned kit or a live kit from `.canvas/live.json`, switched per board in the properties panel or by a link, with a banner on every board naming its kit and its commit or branch. The properties panel edits every `data-props` control shape over `canvas:set-props` and `canvas:props-changed`, copies the values as JSON and copies links that carry the kit and values; motion controls replay, slow to a quarter or pause one board or the whole page through `canvas:motion`. The server watches the canvases (changes reach only the boards that loaded the changed file, in about 100 ms in the tests), the skin, each kit's `kit.json` and the live kit registry. The runtime (0.0.2) now applies `canvas:motion` to the board's JavaScript clock as well: `performance.now()`, `requestAnimationFrame` timestamps and timers with a delay run at the motion rate and stay continuous across rate changes, and animations started with `element.animate()` take the current rate, so spring, frame and timer-driven motion replays, slows and pauses with CSS motion; the fixture kit gains a frame-driven `Spring` to test it. The board server and the viewer now share one board request handler, and the fixture kit builder takes a version and source for a second, live build. Browser tests cover a pinned and a live board side by side, the kit switch, every control shape, motion and a live kit rebuild.

## 1.20.0 — 2026-10-20

- Adds `metamodern-work-on-canvases` 0.0.1, the first part of a shared canvas package: the canvas format (`canvas.json` v3 with `ws` additions, `canvas-config/1`, live kits, frozen canvases, viewer links), board resolution (what a board can load, with traversal refused), a board runtime written from scratch that runs the existing board language unchanged (`x-dc`, `helmet`, `x-import`, `dc-import`, `sc-for`, `sc-if`, `{{values}}` and `DCLogic` with `data-props`) and speaks the board side of the viewer messages, the kit contract (`canvas-kit/1`, `canvas-tokens/1`, markup nodes for `mount`, legacy kits on a vendored React 18.3.1), a neutral React 19 fixture kit and fixture boards, and a local compatibility check that runs existing boards in headless Chromium. The browser tests run in CI with Playwright's headless Chromium; their Node tooling installs outside the repository.

## 1.18.0 — 2026-10-06

- Interface Studio 0.15.0: module groups, host-free modules, item links, a stepping list, wide library previews and static hosting. Workspace modules can declare `group`, and the rail and the phone's Workspace drawer draw a divider between consecutive modules whose groups differ. A module whose `uses` is empty or omitted is host-free and opens without `workspace.operations`, so a workspace of such modules needs no host; a module with `uses` and no host stays unavailable with the reason. `useModule()` gains `item` and `setItem`, carried in links as `item=` (a new reserved link key): a link restores the item, changing only the item replaces the history entry so stepping never fills Back, a section change clears it, and an invalid item ID is dropped with a console error. The kit (`studio-kit/1`, additive) gains `SelectList`, a grouped, filterable listbox where selection follows focus (arrows, j and k, Home and End) with the kit's floors, and `@studio/workspace` gains `useStepKeys`, which binds j and k while a module is open, never in fields or dialogs, and is listed in the keyboard shortcuts. A library component can declare `wide: true`, laying its previews and code out at up to 1.5 times the text column, centred within the page's gutters, never above natural size. A preview frame sandboxed without `allow-same-origin` is checked as origin "null" wherever it is served, so a module's kit `PreviewFrame` works in such a Studio, and verification.md gains Publishing to a static host (what a product sets, headers and the hosted checks). A Studio using none of this is unchanged.
- Acceptance adds WS-11 to WS-15, LB-17 and AC-69 on a seventh build, the example as published to a static host, and WS-01 and LB-01 measure the initial chunk against 0.14.0.

## 1.17.0 — 2026-10-06

- Interface Studio 0.14.0: library sections. A component library can declare `sections` holding its groups, each group naming its section, and a component can be listed in other groups with `alsoIn`, opening the same page from each. With sections the library panel nests groups under their sections, in declared order (a cross-listed component keeps its place in the components list), and each section and group heading is a native button disclosure with `aria-expanded`, `aria-controls` and the number of listings beneath it, at two quiet levels with no badges. All start closed except the open page's home section and group, which open on every navigation, also where the viewer closed them; the viewer's toggles are kept per viewer under `studio.<adapter id>.library-open.v1`. Search shows each match with its Section › Group path, opens every branch holding a match and restores the open state when cleared. The breadcrumb reads product, library, home section, home group and component, and Go to lists each component once under its home section and group. Invalid sections or `alsoIn` fail the build by name. A library without sections, and a Studio without a library, are unchanged; sections add no request or capability, so offline exports behave the same.
- Acceptance adds LB-11 to LB-16 on a sixth build, the example library declared with sections, and WS-01 and LB-01 measure the initial chunk against 0.13.2.

## 1.16.2 — 2026-10-06

- Interface Studio 0.13.2 keeps Page Up and Page Down typed in a preview's text field from scrolling the Studio outside Apple platforms. Chromium there (measured on Linux) scrolls on those keys from a single-line or number field, and from a textarea or editable region whose selection already reaches that end, and the scroll reached the library page around the frame (745 px on a Text field page), which could unmount the preview. The frame client now cancels exactly those scrolls on every platform and leaves the caret where the browser leaves it; a page key that moves a textarea's caret, and Home and End outside Apple platforms, stay native, and Apple platforms behave as in 0.13.1.
- LB-04 starts the library page scrolled, checks a textarea's native Page Down, and adds a run with the preview frames told they are on Linux, so the non-Apple branch is checked on any OS; it passes on macOS and in Linux Chromium. WS-01 and LB-01 measure the initial chunk against 0.13.1.

## 1.16.1 — 2026-10-06

- Interface Studio 0.13.1 moves the component library to the top of the rail: its item now comes first, above the views, with a divider after it, and the workspace modules still follow the views after theirs. The item keeps its marker, inset focus ring, label and tooltip, Tab follows the new order, and the rail holds the item's place while it loads so the views do not shift. Go to lists the library's groups after Scenarios and before Views, so Scenarios stay first and the highlighted entry is still a scenario. The phone layout is unchanged: one place entry in the bottom bar, and the library after the modules in the Workspace drawer. A Studio without a library is unchanged.
- Keys typed into a field inside a preview frame stay there: on macOS, End (and Home and the page keys) in a library preview's text field scrolled the library page to its end, which unmounted and remounted the preview and lost its focus and text. On Apple platforms the frame client now cancels a scroll from those keys in a text field when nothing in the frame can take it, and makes Home and End caret moves; Shift+Home and Shift+End still select natively, and selects, listboxes, comboboxes and fields with an active option keep their keys. The client listens after the product's own handlers; listening in the capture phase was considered and skipped, since it would act before product fields such as command lists, which skip a key already cancelled. LB-04 checks the page, caret and selection on every platform.
- LB-02 now checks the rail order, its dividers, the Tab order and Go to's group order. WS-01 and LB-01 measure the initial chunk against 0.13.0.

## 1.16.0 — 2026-10-06

- Interface Studio 0.13.0: library mode. A product can give its Studio a component library: one item below a second divider in the rail (after the workspace modules), and one documentation page per component with a centred documentation column of twelve fixed sections (Preview, When to use, When not to use, Usage, Examples, API reference, Keyboard, Accessibility, Motion, Responsive behavior, Performance, Notes for AI), live preview groups with Preview and Code tabs, Phone width and an expanded view, and a sidebar with On this page, a property playground and the preview theme. The adapter declares only the index (`library` with groups and components); each component's documentation is data in `src/library/`, a product folder the updater seeds with an empty `defineLibrary({})` and never changes, typed by `@studio/library` (`studio-library/1`) and loaded when its page opens. A Studio that declares no library looks, behaves and loads as before, and its build has no library chunk.
- Previews load only from the adapter's `library.entry` (or `frameEntry`) on the frame entry's origin, with `frameIsolation` and the usual origin, window and instance checks; documentation names scenarios and values, never a URL. One frame renders a whole preview group; a page keeps at most four frames live, mounting near the viewport. Playground values are validated against their declared properties and change in place for frames with `live-values`. Provenance and "Adjusted for <product>" marks are shown as text; code is highlighted as text with Copy. Groups may be static captures, so libraries work in offline exports.
- Links carry `library=`, `section=` and `theme=`; `library` is now a reserved link key. Go to lists components by group, the breadcrumb reads product, library, group and component, and Back steps between components. Acceptance adds LB-01 to LB-10 with a synthetic example library, and WS-01 and LB-01 measure the initial chunk against 0.12.2.

## 1.15.2 — 2026-10-04

- Interface Studio 0.12.2 fixes Present and Compare. Present's anchor label reaches 4.5:1 in dark appearance (it measured 2.4:1), stays whole inside the frame (above the highlight, below it, or inside its top edge, whichever fits) instead of disappearing above a tablet or phone frame, and in forced colors the highlight is drawn as a system-color outline. A Compare side's header is never wider than its preview, so on a tablet side B's header no longer runs off the stage.
- Acceptance adds AC-67 and AC-68, which measure the anchor label and highlight, AA text across Present and Compare, and whole Compare headers at 390, 768 and 1440 px in both appearances. WS-01 measures against 0.12.1.

## 1.15.1 — 2026-10-03

- Interface Studio 0.12.1 fixes core-shell shortfalls against its own touch and focus floors. On coarse pointers, stacked switches and checkboxes (Gallery areas, Present Autoplay, Responsive Sync) and the Responsive frame list's Remove buttons each keep their own 44 by 44 px target instead of sharing or losing hit area to a neighbour or the panel's edge handle, and a Design range's marks clear its thumb. Keyboard focus in the top bar's breadcrumb and on tab panels is drawn inside, so it is no longer cut to its corners, and a focused slider now outlines its thumb.
- Studio kit fixes, with no API change: on a phone the SaveBar's conflict message takes its own line instead of running under its actions, and a DataTable's hidden sort announcement stays inside the module page's scroller, so a long table no longer scrolls the whole Studio and its top bar away. Acceptance adds WS-10 for both.
- Acceptance adds AC-65, which probes each target's reachable area with `elementFromPoint`, and AC-66, which compares each focus stop's rendered pixels against its perimeter, at 390, 768 and 1440 px in both appearances. WS-01 measures against 0.12.0. The panel's edge handle and the resize grips are documented as equivalent-control allowances.

## 1.15.0 — 2026-10-03

- Interface Studio 0.12.0: workspace modules. A product can add its own tools beside the views, such as environment configuration, a schema explorer, email previews or translations, built from the shell's own components. The adapter declares them as data (`workspace.operations` and `workspace.modules` with icons, sections and the operations each may call); module code lives in `src/workspace/index.ts`, a product file the updater creates empty when it is missing and never changes. A declared module without a component opens to its reason, and a component the adapter does not declare fails the build by name. A Studio that declares no workspace looks, behaves and loads as before, and its build has no workspace chunk.
- The Studio UI kit `studio-kit/1` (`@studio/kit`): ModulePage, Section, Toolbar, Button, Field (text, select, switch, secret with reveal), PropertyList, DataTable (sort, filter, windowed), StatusTile, StatusBadge, SaveBar, ConfirmDialog, EmptyState and PreviewFrame (with the Studio's frame isolation, lifecycle and Retry), with icons and tokens, meeting the shell's target, text, contrast, focus, motion and forced-color floors in both appearances. `@studio/workspace` gives modules `defineWorkspace`, `useModule`, `useOperation` (same-origin JSON POSTs to declared operations, one envelope, compare-and-set with the current value on conflict), `useDirtyGuard` and `useModuleState`; lint keeps module code to these two surfaces, React and its own files. Without an operations host each module says why it is unavailable and nothing is simulated (a missing host stops only the module whose read found none); once a module has loaded, a lost host fails only that operation, so the open page and its unsaved edits stay.
- Modules follow the views in the rail after a divider, list their sections in the context panel, appear in the breadcrumb and Go to, travel in links as `module=` and `section=` (now reserved link keys), and add Back history; leaving unsaved changes asks first. On phones a Workspace entry opens a drawer of modules, and Details moves to the top bar when a workspace is declared. The updater seeds `src/workspace/`, reports a major kit change as Breaking and applies it only with `--accept-kit`.
- Saved layouts and states detect a save made elsewhere: `__studio/layouts` and `__studio/scenarios` answer `x-studio-revision`, a save sends `x-studio-expected-revision`, and a stale save gets 409 with the current file and writes nothing. The Studio loads the latest list, keeps the person's unsaved edits and says so. Layout saves wait until the page has read `layouts.json`, and neither list is saved over a file that is not valid (a GET of a file that is not JSON answers `x-studio-unreadable: 1`). Hosts and clients without the headers keep working as before.
- The core shell keeps its floors on tablets and touch screens: Present's narration bar lays out by its own width, the top bar truncates its breadcrumb and folds its actions on a narrow touch bar, the dock wraps instead of scrolling, Tokens stacks its stage under the table below 1024 px, and coarse pointers get 44 px targets and 16 px text fields at any width. Keyboard focus draws a 2 px outline at 3:1 or more in both appearances, including with a pale brand color (light `--ring` is now OKLCH 0.556), and the dark active rail label reaches 4.5:1. Retry in a preview that did not start mounts it again, and the stray `src/drag2-*.png` debug images are removed.
- Acceptance adds AC-61 to AC-64 and WS-01 to WS-09 (with WS-05b and WS-06b), using a synthetic example workspace and mock host. The initial Studio chunk's 3 KB gzipped budget is now per release, measured by WS-01 against 0.11.0.

## 1.14.0 — 2026-10-02

- Interface Studio 0.11.0: component properties. A scenario input with `section: "properties"` edits the selected named state from Details > Scenario > Properties without a remount: `switch`, `text` (`multiline`, `maxLength`, `shareable`), `number` and `choice` controls, `surfaces`, `curated` rows first with the rest under a collapsed All properties, `optional` rows with Set and Clear, and `readonly` rows with a note. A changed row shows Back to designed. Edits show as Edited · n properties, separate from Modified; R keeps them and Reset (n) in Properties clears them. A property ID that is one of the Studio's own link keys (`view`, `scenario`, `size` and the like) gets no row and is named in the console. A Studio that declares no properties is unchanged.
- `studio-preview/1` values may be booleans. Frames gain two optional capabilities: `live-values` (an `update` handler applies `values` in place; older frames, and frames whose update fails, are remounted) and `code` (`code-request` answered by `code`, shown with Copy in a Code tab beside a properties-bearing scenario in Inspect).
- Links carry property values under their input ID; free text travels only when `shareable`, otherwise the link says `edited=local`. Save as scenario writes named states to `scenarios.json` (`studio-scenarios/1`) through the dev server's guarded endpoint; saved states join the catalog marked Saved and can be saved again, renamed, duplicated and deleted, and a built Studio offers Copy as JSON. A switch, select, choice, or number or range with presets can be the Compare axis; Responsive frames carry the edits. Acceptance adds AC-53 to AC-60.
- Adapters can declare `frameIsolation` (`sandbox`, `credentialless`) for every preview frame, and a Design font set to a generic family (`system-ui`, `serif` and the like) is no longer quoted and requests no web font.
- For every Studio, an empty range value in a link (such as `?clock=`) now reads as unset rather than 0. The frame client applies value updates in order and only the newest. Saving a state rewrites only the entries it changes and keeps every other entry in `scenarios.json` as stored. Present mounts each step afresh.

## 1.13.1 — 2026-10-02

- Interface Studio 0.10.2 fixes review findings in 0.10.1. Design values follow each theme's own default: a shared value travels in a link whenever it differs from any theme's default, so the link shows the same design in every theme, and the type specimen and per-theme drafts no longer treat a theme's as-built value as a change. Saved values equal to the plain default are kept after a reload.
- Present no longer fails on a walkthrough with no steps. The presenter editor shows current names and narration each time it opens, the overlay import accepts the same file twice, and playlist playback follows walkthrough edits.
- Compare keeps sides A and B consistent with their selectors, swaps two sides instead of showing one value twice, keeps at most four saved values, and shows no more sides than an axis has values; an axis with fewer than two values is explained instead of loading. A range input never sends a value above its maximum, and a frame whose diagnostics fail still becomes ready.

## 1.13.0 — 2026-10-02

- Interface Studio 0.10.0: scenario inputs can be numeric ranges with bounds, steps, named marks and time formatting, and values reach the frame as strings or finite numbers. Design parameters can be `enum` or `range`, scoped to themes with `defaultsByTheme`, and sent to a live frame through `apply.input` (`MountInputs.design`); drafts are kept per theme or visual variant.
- Walkthrough steps take stable `id`, `values`, `duration` and `hidden`. Presenter edits (narration, goals, timing, hidden steps) are a browser overlay with import and export that never alters generated adapter material. Saved comparisons can hold up to four `values` on one axis. Frames can report `diagnostics()` rows, shown with their budgets in Details as review evidence.
- Interface Studio 0.10.1: profiles declare `frameRadius`, and phone and tablet boundaries scale continuously with zoom in every view (tablets default to 28 px; phones 44 px and desktops 8 px as before). A presentation can omit the optional fidelity badge in the top bar; fidelity stays in Details.

## 1.12.0 — 2026-09-30

- Add Plan, Execute, Fix and Review Development as four focused skills. They translate conversational direction into outcome briefs and appropriately sized, normally sequential delivery worktrees while preserving project-required tests, independent review, resource isolation and release authority.
- Initiate Engineering 0.1.2 hands prepared tasks into the development method without another initiation pass. The four helpers can be used independently and load only the operation needed.

## 1.11.1 — 2026-09-29

- Interface Studio 0.9.1: frames in the Responsive row drag. A label drag places the frame where it is dropped (it follows the pointer, the others stay, its page is not reloaded), the zoom holds while the stage grows to reach every frame, and the places are kept in the viewer's browser and the link. Alt and an arrow on a label moves it 8 px (64 with Shift); the Frames list still reorders. An icon in the Responsive toolbar puts the frames back in a row.
- Resize handles hug each frame rather than its label column, and keep their size on screen: grips follow the frame's size (12 to 40 px) and on the canvas are counter-scaled against the zoom. Acceptance rewrites AC-22 and adds AC-52.

## 1.11.0 — 2026-09-29

- Interface Studio 0.9.0: one stage navigation in Inspect, Compare, Design and Responsive. Scroll pans, and over a frame the page scrolls first and hands the stage what it cannot use; ⌘ or Ctrl with the wheel, or a pinch, zooms at the pointer over frames too (10% to 400%), without the browser zooming the tab; Space and a drag, or a middle drag, pans; + and − step. `studio-preview/1` gains the `stage-gestures` capability and a `gesture` message; `{ gestures: false }` opts a preview out.
- The dock's zoom control is the one zoom everywhere: Zoom in and out, Fit, 50%, 100%, Show map on the canvas, and a line naming the gestures. The Responsive scale chip and the canvas zoom chip and buttons are gone; Tidy moved to the Responsive toolbar; the minimap is off until asked for.
- A Design menu in the dock holds Contrast and the `design` group of lenses (such as density), with a way into the Design view. Themes pair with high-contrast versions through `contrastOf`; the dock then shows only the standard themes. Token values for a contrast theme without its own column come from its standard theme.
- The frame's outer line in light drops from 60% to 14% black; the corner ticks still carry the edge at 3:1. Acceptance adds AC-49 to AC-51; AC-10, 11, 19, 34 and 43 follow the new controls.

## 1.10.1 — 2026-09-29

- Interface Studio 0.8.1: `vite.config.ts` passes `npm run lint` (a useless assignment in the layouts endpoint). Found by the shell updater's checks on a real Studio.

## 1.10.0 — 2026-09-29

- Interface Studio 0.8.0: the Responsive view shows one scenario at several sizes, each frame its own runtime. Presets (the adapter's, then Phones; Phone, tablet, laptop; Desktops) and layouts saved in the Studio's `layouts.json` (`studio-layouts/1`, written only by the dev server: same-origin, schema-checked, 256 KB, atomic; a published Studio reads it). Frames are added from profiles, devices or a typed size, removed, reordered by pointer or Alt and an arrow, resized with the Inspect handles, reset and opened in Inspect; at most six. Unsaved edits stay per viewer and travel in the link.
- Row shows frames at one shared scale; Full page grows each to its content through a new `content-size` message, detects pages that size themselves to the window, and cuts at 16,384 px. Canvas (React Flow 12, code split) places frames freely with pan, zoom from 10% to 200%, labels outside the zoom as the only drag handle, a shield so the product keeps its own wheel and clicks, 8 px snapping, keys, multi-select, Tidy, a minimap and a saved viewport.
- Sync repeats scrolling, clicks and typing, and navigation across frames, all on for a new layout. `studio-preview/1` gains capabilities and `sync`, `interaction` and `replay` messages; the frame client reports only trusted input and replays synthetically, so loops cannot start; targets resolve by anchor, sync ID, ID, test ID, role and name, then path, and a follower that cannot resolve says Out of sync. Typing sends final values, IME included; password, file and `data-studio-private` fields are never sent. An optional `navigate` handler lets navigation follow directly; `{ sync: false }` keeps a preview out.
- The Design view's type specimen now appears only when a type setting changes. Acceptance adds AC-18 to AC-42; all forty-eight criteria are measured by `npm run acceptance`.

## 1.9.0 — 2026-09-29

- Interface Studio 0.7.0: the Tokens view grows into the Design view, with Adjust and Tokens tabs over one draft layer (a hand-edited token wins over what Adjust generates; old `view=tokens` links open the Tokens tab). Adapters declare `design.parameters` of five kinds: `scale` with marks at the modes a product ships (the slider interpolates their token values), floors, exclusions and size warnings; `ratio` for a type scale; `font` from Google Fonts only; `color` with derived tokens and contrast warnings against the product's own tokens; and `temperature` for neutrals. Parameters that touch the same token compose in order. Any parameter can write tokens a product reads under a wrapper as a scoped rule (`scope`), supply values for tokens outside the token source (`base`, such as a framework's `--spacing`), derive per theme, and list what it cannot reach (`wontFollow`). These came from probing a real product, where density tokens are shadowed by a wrapper and font tokens do not reach utility classes. The stage shows As built, Draft or both, with a Draft design badge, hold to see as built, and a type specimen; values travel in the link; a list says what changes, what is missing and what will not follow.
- A per-viewer switch, off by default, shows the draft in Inspect, Gallery and Compare, always badged, and Compare gains a Design axis; Present never shows a draft. Save as variant downloads token overrides per appearance for a Studio's variants folder, and Export downloads the draft as a CSS or JSON token diff.
- Scenarios declare `supports`, the options of an input they can render, so a product's shipped modes (such as density) work as a dock lens that never offers a mode the screen ignores. The example's density becomes a lens.
- `studio-preview/1` stays compatible: `hello` announces `capabilities` (`draft-css`), and `mount` and `draft-overrides` carry optional `css` and `stylesheets`, which the frame client applies (fonts only from `fonts.googleapis.com`). A preview whose frame client predates it says the fonts did not apply.
- Acceptance adds AC-43 to AC-48. The package test now checks that no file in the skill names a client.

## 1.8.0 — 2026-09-29

- Interface Studio 0.6.0: Studios in use can take new shell releases. `scripts/update-studio.mjs` creates a Studio from the starter (`--create`) with a `studio-shell.lock.json` of shell file fingerprints, then reports and applies updates: unedited shell files are replaced, added or deleted; product files (`src/adapter.ts`, `studio.config.ts`, the product adapter, `layouts.json`, anything not from the starter) are never written; a local edit to a shell file blocks until it is replaced or kept with a reason; optional starter files deleted on purpose stay deleted; `package.json` is merged by rule; and an applied update runs install, typecheck, lint, build and, when it can, acceptance. Studios made from 0.2.0 to 0.5.0 are adopted with `--adopt` against `assets/studio-shell.releases.json`, the fingerprints of every released shell.
- The starter separates product settings from shell files: a new product-owned `studio.config.ts` sets the title, output folder and extra pages; `vite.config.ts` reads it and reaches the acceptance adapters itself, so `src/adapter.ts` is one export; `index.html` asks search engines not to index a Studio; `UPDATING.md` lists what a product does by hand per version. New guide `references/updating.md`. Tested by UP-01 to UP-10 in `tests/interface-studio-update.test.mjs`, and by adopting a copy of a real product Studio made from 0.5.0.

## 1.7.0 — 2026-09-29

- Interface Studio 0.5.0: scenario inputs can be dock lenses. An input with `placement: "dock"` (such as Role) sits in the dock with its icon and current value; the scenario's own value (`Scenario.designed`) is marked Designed, another choice shows a dot and offers Back, and the choice travels in the link. `scoped` inputs apply only to scenarios that design a value, so their control, their Compare axis and their value are absent elsewhere. The shell sends resolved values to the frame. Present ignores dock choices and plays every step as designed.
- The shell guide now says product development chrome inside a preview (a development strip, a role picker, catalogue links) is replaced in the frame build and declared as a presentation override, never edited in product source. The example's role is a scoped dock lens. Acceptance adds AC-17; all seventeen pass for the starter.

## 1.6.1 — 2026-09-29

- Interface Studio 0.4.1: remove the caption above the preview. It repeated the dock and Details. Fidelity is stated in Details (and in the top bar for static captures and recreations), Inspect's Zoom control states the shown scale ("Fit · 54%") beside the Size control's pixels, and other views keep a size chip under the frame.
- Labels under the rail icons are on by default on desktop; only a viewer's explicit choice is stored, so older stored options do not keep them off. Acceptance grows to AC-01 to AC-16 and AC-10, AC-11 and the walkthrough-exit focus check follow the new layout. All sixteen pass for the starter.

## 1.6.0 — 2026-09-29

- Interface Studio 0.4.0: profiles become a range of sizes. The dock's profile icons become one Size menu grouped by profile kind (phone, tablet, laptop, desktop), and with a live frame and `axes.resizable` Inspect's frame can be dragged by its right edge, bottom edge or corner to any size. Edges snap to profile sizes and adapter breakpoints, the scale is frozen during a drag, a readout names the profile a drag lands on, the size travels in the link, the handles are keyboard sliders, and a double-click returns to the profile. The frame is resized in place, so a product must lay itself out from its own viewport.
- Fix the Gallery size slider under a pointer drag (Base UI passes a number, not an array). Compare gains Profile and scenario-input axes and reports the pair's state instead of a stale Loading. Add `axes.defaultProfile`, `product.brandDefault` and an optional `product.markSvg` drawn on a solid brand tile.
- The walkthrough player's All steps opens a step list that works with the side panel closed. On a phone the header actions fold behind one trigger that slides them out, and the mark's tile stays square. In dark appearance the frame's inner keyline is a faint hairline; corner ticks carry the 3:1 boundary.
- Acceptance grows to AC-01 to AC-15 (AC-10 now measures light and dark separately, and adds AC-12 Gallery zoom, AC-13 size and resize, AC-14 All steps, AC-15 phone header). All fifteen pass for the starter; swipe, real devices, more than two Compare sides, and real-product integration remain unverified.

## 1.5.0 — 2026-09-28

- Interface Studio 0.3.0: the shell starter now meets its own scale criteria. The catalog and walkthrough step list are windowed lists with one tab stop, arrow keys and type-ahead; the token grid is windowed and folds families over 60; walkthroughs past 24 steps use one progress bar with marks for broken steps and an All steps list.
- Every preview states its size and percentage with a Fit or 100% action; the frame edge uses two keylines so any product edge stays visible; controls reach 44 px on coarse pointers; Exit returns focus to what opened Present.
- Add `npm run acceptance`, a Playwright script that builds the starter with a 1,000-scenario stress adapter and a capture-only adapter and measures AC-01 to AC-11. All eleven pass for the starter; swipe, real devices, more than two Compare sides, and real-product integration remain unverified.

## 1.4.0 — 2026-09-28

- Add a product-neutral Studio shell starter to Interface Studio 0.2.0 in `assets/studio-shell`: a grey review stage, icon rail with contextual panels, and Inspect, Compare, Gallery, Present, and Tokens views on shadcn 4.21 (Base UI, Rhea style).
- Connect products through one adapter declaration and the studio-preview/1 frame protocol, with a framework-free client for the product's preview entry, staged swaps, timeouts, isolated runtimes per preview, live token drafts, and walkthrough command replay with anchors.
- Add a Studio brand color that tints only Studio accents, and treat Modified as a state set by real product changes rather than a count of clicks.
- Add the shell and frame protocol references, shell acceptance criteria with the starter's current status, and a synthetic example product. Real-application integration, native runtime, hosted publication, and user acceptance remain unverified.

## 1.3.0 — 2026-09-28

- Add Interface Studio 0.1.0 for Inspect, Build, Update, Verify, Prepare, and Publish workflows around existing application interfaces.
- Define portable manifest, presenter ownership, deterministic scenario, target fidelity, update reconciliation, presentation, and verification contracts.
- Add a read-only manifest validator with 12 regression tests and document installation and usage for Codex and Claude Code.
- Validate the method in an isolated synthetic web example; native runtime, real-application integration, hosted publication, and user acceptance remain unverified.

## 1.2.0 — 2026-09-26

- Add Prompt Learn mode for explicit local knowledge saving, research, correction, inspection, and removal.
- Discover relevant personal and project references outside installed packages, preserving knowledge across supported updates and reinstalls.
- Document scope, provenance, conflict handling, backup/sharing, and Codex-only project installation.
- Add installer preservation coverage and independent save/retrieval checks. Writing remains at 0.1.3.

## 1.1.0 — 2026-09-26

- Expand Prompt to version 1.1.0 with eight source-backed domain references: UI design, front-end development, back-end/API design, domain and data modeling, automotive design, automotive engineering, copywriting, and marketing.
- Add selective domain routing and connections between interface behavior, APIs, data rules, vehicle design/engineering, and marketing/copy.
- Preserve the four existing prompt modes and their scope boundaries. Writing remains at version 0.1.3.
- Add domain evaluation cases and package-discovery checks.

## 1.0.0 — 2026-09-26

First public release of the 13 Metamodern skills.

- Publish one canonical collection with independent package versions and selective Codex/Claude Code installation.
- Include Prompt's Clarify, Expand, Combine, and Prepare modes plus Review, Focus, Split, and Shorten.
- Replace personal authority and private source assumptions with the requesting user's own project context and approvals.
- Keep client examples, private design-file identifiers, account-specific consent, and third-party paid works outside this release.
- Add package validation, isolated installer regression coverage, writing-preservation checks, and GitHub CI.

The Agency repository consumes this collection as a pinned submodule. The earlier Articulate Intent and Expand Intent packages are replaced by `metamodern-shape-prompt`; see the README for migration and update commands.
