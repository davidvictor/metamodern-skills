export type Kind = "one" | "several" | "go" | "look";
/** Where the pictures came from: a label such as "Homepage, version 3", and an https link when there is one. */
export type Source = string | { label?: string; url?: string };
/** What the pictures were made from, when they come out of a repository. */
export type Design = { branch: string; commit: string; screen?: string };
export type Opt = { v: string; name: string; words?: string; img?: string; caption?: string; alt?: string; maxWidth?: number; rec?: boolean; mock?: string; source?: Source; design?: Design;
  /** On a prototype: what to try in this version. */
  try?: string };
/** A setting of a prototype. `says` is how it reads in an answer: a text with {value} for a range, or one text for each value. */
export type Knob = { id: string; name: string } & ({ kind: "range"; min: number; max: number; step?: number; value: number; says?: string }
  | { kind: "choice"; value: string; options: [string, string][]; says?: Record<string, string> } | { kind: "switch"; value: boolean; says?: { on?: string; off?: string } });
export type Play = { format: string; file: string; hash: string; devices?: string[]; looks?: string[]; knobs?: Knob[]; pictures?: string[] };
/** Settings changed in a prototype, by option, and which file it was. */
export type Tried = { hash: string; choices: Record<string, { knobs: Record<string, string | number | boolean> }> };
export type Pic = { img: string; caption?: string; alt?: string; maxWidth?: number };
export type Question = {
  id: string; round?: number; kind: Kind; title: string; why?: string; layout?: string; options?: Opt[]; calls?: string | string[]; for?: string;
  /** Finds out what's worth pushing further. It never waits and recommends nothing. */
  exploring?: boolean;
  /** The person's words that narrowed this part, when the project explores first. */
  narrowed?: string;
  replacedBy?: string; items?: string[];
  /** On a look: what is new in this version, in a few words. */
  changed?: string; goLabel?: string; notYetLabel?: string; pictures?: Pic[]; source?: Source; design?: Design; play?: Play;
};
export type Block = { tag?: string; tone?: string; title?: string; items?: string[]; quotes?: { text: string; who?: string }[] };
export type NoteField = { id: string; label: string; short?: string };
/** A picture comment from the last round, its detail and what changed. */
export type Heard = { id: string; cut?: string; said: string; did: string };
export type QuestionSet = {
  heard?: Heard[]; source?: Source; design?: Design; parked?: string | null;
  title: string; kind?: string; round?: number; date?: string; heading?: string; lede?: string; blocks?: Block[]; blocksTitle?: string;
  questions: Question[]; after?: string[]; waiting?: string[]; meanwhile?: string; noteFields?: NoteField[]; done?: boolean;
};
export type PickValue = string | string[];
/** A note left on one spot of a picture. Places are shares of the picture (0 to 1), and in its own pixels (px, of). */
export type Mark = {
  n: number; picture: string; option: string | null; kind: "point" | "area";
  x: number; y: number; w?: number; h?: number; px: number[]; of: [number, number]; text: string; stamp: string;
  /** Put on the picture as it was before. Such a mark has no px, of or stamp, so its spot is never drawn. */
  stale?: true;
};
export type Round = {
  explore?: Record<string, string[]>;
  picks?: Record<string, PickValue>; notes?: Record<string, string>; more?: Record<string, string[]>; no?: Record<string, string[]>;
  /** Exploring questions a pick has settled. On any other exploring question a pick means take further. */
  decided?: string[];
  none?: string[]; marks?: Record<string, Mark[]>; notWhatIMeant?: string[]; seq?: number; savedAt?: string;
  /** What each commented look showed at the time. The server writes it. */
  prints?: Record<string, string>;
  tried?: Record<string, Tried>;
  /** Questions whose words are only a comment, so they wait on. */
  keepOpen?: string[];
  /** Comments that were sent before this answer. The server writes it. */
  said?: { question: string; seq?: number; at?: string; notes: Record<string, string>; marks: Mark[] }[];
  /** Which submission brought each comment on finished work, and the ones sent before it. The server writes it. */
  sentIn?: Record<string, { seq?: number | null; at?: string; earlier?: { question: string; seq: number; at: string; by?: number; notes: Record<string, string>; marks: Mark[]; print?: string }[] }>;
};
/** Someone looked at a finished thing: one tap, a comment, or it left the list with an answer or in the one clearing, which says nothing about whether they liked it, or they put it back by hand. */
export type Looked = { print: string; at: string; how: "good" | "comment" | "answered" | "cleared" | "open"; was?: Looked | null };
export type Answers = { rounds?: Record<string, Round>; set?: string; canceled?: Record<string, string>; looked?: Record<string, Looked> };
export type Cur = Required<Omit<Round, "seq" | "savedAt" | "prints" | "keepOpen" | "said" | "sentIn">>;

type Rd = Round | Cur | undefined | null;
export function has(v: unknown): boolean;
export function isLetter(v: string): boolean;
export function opts(q: Question): Opt[];
export function nameOf(q: Question, v: string): string;
export function letter(q: Question, v: string): string;
export function marksOf(rd: Rd, id: string): Mark[];
export function whereOf(q: Question, m: Mark): string;
export function markPlace(q: Question, m: Mark): string;
export function answered(q: Question, rd: Rd): boolean;
export function onlyComment(q: Question, rd: Rd): boolean;
export const STALE: string;
export function marksBefore(id: string, rd: Rd | { said?: Round["said"] }): Mark[];
export function numberOn(marks: Mark[], before: Mark[], kept?: Mark[]): void;
export function nextNumber(m: Pick<Mark, "picture" | "stamp" | "of">, marks: Mark[], before: Mark[]): number;
export function sameVersion(a: Pick<Mark, "picture" | "stamp" | "of">, b: Pick<Mark, "picture" | "stamp" | "of">): boolean;
export function versionNumber(m: Mark, all: Mark[]): number;
export function saidBefore(q: Question, rd: Rd): NonNullable<Round["said"]>;
export function hasFeedback(rd: Rd): boolean;
export function comparison(q: Question, rd: Round | Cur): string;
export function noteKey(q: Question, v: string): string;
export function optionNotes(q: Question, rd: Rd): { v: string; text: string }[];
export function noted(q: Question, rd: Rd): boolean;
export function goesFurther(q: Question, rd: Rd): boolean;
export function keptBoth(q: Question, rd: Rd): boolean;
export function canKeepBoth(set: QuestionSet, q: Question): boolean;
export function answerText(q: Question, v: PickValue, rd?: Rd): string;
export function step(q: Question): string;
export const PLAY: string;
export function playable(q: Question): boolean;
export function fitsKnob(k: Knob, v: unknown): boolean;
export function triedOn(q: Question, rd: Rd): { v: string; earlier: boolean; text: string }[];
export function describe(q: Question, rd: Round | Cur): string;
export function roundKey(round: number): string;
export function canceledStamp(answers: Answers | undefined): string;
export function lookedStamp(answers: Answers | undefined): string;
export function canceledAt(answers: Answers | undefined, id: string): string | null;
export function openQuestions(set: QuestionSet, answers: Answers | undefined): Question[];
export function picturesOf(q: Question): Map<string, string | null>;
export function canExplore(set: QuestionSet, q: Question): boolean;
export function comparisonProblem(set: QuestionSet, rd: Rd, options?: { historical?: boolean }): string | null;
export function clean(set: QuestionSet, body: unknown): Cur;
export function sourceLink(source: Source | undefined): { label: string; url: string | null } | null;
export function madeFrom(design: Design | undefined | null): string | null;
