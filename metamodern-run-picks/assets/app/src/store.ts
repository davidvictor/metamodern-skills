/* Each save replaces a whole round. Only send it against the version we actually read or last saved.
   Keep an unsent draft on this device until Picks confirms it or the user chooses the saved picks. */
import { cancelIt, putBack } from "./Cancel";
import type { Canceling } from "./Cancel";
import { useSyncExternalStore } from "react";
import { SetView, answered, canceledStamp, lookedStamp, canExplore, canKeepBoth, emptyCur, fromRound, hasFeedback as answersIn, noteKey, opts, project, stanceOf } from "./logic";
import { marksBefore, numberOn } from "../../../scripts/lib/rules.mjs";
import type { Answers, Cur, Look, Looks, Mark, Question, QuestionSet, Round, Stance } from "./logic";

type SendMode = "steer" | "queue" | "again";
type Delivery = "waiting" | "sent" | "unconfirmed" | "queued" | "steered" | "recorded";
type Recipient = { name: string; app: "codex" | "claude"; delivery?: Delivery | null; detail?: "grouping" | "closed" | "held" | "off" | "lost" | "asking" | "problem"; t3?: string };
type Status = { text: string; tone: "ok" | "busy" | "bad" | "idle" };
/** That the conversation has this exact answer, and what it said about it. */
type Received = { seq: number; at: string; reply?: { text: string; at: string }; did?: { text: string; at: string } };
const receivedStamp = (r: Received | null) => (r ? [r.seq, r.at, r.reply?.at ?? "", r.did?.at ?? ""].join(" ") : "");
export type SetEntry = { delivery?: Delivery | null; requester?: string; threadId?: string; pending?: boolean; id: string; title: string; round: number; date: string; open: number; done: boolean; parked?: string | null };
type Meta = { canPark: boolean; parked: string | null };
type Elsewhere = { name: string; link: string };

const listeners = new Set<() => void>();
let version = 0;
function emit() { version++; listeners.forEach(f => f()); }
export function useStore() { return useSyncExternalStore(f => { listeners.add(f); return () => listeners.delete(f); }, () => version); }

const parts = location.pathname.split("/").filter(Boolean);
export const mobile = location.hostname.endsWith(".ts.net");
/** /picks/<topic> is one topic; /picks is the list. */
export const SET: string | null = parts[0] === "picks" && parts[1] ? decodeURIComponent(parts[1]) : null;
const base = SET ? "/picks/" + encodeURIComponent(SET) : "";

export const S = {
  Q: null as QuestionSet | null,
  A: { rounds: {} } as Answers,
  R: 1,
  STAMP: "",
  sizes: {} as Record<string, [number, number]>,
  PICS: {} as Record<string, string>, // each picture's stamp (its size and time), so a mark can tell when its picture changed
  cur: emptyCur() as Cur,
  reopened: {} as Record<string, boolean>,
  status: { text: "", tone: "idle" } as Status,
  stale: 0 as number,          // the newer round when this page's edits can't be saved
  conflict: false,             // another page saved changes to this same round
  failed: false,
  recipient: null as Recipient | null,
  received: null as Received | null,
  commented: {} as Record<string, Mark[]>,       // marks in the saved answer that went out as a comment already
  sending: false,
  sendError: "",
  copyText: "" as string,      // shown in a box when the clipboard refuses
  jump: null as string | null, // a question to scroll to after the next paint
  meta: null as Meta | null,
  app: null as Elsewhere | null, // the app this can be answered in now, when the project has one
  shown: undefined as string | undefined,        // which pictures the finished work had when this page last heard
  looks: {} as Looks,                            // the finished work in this round, and whether it was looked at
  wrote: {} as Record<string, string>,           // the print each look had when its comment was written
  tapped: new Set<string>(),                     // looked at on this visit
  looking: null as string | null,                // a tap on its way
  lookError: null as { id: string; text: string } | null,
  parkError: "",
  canceling: null as Canceling | null,           // waiting for a yes in the box that asks
  justCanceled: null as { at: string; text: string } | null,
  hiddenSettled: 0,
  history: "idle" as "idle" | "loading" | "loaded" | "error",
};

export function askCancel(what: Canceling | null) { S.canceling = what; emit(); }
export async function canceled(at: string, text: string) { S.canceling = null; S.justCanceled = { at, text }; emit(); await load(false).catch(() => {}); }
/** This page's own cancel, or taking one back. A save already on its way lands first, and new ones wait here until the page has heard,
 * so its next save isn't taken for one that never saw the cancel. */
async function holding<T extends { at?: string; stands?: string }>(work: () => Promise<T>): Promise<T> {
  held++;
  try { await flight; const done = await work(); canceledNow = seen(done.stands, done.at); return done; }
  finally { held--; if (!held && dirty && !writing) { dirty = false; save(); } }
}
/** While the box asks, this page stands still, so what it says it saw is what the person saw. Its own save may still land first. */
export const cancelHere = (what: Canceling) => holding(() => cancelIt({ ...what, shown: { stamp: S.STAMP, expectedSeq: savedSeq, expectedCanceled: canceledNow } }));
/** Closes the box, and shows the topic as it is now. */
export function closeCancel() { askCancel(null); void load(false).catch(() => {}); }
export async function bringBack(what: { at: string } | { questions: string[] }) {
  S.parkError = "";
  try { await holding(() => putBack(SET!, what)); S.justCanceled = null; await load(false).catch(() => {}); } catch { S.parkError = "Couldn’t put it back. Reload the page and try again."; }
  emit();
}
/** Parking pauses the topic. Its questions stop counting until it is put back. */
export async function standPicks(to: "parked" | "back"): Promise<boolean> {
  if (!SET || mobile || !S.meta?.canPark) return false;
  S.parkError = "";
  try {
    const r = await fetch(base + "/park", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to }) });
    if (!r.ok) throw Error("Not saved");
    const { parked } = await r.json();
    S.meta.parked = parked;
    emit();
    // The new parked state also changes the question stamp and send destination.
    await load(false).catch(() => {});
    return true;
  } catch {
    S.parkError = "Couldn’t update this page. Try again.";
    emit();
    return false;
  }
}
let lastSeq = 0, savedSeq = 0, writing = false, dirty = false, held = 0;
let flight: Promise<unknown> = Promise.resolve();
/** What was canceled when this page last heard, so a save never takes back a cancel it hasn't seen. */
let canceledNow: string | undefined;
/** The part of a stamp this page knows about: what it had heard of, and what it canceled itself at `at`. */
const seen = (stamp?: string, at?: string) => (stamp === undefined || canceledNow === undefined ? stamp : stamp.split(",").filter(one => canceledNow!.split(",").includes(one) || (!!at && one.endsWith("=" + at))).join());
let sendAfterSave: { seq: number; mode: SendMode } | null = null;
let noteTimer: ReturnType<typeof setTimeout> | undefined;
/** Every save this page has sent. A phone can lose the reply to one that did land. */
const sent = new Set<number>();
const KEY = () => "picks:" + project.name + ":" + SET + ":r" + S.R;
type Draft = Round & { seq: number; expectedSeq?: number; sent?: number[] };
function draft(): Draft | null {
  try { return JSON.parse(localStorage.getItem(KEY()) || "null"); } catch { return null; }
}
function saveLocal() {
  try { localStorage.setItem(KEY(), JSON.stringify({ seq: lastSeq, expectedSeq: S.conflict ? -1 : savedSeq, sent: [...sent].slice(-20), ...S.cur, prints: S.wrote })); } catch { /* private window */ }
}
function clearDraft(seq: number) {
  try { if (draft()?.seq === seq) localStorage.removeItem(KEY()); } catch { /* private window */ }
}
export function reloadSaved() {
  clearDraft(lastSeq);
  location.reload();
}

export const view = () => new SetView(S.Q!, S.A, S.R, S.cur, S.reopened, S.looks, S.tapped);
function setStatus(text: string, tone: Status["tone"]) { S.status = { text, tone }; emit(); }
function changed(debounce = false) {
  clearTimeout(noteTimer);
  S.sendError = "";
  if (S.recipient) S.recipient.delivery = null;
  S.received = null; // What was said was about the answer as it was.
  if (sendAfterSave) { sendAfterSave = null; S.sending = false; }
  lastSeq = Math.max(lastSeq + 1, Date.now() * 1000);
  saveLocal();
  if (S.stale || S.conflict) return setStatus("Not saved", "bad");
  setStatus("Saving", "busy");
  if (debounce) noteTimer = setTimeout(save, 700);
  else save();
}

function save() {
  if (S.stale || S.conflict || lastSeq === savedSeq) return;
  if (writing || held) { dirty = true; return; }
  writing = true;
  const seq = lastSeq;
  sent.add(seq);
  if (draft()?.seq === seq) saveLocal(); // so a reload knows this save was ours too
  flight = fetch(base + "/answers", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ round: S.R, expectedSeq: savedSeq, expectedCanceled: canceledNow, seq, ...S.cur, prints: { ...Object.fromEntries(Object.entries(S.looks).map(([id, l]) => [id, l.print])), ...S.wrote } }),
  })
    .then(async r => {
      if (r.status === 409) {
        const now = await r.json();
        // The saved answers are this page's own, from a save whose reply got lost. Go on from there.
        if (now.round === S.R && now.seq > savedSeq && sent.has(now.seq)) {
          // That save can only have ended a cancel. A new one came from elsewhere, and this page hasn't shown it.
          if (seen(now.canceled) !== now.canceled) return showStale(now.round);
          savedSeq = now.seq; canceledNow = now.canceled;
          if (lastSeq !== savedSeq) { saveLocal(); dirty = true; }
          else { clearDraft(savedSeq); setStatus("Saved", "ok"); }
          return;
        }
        return showStale(now.round);
      }
      if (!r.ok) throw new Error(String(r.status));
      const result = await r.json();
      if (result.saved !== true) return showStale(result.round ?? S.R);
      if (result.seq !== seq || result.round !== S.R) throw new Error("Unconfirmed save");
      savedSeq = seq;
      canceledNow = result.canceled;
      if (lastSeq === seq) {
        clearDraft(seq);
        setStatus("Saved", "ok");
      } else {
        // A newer draft includes this save and can safely continue from its acknowledged version.
        if (draft()?.seq === lastSeq) saveLocal();
        setStatus("Saving", "busy");
      }
    })
    .catch(() => setStatus("Couldn’t save. Use Copy my picks.", "bad"))
    .then(() => {
      writing = false;
      if (dirty) { dirty = false; save(); }
      if (!writing && !dirty && sendAfterSave) {
        const { seq, mode } = sendAfterSave;
        sendAfterSave = null;
        if (savedSeq === seq && !S.conflict && !S.stale) void sendSaved(seq, mode);
        else { S.sending = false; emit(); }
      }
    });
}
function showStale(round: number) {
  if (round === S.R) S.conflict = true;
  else S.stale = round;
  setStatus("Not saved", "bad");
}

// ---------- Answers ----------
const without = (list: string[] | undefined, v: string) => (list ?? []).filter(x => x !== v);
function put(map: Record<string, string[]>, id: string, list: string[]) { if (list.length) map[id] = list; else delete map[id]; }

/** A first-pass comparison is independent of a preference, and is saved as a complete set. */
export function setExplore(q: Question, values: string[]) {
  const c = S.cur, id = q.id;
  if (!S.Q || !canExplore(S.Q, q)) return;
  const paths = opts(q).map(o => o.v).filter(v => values.includes(v));
  if (paths.length !== values.length || paths.length === 1) return;
  if (paths.length && (c.none.includes(id) || paths.some(v => c.no[id]?.includes(v)))) return;
  put(c.explore, id, paths);
  changed();
}

/** Keep both saves Keep going on each option, so every reader of the answers already understands it. */
export function setKeepBoth(q: Question, on: boolean) {
  const c = S.cur, id = q.id;
  if (!S.Q || !canKeepBoth(S.Q, q)) return;
  put(c.more, id, on ? opts(q).map(o => o.v) : []);
  if (on) { delete c.picks[id]; delete c.no[id]; c.none = c.none.filter(x => x !== id); }
  changed();
}

/** One option's answer: Pick, Take further, Keep going, No, or nothing. A second tap on the same one clears it.
    While exploring, Pick settles the question, so its Take further answers go. Take further on any option opens it again. */
export function setStance(q: Question, v: string, next: Stance | undefined) {
  const c = S.cur, id = q.id;
  if (next === "no" && c.explore[id]?.includes(v)) return;
  if (stanceOf(q, c, v) === next) return;
  const wasDecided = c.decided.includes(id);
  // Leave every stance this option holds, then take the new one.
  if (q.kind === "several") { const arr = without(c.picks[id] as string[] | undefined, v); if (arr.length) c.picks[id] = arr; else delete c.picks[id]; }
  else if (c.picks[id] === v) delete c.picks[id];
  put(c.more, id, without(c.more[id], v));
  put(c.no, id, without(c.no[id], v));
  if (q.exploring && next === "pick" && !wasDecided) delete c.picks[id];
  if (next === "pick" || next === "further") {
    if (q.kind === "several") c.picks[id] = [...((c.picks[id] as string[] | undefined) ?? []), v];
    else c.picks[id] = v; // pick one: picking another option moves the pick
  } else if (next === "more") put(c.more, id, [...(c.more[id] ?? []), v]);
  else if (next === "no") put(c.no, id, [...(c.no[id] ?? []), v]);
  if (next) c.none = c.none.filter(x => x !== id);
  c.decided = c.decided.filter(x => x !== id);
  if (q.exploring && c.picks[id] && (next === "pick" || (wasDecided && next !== "further"))) c.decided.push(id);
  changed();
}
/** The settings tried in a prototype stay out of this answer. */
export function leaveTried(q: Question) { delete S.cur.tried[q.id]; changed(); }
/** Go or not yet: one of two, and a second tap clears it. */
export function setGo(q: Question, v: "go" | "notyet" | undefined) {
  if (v) S.cur.picks[q.id] = v; else delete S.cur.picks[q.id];
  changed();
}
/** None of these clears the question's other answers. Its words stay. */
export function setNone(q: Question, on: boolean) {
  const c = S.cur, id = q.id;
  if (on && c.explore[id]?.length) return;
  c.none = c.none.filter(x => x !== id);
  if (on) { c.decided = c.decided.filter(x => x !== id); c.none.push(id); delete c.picks[id]; delete c.more[id]; delete c.no[id]; }
  changed();
}
/** A comment is about the picture that was on the page when it was written, also when it is saved later. */
function wroteOn(id: string) { if (S.looks[id]) S.wrote[id] = S.looks[id].print; }
export function setNote(id: string, text: string) {
  const t = text.trim();
  if (t) S.cur.notes[id] = t; else delete S.cur.notes[id];
  wroteOn(id);
  changed(true);
}
const commentsIn = (rd?: Round): Record<string, Mark[]> => Object.fromEntries((rd?.keepOpen ?? []).map(id => [id, rd?.marks?.[id] ?? []]));
/** The marks that were sent on a question before this answer, as comments. */
export const marksSent = (id: string): Mark[] => S.Q?.questions.some(q => q.id === id && q.kind === "look") ? [] : [...marksBefore(id, S.A?.rounds?.[S.R]), ...(S.commented[id] ?? [])];
/** A question's marks, all its pictures at once. Numbers follow the order made on each picture and close up after a delete. */
export function setMarks(id: string, list: Mark[]) {
  const seen: Record<string, number> = {};
  const out = list.filter(m => m.text.trim()).map(m => ({ ...m, n: (seen[m.picture] = (seen[m.picture] ?? 0) + 1) }));
  // Comments sent before keep their numbers, and these go on from there.
  numberOn(out, marksSent(id), S.commented[id] ? [] : S.A?.rounds?.[S.R]?.marks?.[id] ?? []);
  if (out.length) S.cur.marks[id] = out; else delete S.cur.marks[id];
  wroteOn(id);
  changed();
}
/** The tick under a "What I heard" line. */
export function setNotWhatIMeant(id: string, on: boolean) {
  const c = S.cur;
  c.notWhatIMeant = c.notWhatIMeant.filter(x => x !== id);
  if (on) c.notWhatIMeant.push(id);
  changed();
}
/** Looks good, taking that back, or looking again for a message nobody could confirm. It is saved apart from the round, so it never sends an
 * answer that isn't finished. */
let lookTurn = 0;
export async function tapLook(id: string, to: "good" | "back" | "again" | "removed"): Promise<boolean> {
  const it = S.looks[id];
  if (!it || S.looking) return false;
  const round = S.R;
  let done = false;
  S.looking = id; S.lookError = null; lookTurn++; emit();
  try {
    await flight; // An answer on its way lands first.
    const r = await fetch(base + "/looked", { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ question: id, print: it.print, round, stamp: S.STAMP, expectedCanceled: canceledNow, to }) });
    if (r.status !== 409 && !r.ok) throw Error(String(r.status));
    const now = r.ok || r.headers.get("content-type")?.includes("json") ? await r.json() : null;
    lookTurn++;
    // The page moved to a new round meanwhile. This reply is about the one before.
    if (S.R !== round) { S.looking = null; emit(); return false; }
    if (now?.saved) {
      done = true;
      if (to !== "again") S.tapped.add(id);
      // A picture may have been replaced meanwhile, also the tapped one. This reply brings no pictures, so what the page still shows keeps its own
      // print, and the page loads the new picture with the new one.
      const stale = (other: string, l: Look) => !!S.looks[other] && S.looks[other].print !== l.print;
      const all: Looks = now.looks ?? { [id]: { print: now.print, looked: now.looked, before: now.before, telling: now.telling } };
      const old = stale(id, all[id]);
      S.looks = { ...S.looks, ...Object.fromEntries(Object.entries(all).filter(([other, l]) => !stale(other, l))) };
      if (old && !editing()) await load(false).catch(() => {});
    } else {
      // Show what is there now, unless that would take away something being written.
      if (!editing()) await load(false).catch(() => {});
      S.lookError = { id, text: now?.message ?? "This changed since. Look at it again first." };
    }
  } catch { S.lookError = { id, text: "Couldn’t save it. Try again." }; }
  S.looking = null; emit();
  return done;
}
export function change(id: string) { S.reopened[id] = true; S.jump = id; emit(); }
export function keep(id: string) {
  delete S.reopened[id];
  const c = S.cur;
  const q = S.Q?.questions.find(x => x.id === id);
  for (const o of q?.options ?? []) delete c.notes[noteKey(q!, o.v)];
  c.decided = c.decided.filter(x => x !== id);
  delete c.picks[id]; delete c.explore[id]; delete c.notes[id]; delete c.more[id]; delete c.no[id]; delete c.marks[id]; c.none = c.none.filter(x => x !== id);
  changed();
}

// Send the exact revision tapped, including a note still waiting for its autosave.
export const hasFeedback = () => answersIn(S.cur);
export function canSend(mode: SendMode) {
  const recipient = S.recipient;
  return !!recipient && (!recipient.delivery || recipient.delivery === "waiting" || (recipient.delivery === "unconfirmed" && mode === "again"))
    && !S.sending && !S.stale && !S.conflict && hasFeedback();
}
export function sendPicks(mode: SendMode) {
  if (!canSend(mode)) return;
  S.sending = true;
  S.sendError = "";
  emit();
  if (lastSeq === savedSeq) return void sendSaved(savedSeq, mode);
  clearTimeout(noteTimer);
  sendAfterSave = { seq: lastSeq, mode };
  save();
}
async function sendSaved(seq: number, mode: SendMode) {
  const waiting = Object.entries(S.looks).filter(([, l]) => !l.looked).map(([id]) => id);
  try {
    const response = await fetch(base + "/send", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ round: S.R, seq, stamp: S.STAMP, mode, prints: Object.fromEntries(Object.entries(S.looks).map(([id, l]) => [id, l.print])) }),
    });
    if (response.status === 409) {
      S.sendError = "This page changed. Reload the saved picks before sending.";
      return;
    }
    const result = await response.json();
    if (!response.ok || !result.delivery) throw Error("No receipt");
    // Finished work that went with the answer stays where it is on this visit, with Put back.
    for (const id of waiting) S.tapped.add(id);
    // A comment that was saved before and has gone out now keeps its number.
    if (S.A.rounds?.[S.R]?.seq === seq) S.commented = commentsIn(S.A.rounds[S.R]);
    if (seq === lastSeq && S.recipient) S.recipient = { ...S.recipient, delivery: result.delivery, detail: undefined };
  } catch {
    S.sendError = "Your picks are saved, but couldn’t be sent. Try again, or copy them from the menu.";
  } finally { S.sending = false; emit(); }
}

// ---------- Copy ----------
export function copy() {
  const t = view().summary(SET!);
  const fallback = () => { S.copyText = t; setStatus("Select the text above and copy it", "idle"); };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(t).then(() => { S.copyText = ""; setStatus("Copied", "ok"); }, fallback);
  else fallback();
}

// ---------- Current questions and earlier rounds ----------
type Data = Partial<Meta> & { looks?: Looks; shown?: string; settledCount?: number; sizes?: Record<string, [number, number]>; recipient?: Recipient | null; received?: Received; stamp: string; questions: QuestionSet; answers?: Answers; pictures?: Record<string, string> };
async function fetchData(full: boolean): Promise<Data> {
  const r = await fetch(base + (full ? "/history" : "/data"), { cache: "no-store", signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/** Merge historical records only. A draft, a pending save and its delivery receipt
 * can all change while the earlier pictures and answers load. */
export async function loadHistory() {
  if (!S.Q || !S.hiddenSettled || S.history === "loading") return;
  const topic = S.Q;
  S.history = "loading";
  emit();
  try {
    const d = await fetchData(true);
    if (topic !== S.Q) return;
    if (S.STAMP !== d.stamp || S.R !== (d.questions.round ?? 1)) throw Error("Page changed");
    S.Q = d.questions;
    const rounds = { ...d.answers?.rounds };
    const current = S.A.rounds?.[S.R];
    if (current) rounds[S.R] = current;
    else delete rounds[S.R];
    S.A = { ...S.A, rounds };
    S.sizes = { ...d.sizes, ...S.sizes };
    S.PICS = { ...d.pictures, ...S.PICS };
    S.hiddenSettled = 0;
    S.history = "loaded";
  } catch {
    if (topic !== S.Q) return;
    S.history = "error";
  }
  emit();
}
function editing() {
  return S.sending || S.conflict || S.stale || writing || lastSeq !== savedSeq ||
    !!S.canceling || document.activeElement?.matches("textarea, input, [contenteditable]") || document.querySelector("[data-viewer], dialog[data-explore-dialog][open]");
}
/** Asked after the page shows, because the app can take a while to answer. */
let appTurn = 0;
/** The app sent them here, because it can't show all of this. Sending them back would go in a circle. */
const fromApp = new URLSearchParams(location.search).get("from") === "app";
function findApp() {
  if (fromApp) return;
  const turn = ++appTurn;
  fetch(base + "/app", { cache: "no-store", signal: AbortSignal.timeout(15_000) }).then(r => (r.ok ? r.json() : {})).catch(() => ({})).then((d: Partial<Elsewhere>) => {
    if (turn !== appTurn) return;
    const next = d.link && d.name ? { name: d.name, link: d.link } : null;
    if (next?.link === S.app?.link && next?.name === S.app?.name) return;
    S.app = next; emit();
  });
}
export function load(first: boolean): Promise<void> {
  const startedAt = lastSeq, round = S.R, looked = lookTurn;
  const full = S.history === "loaded" || S.history === "loading";
  return fetchData(full).then(d => {
    // A tap, save or request for earlier rounds supersedes the light response.
    if (!first && (editing() || lastSeq !== startedAt || S.R !== round || lookTurn !== looked)) return;
    if (!full && (S.history === "loading" || S.history === "loaded")) return;
    const newRound = d.questions.round || 1;
    if (newRound !== S.R) { S.reopened = {}; S.tapped.clear(); }
    S.looks = d.looks ?? {}; S.shown = d.shown; S.lookError = null;
    S.Q = d.questions; S.A = d.answers || { rounds: {} }; S.R = newRound; S.STAMP = d.stamp; S.PICS = d.pictures || {};
    S.sizes = d.sizes ?? {};
    S.meta = { canPark: !!d.canPark && !mobile, parked: d.parked ?? null };
    S.hiddenSettled = d.settledCount ?? 0;
    S.history = full ? "loaded" : "idle";
    S.recipient = d.recipient ?? null; S.received = d.received ?? null;
    S.commented = !S.recipient || S.recipient.delivery ? commentsIn(S.A.rounds?.[S.R]) : {};
    S.sendError = "";
    const server = S.A.rounds?.[S.R];
    S.cur = fromRound(server); S.wrote = {};
    lastSeq = savedSeq = server?.seq ?? 0; canceledNow = canceledStamp(S.A);
    // Only recover drafts on arrival. A second open tab may have its own draft while we poll.
    const local = first || newRound !== round ? draft() : null;
    if (local && (local.expectedSeq !== undefined || local.seq > savedSeq)) {
      // Drafts created before comparison support cannot explicitly clear a saved comparison.
      const pending = fromRound({ ...local, explore: local.explore ?? server?.explore });
      if (JSON.stringify(pending) === JSON.stringify(S.cur)) clearDraft(local.seq);
      else {
        if (S.recipient) S.recipient.delivery = null;
        S.received = null; // It was about the answer that was sent, not this one.
        S.cur = pending; S.wrote = { ...local.prints };
        lastSeq = local.seq;
        // Older local copies had no base version. Keep them available to copy, never replay them blindly.
        for (const n of local.sent ?? []) sent.add(n);
        S.conflict = (local.expectedSeq !== savedSeq && !sent.has(savedSeq)) || lastSeq <= savedSeq;
        // A recovered local draft can include a Change that never reached the server.
        // Include its original question even if the initial response omitted it.
        if (S.hiddenSettled) void loadHistory();
      }
    }
    for (const q of S.Q.questions || []) if ((q.round || 1) < S.R && answered(q, S.cur)) S.reopened[q.id] = true;
    document.title = S.Q.title || "Picks";
    if (S.conflict) setStatus("Not saved", "bad");
    else if (lastSeq !== savedSeq) { setStatus("Saving", "busy"); save(); }
    else {
      const any = hasFeedback();
      setStatus(any ? "Saved" : "Nothing answered yet", any ? "ok" : "idle");
    }
    findApp();
  });
}
let polls = 0, polling = false; // One look at a time, so a slow computer never gets a pile of them.
function poll() {
  // A message about a look has no stamp of its own, so the page looks again while one is on its way. One that waits can wait for hours.
  const telling = Object.values(S.looks).map(l => l.telling), due = telling.includes("soon") || (telling.includes("waiting") && ++polls % 8 === 0);
  if (document.hidden || !S.Q || polling || editing()) return;
  polling = true;
  fetch(base + "/stamp", { cache: "no-store", signal: AbortSignal.timeout(60_000) }).then(r => r.json()).then((d: { stamp: string; seq: number; canceled?: string; looked?: string; shown?: string; received?: string; recipient?: Recipient | null }) => {
    if ((due || d.shown !== S.shown || (d.received ?? "") !== receivedStamp(S.received) || (d.looked !== undefined && d.looked !== lookedStamp(S.A)) || d.stamp !== S.STAMP || d.seq !== savedSeq || (d.canceled ?? "") !== canceledStamp(S.A) || d.recipient?.name !== S.recipient?.name || d.recipient?.delivery !== S.recipient?.delivery || d.recipient?.detail !== S.recipient?.detail || d.recipient?.t3 !== S.recipient?.t3) && !editing()) return load(false); // The next look waits for this too.
  }).catch(() => {}).finally(() => { polling = false; });
}
export function start() {
  if (!SET) return; // The home page loads itself.
  load(true).catch(() => { S.failed = true; emit(); });
  setInterval(poll, 4000);
  document.addEventListener("visibilitychange", () => { poll(); if (!document.hidden && S.Q) findApp(); });
}
