/* What the page works out for itself. What counts as an answer, and how one reads, comes from the server's own rules. */
import { STALE, answered, canceledAt, comparison, describe, goesFurther, has, isLetter, letter, markPlace, marksOf, noted, optionNotes, opts, roundKey, saidBefore } from "../../../scripts/lib/rules.mjs";
import type { Answers, Cur, Question, QuestionSet, Round } from "../../../scripts/lib/rules.mjs";

export { answered, canceledAt, canceledStamp, lookedStamp, roundKey, canExplore, canKeepBoth, comparison, describe, goesFurther, hasFeedback, isLetter, keptBoth, letter, madeFrom, marksOf, nameOf, noted, noteKey, optionNotes, openQuestions, opts, saidBefore, sourceLink, step, triedOn, whereOf } from "../../../scripts/lib/rules.mjs";
export type { Answers, Cur, Heard, Mark, Opt, Pic, Design, Question, QuestionSet, Round, Source } from "../../../scripts/lib/rules.mjs";

/** Whose picks these are, and the project's colors. The server fills this in from picks.config.json. */
type Project = { name: string; person: string; port?: number; accent: { light: string; dark: string }; onAccent: { light: string; dark: string };
  /** The project's own tab colors, and its mark for when nothing is open. */
  tab?: { open?: { light: string; dark: string }; done?: { light: string; dark: string }; mark?: string } };
export const project: Project = (window as { picksProject?: Project }).picksProject
  ?? { name: "", person: "", accent: { light: "#1C1D20", dark: "#ECEAE5" }, onAccent: { light: "#FFFFFF", dark: "#17181A" } };

export type Stance = "pick" | "further" | "more" | "no";
export type Band = "open" | "changing" | "settled" | "gone";

export const emptyCur = (): Cur => ({ picks: {}, explore: {}, notes: {}, more: {}, no: {}, none: [], decided: [], marks: {}, notWhatIMeant: [], tried: {} });
export const fromRound = (r: Round | undefined): Cur => JSON.parse(JSON.stringify({
  picks: r?.picks ?? {}, explore: r?.explore ?? {}, notes: r?.notes ?? {}, more: r?.more ?? {}, no: r?.no ?? {}, none: r?.none ?? [], decided: r?.decided ?? [],
  marks: r?.marks ?? {}, notWhatIMeant: r?.notWhatIMeant ?? [], tried: r?.tried ?? {},
}));
export function esc(s: unknown): string {
  return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as Record<string, string>)[c]);
}
/** The same text without its markup. */
export const plain = (t: string) => t.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1");
/** Plain text with **bold** and [words](https://link). Nothing else is read as markup. */
/** A list of short sentences as one line. One without an ending gets a semicolon before the next. */
const ends = (s: string) => /[.!?…:;]["”’)]*$/.test(s.replace(/\*+$/, "").replace(/\[([^\]]+)\]\([^)]*\)$/, "$1").replace(/\*+$/, ""));
export const inLine = (list: unknown) => [list].flat().map(s => String(s ?? "").trim()).filter(Boolean).reduce((all, s) => (all ? all + (ends(all) ? " " : "; ") + s : s), "");
export function fmt(s: unknown): string {
  return esc(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label: string, url: string) => {
      // A link to this page's own address also has to open on a phone. Anything else that address once served is gone.
      const own = project.port ? new RegExp(`^http://(?:localhost|127\\.0\\.0\\.1):${project.port}(/.*)?$`).exec(url) : null;
      const at = own && (/^\/?$/.test(own[1] ?? "") ? "/picks" : own[1]);
      if (at && !/^\/picks(?:[/?#]|$)/.test(at)) return label + " (archived)";
      return `<a href="${at || url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    });
}

export const goWord = (q: Question, v: "go" | "notyet") =>
  v === "go" ? q.goLabel || q.options?.find(o => o.v === "go")?.name || "Go" : q.notYetLabel || q.options?.find(o => o.v === "notyet")?.name || "Not yet";

/** The stance a round's answers hold on one option. */
export function stanceOf(q: Question, c: Cur, v: string): Stance | undefined {
  const p = c.picks[q.id];
  if (q.kind === "several" ? Array.isArray(p) && p.includes(v) : p === v) return goesFurther(q, c) ? "further" : "pick";
  if ((c.more[q.id] ?? []).includes(v)) return "more";
  if ((c.no[q.id] ?? []).includes(v)) return "no";
  return undefined;
}

export type Glyph = "picked" | "more" | "no" | "none" | "note" | "open" | "notyet";
/** What the side list shows for a question, at a glance. */
export function glance(q: Question, c: Cur): { glyph: Glyph; label: string } {
  if (c.none.includes(q.id)) return { glyph: "none", label: "None" };
  const p = c.picks[q.id];
  if (q.kind === "go" && typeof p === "string") return { glyph: p === "go" ? "picked" : "notyet", label: goWord(q, p as "go" | "notyet").split(",")[0] };
  const paths = comparison(q, c);
  if (paths) return { glyph: has(p) ? "picked" : "more", label: "Explore " + paths };
  if (p && has(p)) return { glyph: goesFurther(q, c) ? "more" : "picked", label: [].concat(p as never).map((x: string) => letter(q, x)).join(", ") };
  const more = c.more[q.id] ?? [];
  if (more.length) return { glyph: "more", label: more.map(x => letter(q, x)).join(", ") };
  const no = c.no[q.id] ?? [];
  if (no.length) return { glyph: "no", label: no.map(x => letter(q, x)).join(", ") };
  if (noted(q, c) || marksOf(c, q.id).length) return { glyph: "note", label: "Note" };
  return { glyph: "open", label: "" };
}

/** Each finished thing in this round: what it shows now, whether it was looked at, and where the message about it is. */
export type Look = { missing?: boolean; print: string; looked: { at: string; how: "good" | "comment" | "answered" | "cleared" | "removed" } | null; before?: { at: string; how: "good" | "comment" } | null; telling: "soon" | "sent" | "waiting" | "unconfirmed" | null };
export type Looks = Record<string, Look>;
/** What became of a finished thing from a round that has passed. */
export function lookWord(q: Question, A: Answers): string {
  const how = A.looked?.[q.id]?.how;
  const words: Record<string, string> = { good: "Looks good", answered: "Sent with your answer", cleared: "Cleared", removed: "Removed" };
  return words[how ?? ""] ?? (Object.values(A.rounds ?? {}).some(rd => answered(q, rd) || saidBefore(q, rd).length) ? "Commented" : "Shown");
}
/** The view of one set at one moment: what band each question is in. */
export class SetView {
  Q: QuestionSet; A: Answers; R: number; cur: Cur; reopened: Record<string, boolean>; looks: Looks; tapped: Set<string>;
  constructor(Q: QuestionSet, A: Answers, R: number, cur: Cur, reopened: Record<string, boolean>, looks: Looks = {}, tapped = new Set<string>()) { this.Q = Q; this.A = A; this.R = R; this.cur = cur; this.reopened = reopened; this.looks = looks; this.tapped = tapped; }
  get questions() { return this.Q.questions || []; }
  /** The latest answer from a round before this one, or null. */
  earlier(q: Question): { round: number; rd: Round } | null {
    for (let r = this.R - 1; r >= (q.round || 1); r--) {
      const rd = this.A.rounds?.[r];
      if (rd && (answered(q, rd) || (q.kind === "look" && saidBefore(q, rd).length))) return { round: r, rd };
    }
    return null;
  }
  /** When this round's unsent answers were let go of. */
  get roundCanceled() { return canceledAt(this.A, roundKey(this.R)); }
  band(q: Question): Band {
    if (q.replacedBy) return "gone";
    if (canceledAt(this.A, q.id) && (this.roundCanceled || !answered(q, this.cur))) return "settled";
    if ((q.round || 1) === this.R) {
      // One tapped on this visit stays where it is, so Undo is right there.
      const how = q.kind === "look" && !this.tapped.has(q.id) && !answered(q, this.cur) && this.looks[q.id]?.looked?.how;
      return how === "good" || how === "answered" || how === "cleared" || how === "removed" ? "settled" : "open";
    }
    if (q.kind === "look") return "settled";
    if (this.reopened[q.id] || answered(q, this.cur)) return this.earlier(q) ? "changing" : "open";
    return this.earlier(q) ? "settled" : "open";
  }
  open() { return this.questions.filter(q => { const b = this.band(q); return b === "open" || b === "changing"; }); }
  settled() { return this.questions.filter(q => this.band(q) === "settled"); }
  /** Finished work nobody has looked at yet. */
  toLook() { return this.open().filter(q => q.kind === "look" && !this.looks[q.id]?.looked && (!!this.looks[q.id]?.before || !answered(q, this.cur))); }
  toPick() { return this.open().filter(q => q.kind !== "look"); }
  count() { const ask = this.toPick(); return { done: ask.filter(q => answered(q, this.cur)).length, total: ask.length }; }

  /** Copy this round with a stable reference to the topic and round. */
  summary(set: string): string {
    const Q = this.Q, { done, total } = this.count();
    const ind = (t: string, pad: string) => t.replace(/\n/g, "\n" + pad);
    const lines = [(Q.title || set) + " · round " + this.R + " · " + done + " of " + total + " answered" + (Q.date ? " (" + Q.date + ")" : "")];
    for (const q of this.questions) {
      const b = this.band(q);
      if (b !== "open" && b !== "changing") continue;
      const note = this.cur.notes[q.id];
      const marks = marksOf(this.cur, q.id).map(m => "  " + markPlace(q, m) + ": " + ind(m.text, "    ") + (m.stale ? "\n    " + STALE : ""));
      if (q.kind === "look") { if (note) lines.push("- " + q.title + ", note: " + ind(note, "  ")); else if (marks.length) lines.push("- " + q.title + ", notes on the pictures:"); lines.push(...marks); continue; }
      const d = describe(q, this.cur);
      lines.push("- " + q.title + ": " + (d || "not answered yet") + (b === "changing" ? " (changed from round " + this.earlier(q)!.round + ")" : ""));
      for (const v of this.cur.explore[q.id] ?? []) {
        const label = opts(q).find(o => o.v === v)?.name ?? v;
        lines.push("  - " + (isLetter(v) ? v.toUpperCase() : v) + " · " + label);
      }
      for (const n of optionNotes(q, this.cur)) lines.push("  Note on " + letter(q, n.v) + ": " + ind(n.text, "    "));
      if (note) lines.push("  Note: " + ind(note, "  "));
      lines.push(...marks);
    }
    const nw = (Q.heard ?? []).filter(h => this.cur.notWhatIMeant.includes(h.id));
    for (const h of nw) lines.push("- Not what I meant: " + h.said.replace(/\s+/g, " ").slice(0, 120) + " (" + h.id + ")");
    for (const f of Q.noteFields || []) if (this.cur.notes[f.id]) lines.push("- " + (f.short || f.id) + ": " + ind(this.cur.notes[f.id], "  "));
    lines.push("", "Picks · " + set + " r" + this.R);
    return lines.join("\n");
  }
}

/** What goes on without the answers: "Meanwhile: drawing the book page." */
export function meanwhile(Q: QuestionSet): string {
  const m = (Q.meanwhile || "").trim().replace(/\.$/, "");
  return m ? "Meanwhile: " + m + "." : "";
}
/** The page's top line: how many are left to pick and what continues in the meantime. */
export function yours(Q: QuestionSet, open: Question[], cur: Cur): string {
  const left = open.filter(q => q.kind !== "look" && glance(q, cur).glyph === "open");
  const n = left.length, w = Q.waiting ? left.filter(q => Q.waiting!.includes(q.id)).length : n;
  const m = meanwhile(Q), progress = m ? " " + m : "";
  if (!n) return "Nothing to pick." + progress;
  if (!w) return n + " to pick, when you like." + progress;
  return n + " to pick. " + (w === 1 ? "One answer is" : w + " answers are") + " needed to continue." + progress;
}
