import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ArrowUpRight, Check, ChevronDown, ChevronRight, CircleAlert, Clock, Link2, LoaderCircle, MessageSquare, PanelLeft, Pause, Search, Send, Undo2, X } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { ConfirmCancel, RowMenu, putBack } from "./Cancel";
import type { Canceling } from "./Cancel";
import { Html } from "./Question";
import { setTabIcon } from "./tabIcon";
import { goWord, project } from "./logic";
import type { Answers, Mark, Question, QuestionSet } from "./logic";

const I = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
type State = "doing" | "done" | "stuck" | "held";
type Progress = { at: string; text: string; state: State };
export type Row = {
  id: string; title: string; round: number; date: string; open: number; needs: number; done: boolean; parked?: string | null; requester?: string; threadId?: string;
  delivery?: string | null; detail?: string; pending?: boolean; area: string | null; ask: "finished" | "question" | "words" | "told" | null; branch: string | null; builds: string | null;
  question: string | null; exploring: boolean; ideas: number; picture: string | null; progress: Progress | null; yes: string | null; later: string | null;
};
type Offer = { id: string; text: string; count: number };
type HomeData = { rows: Row[]; offers: Offer[]; board: boolean };
type Card = { branch: string; title: string; named: boolean; area: string | null; part: string | null; joined: boolean; files: number; small: boolean; changed: string; waits: string[]; state: "hold" | "finished" | null; inside: string | null };
type Board = { cards: Card[]; at: string | null; stale: boolean; quiet: number };
type Decision = { id: string; round: number; at: string; title: string; area: string | null; yes: boolean; lines: { title: string; answer: string; words: string[] }[]; picture: string | null; canceled?: boolean };
type Rule = { id: string; text: string; on: boolean; said?: string; at?: string };
type Ask = { stamp: string; questions: QuestionSet & { ask?: { kind: string; quote?: string; names?: string[] } }; answers: Answers; pictures: Record<string, string>; sizes: Record<string, [number, number]>; recipient: { name: string } | null };

const url = (id: string, more = "") => "/picks/" + encodeURIComponent(id) + more;
const file = (id: string, img: string) => url(id, "/files/" + img.split("/").map(encodeURIComponent).join("/"));
const load = async <T,>(route: string): Promise<T> => { const r = await fetch(route, { cache: "no-store", signal: AbortSignal.timeout(60_000) }); if (!r.ok) throw Error(String(r.status)); return r.json(); };
const say = (route: string, body: unknown, keepalive = false) => fetch(route, { method: "POST", keepalive, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const who = (r: Row) => r.area ?? r.requester ?? r.title;
const time = (at: string) => { const d = new Date(at), today = d.toDateString() === new Date().toDateString(); return d.toLocaleString("en-US", today ? { hour: "numeric", minute: "2-digit" } : { month: "short", day: "numeric" }); };
const day = (at: string) => { const d = new Date(at), n = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5); return n === 0 ? "Today" : n === 1 ? "Yesterday" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() && { year: "numeric" }) }); };
const COUNT = ["Nothing needs", "One thing needs", "Two things need", "Three things need", "Four things need", "Five things need", "Six things need"];
const KIND = { finished: "Finished design", question: "Question", words: "Goes outside", told: "" } as const;
/** How long a tap can be taken back before it is sent. */
const UNDO = 5000;

const live = (r: Row) => !r.parked && !r.done;
const unsent = (r: Row) => live(r) && !!r.pending;
const needsNow = (r: Row) => live(r) && !unsent(r) && r.needs > 0 && !r.later;
const canWait = (r: Row) => live(r) && !unsent(r) && r.open > 0 && !needsNow(r);
const recent = (at: string) => Date.now() - Date.parse(at) < 4 * 864e5;
/** What happened to something since the person's yes. An answer that has not arrived comes before anything else. */
function stands(r: Row): { text: string; state: State; at?: string } | null {
  if (r.delivery === "waiting" && (r.detail || r.ask)) return { text: r.detail ? `${who(r)} hasn’t got your answer. Trying again` : `On its way to ${who(r)}`, state: r.detail ? "stuck" : "doing" };
  if (r.delivery === "unconfirmed") return { text: `Checking that ${who(r)} got your answer`, state: "doing" };
  if (r.progress) return { text: r.progress.text, state: r.progress.state, at: r.progress.at };
  return r.ask && r.yes ? { text: r.yes === "notyet" ? `${who(r)} has your answer` : `Sent to ${who(r)}`, state: "doing" } : null;
}
const wasDone = (r: Row) => !r.parked && !needsNow(r) && !canWait(r) && !unsent(r) && !!stands(r) && (!stands(r)!.at || recent(stands(r)!.at!) || stands(r)!.state !== "done");

const stateIcon = (s: State) => s === "done" ? <Check {...I} /> : s === "stuck" ? <CircleAlert {...I} /> : s === "held" ? <Pause {...I} /> : <LoaderCircle {...I} className="spin" />;
/** A picture that has moved or gone leaves its place to the icon. */
function Thumb({ r }: { r: Row }) {
  const [gone, setGone] = useState(false);
  return <span className="h-thumb">{r.picture && !gone ? <img src={file(r.id, r.picture)} alt="" loading="lazy" onError={() => setGone(true)} /> : r.ask === "words" ? <Send {...I} /> : <MessageSquare {...I} />}</span>;
}
const Group = ({ title, children }: { title?: string; children: ReactNode }) => <section className="h-sec">{title && <h2>{title}</h2>}<div className="h-group">{children}</div></section>;

/** One tap that can still be taken back. It is saved at once, and sent when the time is up or the page closes. */
type Pending = { id: string; text: string; undo: () => Promise<void>; send: (last?: boolean) => Promise<void> };

type Listed = (query: string, onCancel: (what: Canceling) => void, turn: number) => ReactNode;
const letGo = (r: Row): Canceling => ({ id: r.id, round: r.round, title: r.ask ? r.title : r.question && r.open === 1 ? r.question : r.title, count: r.open, unsent: r.pending, who: r.requester ?? null, waiting: r.needs > 0 });

export function Home({ archive, theme }: { archive: Listed; theme: ReactNode }) {
  const [canceling, setCanceling] = useState<Canceling | null>(null), [turn, setTurn] = useState(0);
  const [data, setData] = useState<HomeData | null>(null), [failed, setFailed] = useState(false);
  const [tab, setTab] = useState(() => location.hash.slice(1) || "inbox"), [find, setFind] = useState("");
  const [side, setSide] = useState(() => localStorage.getItem("picks:side") === "1"), [open, setOpen] = useState<string | null | undefined>(undefined);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const pending = useRef<Pending | null>(null), timer = useRef<number | undefined>(undefined), search = useRef<HTMLInputElement>(null);

  // The regular look waits for the one before it, so a slow computer never gets a pile of them. An older answer never replaces a newer one.
  const asked = useRef(0), got = useRef(0), busy = useRef(0);
  const refresh = () => {
    const turn = ++asked.current; busy.current++;
    const newest = (then: () => void) => () => { busy.current--; if (turn > got.current) { got.current = turn; then(); } };
    return load<HomeData>("/picks/_home").then(d => newest(() => { setData(d); setFailed(false); })(), newest(() => setFailed(true)));
  };
  useEffect(() => {
    document.title = project.name || "Picks";
    void refresh();
    const beat = setInterval(() => { if (!document.hidden && !pending.current && !busy.current) void refresh(); }, 5000);
    const shown = () => { if (document.hidden) leave(); else void refresh(); }, hash = () => setTab(location.hash.slice(1) || "inbox");
    // Leaving the page sends what was tapped, and so does locking a phone, which pauses the page. Undo is only for the person looking at it.
    const leave = () => { const p = pending.current; if (!p) return; pending.current = null; setToast(null); void p.send(true); };
    document.addEventListener("visibilitychange", shown); addEventListener("hashchange", hash); addEventListener("pagehide", leave);
    return () => { clearInterval(beat); document.removeEventListener("visibilitychange", shown); removeEventListener("hashchange", hash); removeEventListener("pagehide", leave); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const note = (text: string, undo?: () => void) => { clearTimeout(timer.current); setToast({ text, undo }); timer.current = window.setTimeout(() => setToast(null), undo ? UNDO : 3500); };
  const settle = async () => { const p = pending.current; pending.current = null; if (p) { await p.send(); await refresh(); } };
  const hold = async (next: Pending) => {
    await settle();
    pending.current = next;
    setOpen(undefined);
    await refresh();
    note(next.text, () => { void undo(); });
    window.setTimeout(() => { if (pending.current === next) void settle(); }, UNDO);
  };
  const undo = async () => { const p = pending.current; pending.current = null; setToast(null); if (p) { await p.undo(); setOpen(p.id); await refresh(); } };
  const act = async (route: string, body: unknown, text: string) => {
    const r = await say(route, body).catch(() => null);
    note(r?.ok ? text : "That didn’t work. Nothing changed."); await refresh();
  };

  const canceled = async (what: Canceling, at: string) => {
    setCanceling(null); setTurn(n => n + 1); await refresh();
    note("Canceled", () => { setToast(null); void putBack(what.id, { at }).then(() => { setTurn(n => n + 1); return refresh(); }, () => note("Couldn’t put it back. Try it from Decisions.")); });
  };
  const rows = data?.rows ?? [], held = pending.current?.id;
  const needs = rows.filter(r => needsNow(r) && r.id !== held), wait = rows.filter(r => canWait(r) && r.id !== held), notSent = rows.filter(r => unsent(r) && r.id !== held);
  const done = rows.filter(r => wasDone(r) || r.id === held).sort((a, b) => Date.parse(stands(b)?.at ?? "") - Date.parse(stands(a)?.at ?? "") || 0);
  const current = open === undefined ? needs.find(r => r.ask)?.id ?? null : open;
  setTabIcon(needs.length);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el?.matches("input, textarea")) return;
      if (e.key === "/") { e.preventDefault(); search.current?.focus(); }
      const to = { y: "yes", n: "no", l: "later" }[e.key.toLowerCase()];
      if (to && tab === "inbox") (document.querySelector(`.h-item [data-key=${to}]`) as HTMLElement | null)?.click();
      if (e.key.toLowerCase() === "z" && pending.current) void undo();
    };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  });
  const jump = (id: string) => { setOpen(id); if (innerWidth < 760) setSide(false); requestAnimationFrame(() => document.querySelector(".h-item")?.scrollIntoView({ block: "nearest" })); };
  const flip = () => { localStorage.setItem("picks:side", side ? "0" : "1"); setSide(!side); };
  const tabs = [["inbox", "Inbox"], ...(data?.board ? [["board", "Board"]] : []), ["decisions", "Decisions"]] as [string, string][];
  const searching = find.trim() !== "";

  const inbox = !data ? <p className="muted">{failed ? "Couldn’t load the inbox. Trying again." : "Loading"}</p> : <>
    <h1>{(COUNT[needs.length] ?? `${needs.length} things need`) + " you"}</h1>
    {failed && <p className="h-bad" role="status">Couldn’t reach Picks. This is what it said last.</p>}
    {needs.length ? <Group>{needs.map(r => r.ask && current === r.id ? <AskItem key={r.id} r={r} hold={hold} act={act} note={note} onCancel={() => setCanceling(letGo(r))} /> : <InboxRow key={r.id} r={r} onOpen={r.ask ? () => setOpen(r.id) : undefined} onCancel={() => setCanceling(letGo(r))} />)}</Group>
      : <div className="h-group h-calm"><b>You’re done for now</b><span className="muted">Everything below can wait.</span></div>}
    {!!wait.length && <Group title="When you have time">{wait.map(r => r.ask && current === r.id ? <AskItem key={r.id} r={r} hold={hold} act={act} note={note} onCancel={() => setCanceling(letGo(r))} /> : <InboxRow key={r.id} r={r} onOpen={r.ask ? () => setOpen(r.id) : undefined} onCancel={() => setCanceling(letGo(r))} />)}</Group>}
    {!!notSent.length && <Group title="Answered, but not sent">{notSent.map(r => <RowMenu key={r.id} label={r.title} items={[{ name: "Open", href: url(r.id) }, { name: "Cancel these answers…", run: () => setCanceling(letGo(r)) }]}><div className="h-row" data-set={r.id}><Thumb r={r} /><span className="h-main"><a className="h-t" href={url(r.id)}>{r.title}</a><span className="h-m">{[r.area, r.date.replace(/, \d{4}$/, "")].filter(Boolean).join(" · ")}</span></span>
      <Button type="button" size="sm" variant="secondary" onClick={() => void sendDraft(r, note, refresh)}>Send</Button></div></RowMenu>)}</Group>}
    {!!(done.length || data.offers.length) && <section className="h-sec"><h2>Done for you</h2>
      {data.offers.map(o => <div className="h-offer" key={o.id}><b>Stop asking about this?</b><span>{o.text}. You’ve said yes {o.count} times in a row, and you’d still see each one here.</span>
        <span className="h-acts"><Button type="button" size="sm" className="accentBtn" onClick={() => void act("/picks/_rules", { id: o.id, text: o.text, on: true }, "They’ll stop asking. You can change it in Decisions.")}>Stop asking</Button>
          <Button type="button" size="sm" variant="secondary" onClick={() => void act("/picks/_rules", { id: o.id, text: o.text, on: false }, "You’ll keep being asked")}>Keep asking</Button></span></div>)}
      {!!done.length && <div className="h-group">{done.map(r => <DoneRow key={r.id} r={r} waiting={r.id === held} act={act} />)}</div>}</section>}
  </>;

  return <div className="app home">
    <header className="bar h-bar">
      <div className="bar-l">{tab === "inbox" && !searching && <button type="button" className="icon-btn" aria-label="Sidebar" aria-expanded={side} onClick={flip} data-side><PanelLeft {...I} /></button>}<span className="bar-t">{project.name || "Picks"}</span></div>
      <nav className="h-tabs" aria-label="Pages">{tabs.map(([k, n]) => <a key={k} href={"#" + k} aria-current={tab === k ? "page" : undefined} onClick={() => setFind("")}>{n}{k === "inbox" && !!needs.length && <span className="to-pick">{needs.length}</span>}</a>)}</nav>
      <div className="bar-r"><label className="h-find"><Search {...I} /><input ref={search} type="search" placeholder="Search" aria-label="Find a topic" value={find} onChange={e => setFind(e.target.value)} /></label>{theme}</div>
    </header>
    <div className="h-shell">
      {tab === "inbox" && side && !searching && <Side needs={needs} wait={wait} unsent={notSent} current={current} onJump={jump} />}
      <main className={"main solo" + (tab === "board" ? " h-wide" : "")}>
        {searching ? archive(find, setCanceling, turn) : tab === "board" && data?.board ? <BoardTab rows={rows} /> : tab === "decisions" ? <Decisions act={act} archive={by => archive(by, setCanceling, turn)} turn={turn} onBack={(id, at) => void putBack(id, { at }).then(() => { note("It’s back"); setTurn(n => n + 1); return refresh(); }, () => note("That didn’t work. Nothing changed."))} /> : inbox}
      </main>
    </div>
    {canceling && <ConfirmCancel what={canceling} onClose={() => setCanceling(null)} onDone={at => void canceled(canceling, at)} />}
    {toast && <div className="h-toast" role="status">{toast.text}{toast.undo && <button type="button" onClick={toast.undo}>Undo</button>}</div>}
  </div>;
}

async function sendDraft(r: Row, note: (t: string) => void, refresh: () => Promise<unknown>) {
  try {
    const d = await load<Ask>(url(r.id, "/data")), round = d.questions.round ?? 1, seq = d.answers.rounds?.[round]?.seq;
    const sent = await say(url(r.id, "/send"), { round, seq, stamp: d.stamp, mode: "steer" });
    note(sent.ok ? `Sent to ${who(r)}` : "It changed since. Open it to check your answers first.");
  } catch { note("Couldn’t send it. Your answers are still saved."); }
  await refresh();
}

function InboxRow({ r, onOpen, onCancel }: { r: Row; onOpen?: () => void; onCancel: () => void }) {
  const about = r.ask ? KIND[r.ask] : `${r.exploring ? "Exploring, round" : "Round"} ${r.round}${r.ideas ? `, ${r.ideas} ${r.exploring ? "ideas" : "options"}` : ""}`;
  const inside = <><Thumb r={r} /><span className="h-main"><span className="h-t">{r.ask ? r.title : r.question ?? r.title}</span><span className="h-m">{[...new Set([r.area ?? (r.ask ? null : r.title), about, r.requester])].filter(Boolean).join(" · ")}</span></span></>;
  const row = onOpen ? <button type="button" className="h-row" data-set={r.id} onClick={onOpen}>{inside}<ChevronDown {...I} /></button> : <a className="h-row" data-set={r.id} href={url(r.id)}>{inside}<ChevronRight {...I} /></a>;
  return <RowMenu label={r.title} items={[{ name: "Open", href: url(r.id) }, { name: r.open > 1 ? `Cancel ${r.open} questions…` : "Cancel this question…", run: onCancel }]}>{row}</RowMenu>;
}

function Side({ needs, wait, unsent, current, onJump }: { needs: Row[]; wait: Row[]; unsent: Row[]; current: string | null; onJump: (id: string) => void }) {
  const li = (r: Row) => r.ask ? <button type="button" key={r.id} aria-current={current === r.id || undefined} onClick={() => onJump(r.id)}>{r.title}</button> : <a key={r.id} href={url(r.id)}>{r.question ?? r.title}</a>;
  return <aside className="h-side" aria-label="Everything in the inbox">
    <div><h2>Needs you</h2>{needs.length ? needs.map(li) : <p className="muted small">Nothing</p>}</div>
    {!!wait.length && <div><h2>When you have time</h2>{wait.map(li)}</div>}
    {!!unsent.length && <div><h2>Answered, but not sent</h2>{unsent.map(r => <a key={r.id} href={url(r.id)}>{r.title}</a>)}</div>}
  </aside>;
}

/** One thing to answer without leaving the page. */
function AskItem({ r, hold, act, note, onCancel }: { onCancel: () => void; r: Row; hold: (p: Pending) => Promise<void>; act: (route: string, body: unknown, text: string) => Promise<void>; note: (t: string) => void }) {
  const [d, setD] = useState<Ask | null>(null), [no, setNo] = useState(false), [text, setText] = useState(""), [pins, setPins] = useState<Mark[]>([]), [menu, setMenu] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { let on = true; load<Ask>(url(r.id, "/data")).then(x => { if (!on) return; setD(x); }, () => note("Couldn’t open it. Try again.")); return () => { on = false; }; }, [r.id, r.round]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (no) box.current?.focus(); }, [no]);
  if (!d) return <div className="h-item"><p className="h-m">{r.area}</p><h3>{r.title}</h3><p className="muted">Loading</p></div>;
  const round = d.questions.round ?? 1, q = d.questions.questions.find(x => !x.replacedBy && (x.round ?? 1) === round && x.kind !== "look") as Question | undefined, saved = d.answers.rounds?.[round];
  if (!q) return <div className="h-item"><h3>{r.title}</h3></div>;
  const words = text.trim(), marks = pins.filter(m => m.text.trim());

  /** Saves first. The send waits for Undo. */
  async function answer(pick: string | null, done: string) {
    const before = saved?.seq ?? 0, seq = Math.max(before + 1, Date.now() * 1000), body = { round, expectedSeq: before, seq, picks: pick ? { [q!.id]: pick } : {}, notes: words && no ? { [q!.id]: words } : {}, marks: marks.length && no ? { [q!.id]: marks } : {} };
    const ok = await say(url(r.id, "/answers"), body).then(x => x.ok, () => false);
    if (!ok) return note("Couldn’t save that. It may have changed, so look again.");
    let gone = false;
    await hold({ id: r.id, text: done,
      send: async last => { if (gone) return; gone = true; if (!d!.recipient) return; await say(url(r.id, "/send"), { round, seq, stamp: d!.stamp, mode: "steer" }, last).catch(() => {}); },
      undo: async () => { gone = true; await say(url(r.id, "/answers"), { round, expectedSeq: seq, seq: seq + 1, picks: {} }).catch(() => {}); } });
  }
  const later = (until: string, when: string) => { setMenu(false); void act("/picks/_later", { id: r.id, until }, `Put away ${when}`); };
  const point = (img: string, e: React.MouseEvent<HTMLElement>) => {
    const size = d.sizes[img]; if (!no || !size) return;
    const b = e.currentTarget.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
    setPins([...pins, { n: pins.length + 1, picture: img, option: null, kind: "point", x, y, px: [], of: size, text: "", stamp: d.pictures[img] ?? "" }]);
  };
  const ask = d.questions.ask, go = q.kind === "go", send = r.ask === "words", hasPictures = !!q.pictures?.length;
  return <article className="h-item" data-set={r.id} aria-label={r.title}>
    <div className="h-ih"><div><p className="h-m">{[r.area, r.ask && KIND[r.ask]].filter(Boolean).join(" · ")}</p><h3>{r.title}</h3></div>
      <RowMenu label={r.title} items={[{ name: "Open", href: url(r.id) }, { name: "Cancel this question…", run: onCancel }]} /></div>
    {hasPictures && <div className="h-shots">{q.pictures!.map(p => { const size = d.sizes[p.img]; return <figure key={p.img}>
      <div className={"h-shot" + (no ? " pointing" : "")} style={size ? { aspectRatio: size.join(" / "), maxWidth: size[0] } : undefined} onClick={e => point(p.img, e)}>
        <img src={file(r.id, p.img)} alt={p.alt ?? p.caption ?? r.title} />
        {pins.map((m, i) => m.picture === p.img && <span className="pin st sm" key={i} style={{ left: m.x * 100 + "%", top: m.y * 100 + "%" }}>{i + 1}</span>)}
        {!no && <a className="h-see" href={url(r.id)}>See it large<ArrowUpRight {...I} size={14} /></a>}</div>
      {p.caption && <Html as="figcaption" className="h-m" text={p.caption} />}</figure>; })}</div>}
    {q.why && <Html as="p" className="h-why" text={q.why} />}
    {!!q.items?.length && <ul className="h-why">{q.items.map(t => <Html as="li" key={t} text={t} />)}</ul>}
    {ask?.quote && <blockquote className="h-quote">{ask.quote}</blockquote>}
    {!!ask?.names?.length && <p className="h-why">New name{ask.names.length > 1 ? "s" : ""}: <b>{ask.names.join(", ")}</b></p>}
    {go && q.for && !no && <p className="h-then"><ChevronRight {...I} />If you tap {goWord(q, "go")}, {who(r)} will {q.for.trim().replace(/\.$/, "")}.</p>}
    {no ? <div className="h-no">
      <label className="h-m" htmlFor={"no-" + r.id}>{go ? "Say what’s off." : "Your answer."}{hasPictures && " Tap the picture to point at it."}</label>
      <textarea id={"no-" + r.id} ref={box} rows={3} maxLength={4000} value={text} onChange={e => setText(e.target.value)} />
      {pins.map((m, i) => <span className="h-pin" key={i}><span className="pin st sm">{i + 1}</span><input value={m.text} placeholder="What about this spot?" aria-label={"About spot " + (i + 1)} autoFocus onChange={e => setPins(pins.map((p, n) => n === i ? { ...p, text: e.target.value } : p))} />
        <button type="button" className="icon-btn" aria-label={"Remove spot " + (i + 1)} onClick={() => setPins(pins.filter((_, n) => n !== i).map((p, n) => ({ ...p, n: n + 1 })))}><X {...I} /></button></span>)}
      <span className="h-acts"><Button type="button" size="sm" className="accentBtn" disabled={!words && !marks.length} onClick={() => void answer(go ? "notyet" : null, `Sending to ${who(r)}`)}>Send to {who(r)}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => { setNo(false); setPins([]); }}>Cancel</Button></span></div>
      : <div className="h-acts">
        {go ? <><Button type="button" className="accentBtn" data-key="yes" onClick={() => void answer("go", send ? "Sending it" : `Telling ${who(r)}`)}>{send ? <Send {...I} /> : <Check {...I} />}{goWord(q, "go")}</Button>
          <Button type="button" variant="secondary" data-key="no" onClick={() => setNo(true)}>{goWord(q, "notyet")}</Button></>
          : <>{q.options?.map(o => <button type="button" className="h-opt" key={o.v} onClick={() => void answer(o.v, `Telling ${who(r)}`)}>{o.img && <img src={file(r.id, o.img)} alt={o.alt ?? ""} />}<b>{o.name}</b>{o.words && <span className="h-m">{o.words}</span>}</button>)}
            <Button type="button" size="sm" variant="ghost" data-key="no" onClick={() => setNo(true)}><MessageSquare {...I} />Answer in words</Button></>}
        <span className="menu-w h-later"><Button type="button" size="sm" variant="ghost" data-key="later" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Clock {...I} />Later</Button>
          {menu && <div className="menu" role="menu">{[...(new Date().getHours() < 19 ? [["tonight", "Tonight", "until tonight"]] : []), ["tomorrow", "Tomorrow morning", "until tomorrow"], ...(r.branch ? [["needed", "When it holds something up", "until it holds something up"]] : [])].map(([k, n, w]) => <button type="button" role="menuitem" className="menu-i" key={k} onClick={() => later(k, w)}>{n}</button>)}</div>}</span>
      </div>}
  </article>;
}

function DoneRow({ r, waiting, act }: { r: Row; waiting: boolean; act: (route: string, body: unknown, text: string) => Promise<void> }) {
  const [sure, setSure] = useState(false), s = waiting ? { text: `Going to ${who(r)} in a few seconds`, state: "doing" as State, at: undefined } : stands(r)!;
  const change = (to: string, text: string) => { setSure(false); void act(url(r.id, "/change"), { to }, text); };
  const can = !waiting && !!r.requester && !["waiting", "unconfirmed"].includes(r.delivery ?? "") && r.yes !== "notyet";
  return <><div className="h-row" data-set={r.id}><Thumb r={r} /><span className="h-main"><a className="h-t" href={url(r.id)}>{r.title}</a><span className={"h-st " + s.state}>{stateIcon(s.state)}{s.text}{s.at ? ", " + time(s.at) : ""}</span></span>
    {can && (s.state === "held" ? <Button type="button" size="sm" variant="secondary" onClick={() => change("on", `Telling ${who(r)} to go on`)}>Go on</Button>
      : s.state === "done" ? <Button type="button" size="sm" variant="secondary" aria-expanded={sure} onClick={() => setSure(!sure)}>Put back</Button>
        : <Button type="button" size="sm" variant="secondary" onClick={() => change("hold", `Telling ${who(r)} to hold`)}>Hold</Button>)}</div>
    {sure && <div className="h-sure"><b>Put it back?</b><span>{who(r)} takes it out, and tells you what else that changed.{r.builds ? ` ${r.builds} is built on it.` : ""}</span>
      <span className="h-acts"><Button type="button" size="sm" className="accentBtn" onClick={() => change("back", `Asking ${who(r)} to put it back`)}><Undo2 {...I} />Put it back</Button><Button type="button" size="sm" variant="ghost" onClick={() => setSure(false)}>Keep it</Button></span></div>}</>;
}

// ---- Decisions
function Decisions({ act, archive, turn, onBack }: { turn: number; onBack: (id: string, at: string) => void; act: (route: string, body: unknown, text: string) => Promise<void>; archive: (query: string) => ReactNode }) {
  const [data, setData] = useState<{ decisions: Decision[]; rules: Rule[] } | null>(null), [by, setBy] = useState<"day" | "topic">("day"), [more, setMore] = useState(40);
  const read = () => load<{ decisions: Decision[]; rules: Rule[] }>("/picks/_decisions").then(setData, () => {});
  useEffect(() => { void read(); }, [turn]);
  const days: [string, Decision[]][] = [];
  for (const d of (data?.decisions ?? []).slice(0, more)) { const name = day(d.at), last = days.at(-1); if (last?.[0] === name) last[1].push(d); else days.push([name, [d]]); }
  return <><div className="h-top"><h1>What you’ve decided</h1><div className="h-seg">{(["day", "topic"] as const).map(k => <button type="button" key={k} aria-pressed={by === k} onClick={() => setBy(k)}>By {k}</button>)}</div></div>
    {by === "topic" ? archive("") : <div className={"h-log" + (data?.rules.length ? " has-rules" : "")}>
      <div className="h-stack">{!data ? <p className="muted">Loading</p> : !days.length ? <p className="muted">Nothing yet. Your answers show up here once you send them.</p> : days.map(([name, list]) => <Group key={name} title={name}>{list.map(d => { const row = <a className="h-row" key={d.id + d.at} href={url(d.id)}>
        <span className={"h-tick" + (d.yes ? " yes" : "")}>{d.yes ? <Check {...I} /> : d.lines.some(l => l.answer) ? <X {...I} /> : <MessageSquare {...I} />}</span>
        <span className="h-main"><span className="h-t">{d.title}</span>{d.lines.slice(0, 3).map((l, i) => <span className="h-line" key={i}>{l.answer && <Html as="span" text={d.lines.length > 1 ? `${l.title}${/[?.!:]$/.test(l.title) ? "" : ":"} ${l.answer}` : l.answer} />}{l.words.map(w => <q key={w}>{w}</q>)}</span>)}
          {d.lines.length > 3 && <span className="h-m">and {d.lines.length - 3} more</span>}<span className="h-m">{[d.area, `Round ${d.round}`, time(d.at)].filter(Boolean).join(" · ")}</span></span>
        {d.picture && !d.canceled && <span className="h-thumb"><img src={file(d.id, d.picture)} alt="" loading="lazy" onError={e => { e.currentTarget.parentElement!.hidden = true; }} /></span>}</a>;
        return d.canceled ? <div className="h-rw" key={d.id + d.at}>{row}<Button type="button" size="sm" variant="secondary" onClick={() => onBack(d.id, d.at)}>Put back</Button></div> : row; })}</Group>)}
        {!!data && data.decisions.length > more && <Button type="button" variant="secondary" size="sm" onClick={() => setMore(more + 60)}>Show earlier</Button>}</div>
      {!!data?.rules.length && <Group title="Rules you’ve set">{data.rules.map(r => <label className="h-rule" key={r.id}><span><b>{r.text}</b>{r.said && <span className="h-m">“{r.said}”</span>}</span>
        <input type="checkbox" role="switch" checked={r.on} onChange={e => { const on = e.target.checked; void act("/picks/_rules", { id: r.id, on }, on ? "On" : "Off. You’ll be asked again").then(read); }} /></label>)}</Group>}
    </div>}</>;
}

// ---- The board. It is only for looking: every card comes from Git or from an open topic.
type Work = Card & { stage: 0 | 1 | 2 | 3; row?: Row };
const STAGES = ["Drawing", "With you", "Joining", "On main"];
function BoardTab({ rows }: { rows: Row[] }) {
  const [board, setBoard] = useState<Board | null>(null), [shut, setShut] = useState<string[] | null>(null), [card, setCard] = useState<string | null>(null), [old, setOld] = useState("");
  useEffect(() => { let busy = false; const read = () => { if (document.hidden || busy) return; busy = true; void load<Board>("/picks/_board").then(setBoard, () => setBoard(b => b && { ...b, stale: true })).finally(() => { busy = false; }); }; read(); const beat = setInterval(read, 15_000); return () => clearInterval(beat); }, []);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === "Escape") setCard(null); }; addEventListener("keydown", key); return () => removeEventListener("keydown", key); }, []);
  if (!board) return <><h1>Where the work is</h1><p className="muted">Reading the branches</p></>;
  const topicOf = (branch: string) => rows.filter(r => r.branch === branch && !r.parked).sort((a, b) => b.needs - a.needs || b.open - a.open)[0];
  const work: Work[] = board.cards.map(c => { const row = topicOf(c.branch); return { ...c, row, area: c.area ?? row?.area ?? null, title: c.named || !row ? c.title : row.title, stage: c.joined ? 3 : row && (row.needs || row.open) && !row.pending ? 1 : row?.yes === "go" ? 2 : 0 }; });
  // Small jobs with no branch: topics the person is only told about.
  for (const r of rows) if (r.ask === "told" && !r.branch && r.progress && !r.parked) work.push({ branch: "", title: r.title, named: true, area: r.area, part: null, joined: r.progress.state === "done", files: 0, small: true, changed: r.progress.at, waits: [], state: null, inside: null, row: r, stage: r.progress.state === "done" ? 3 : 0 });
  // Two designs the person said yes to, in one branch with no question of its own: that is a group on its way to main, and its parts go with it.
  const groups = new Set(work.filter(w => !w.joined && !w.row && work.filter(k => k.inside && k.inside === w.branch && k.row?.yes === "go").length > 1).map(w => w.branch));
  for (const w of work) if (w.stage === 0 && w.row?.yes !== "notyet" && (groups.has(w.branch) || groups.has(w.inside ?? ""))) w.stage = 2;
  const days = (w: Work) => Math.floor((Date.now() - Date.parse(w.changed)) / 864e5), off = (w: Work) => w.state && !w.row?.needs, still = (w: Work) => !off(w) && w.stage === 0 && days(w) >= board.quiet;
  // A branch inside another one goes in with it. It has a line of its own only when someone gave it a title or a topic.
  const within = (w: Work) => work.filter(k => k.inside && k.inside === w.branch);
  const shown = work.filter(w => w.stage === 3 ? days(w) < 3 : !still(w) && !off(w) && !(w.inside && !w.named && !w.row)), key = (w: Work) => w.branch || "job:" + w.row!.id;
  const name = (branch: string) => work.find(w => w.branch === branch)?.title ?? branch;
  const state = (w: Work): [string, boolean] => w.row?.needs && w.stage < 3 ? [w.row.ask === "finished" ? "Needs your answer" : "Has a question for you", true] : w.stage === 1 ? ["When you have time", false] : w.waits.length ? ["Waits for: " + name(w.waits[0]) + (w.waits.length > 1 ? `, and ${w.waits.length - 1} more` : ""), false]  : off(w) ? [w.area ?? "", false] : w.inside ? ["Part of: " + name(w.inside), false] : within(w).length ? [within(w).length === 1 ? "One more branch is in it" : `${within(w).length} more branches are in it`, false] : still(w) ? [`Still for ${days(w)} days`, false] : ["", false];
  const areas = [...new Set(shown.map(w => w.area ?? "No area yet"))].sort((a, b) => Number(a === "No area yet") - Number(b === "No area yet") || a.localeCompare(b)), inArea = (a: string) => shown.filter(w => (w.area ?? "No area yet") === a);
  const isShut = (a: string) => shut ? shut.includes(a) : areas.length > 1 && !inArea(a).some(w => state(w)[1]);
  const flip = (a: string) => setShut(isShut(a) ? areas.filter(x => isShut(x) && x !== a) : [...areas.filter(isShut), a]);
  const label = (w: Work) => off(w) ? (w.state === "hold" ? "On hold" : "Finished") : STAGES[w.stage];
  const track = (w: Work) => <span className="h-track"><span className="h-steps" data-stage={w.stage} data-you={w.row?.needs && w.stage === 1 ? 1 : 0}>{STAGES.map((s, i) => <i key={s} data-on={i <= w.stage ? 1 : 0} />)}</span><span className="h-m">{label(w)}</span></span>;
  const piece = (w: Work, kid = false) => { const [t, you] = state(w); return <button type="button" key={key(w)} className={"h-piece" + (kid ? " kid" : "") + (w.small ? " small" : "")} onClick={() => setCard(key(w))}><span className="h-main"><span className="h-t">{w.title}</span>{t && <span className={"h-m" + (you ? " you" : "")}>{t}</span>}</span>{track(w)}</button>; };
  const pick = work.find(w => key(w) === card), holds = pick?.branch ? work.filter(w => w.waits.includes(pick.branch)) : [];
  return <><div className="h-top"><h1>Where the work is</h1><p className={"h-m" + (board.stale ? " you" : "")} role="status">{board.stale ? (board.at ? `Can’t read Git right now. This is from ${time(board.at)}` : "Can’t read Git right now") : `Read from Git and Picks at ${time(board.at!)}`}</p></div>
    {areas.length ? <div className="h-group">{areas.map(a => { const list = inArea(a).sort((x, y) => Number(state(y)[1]) - Number(state(x)[1]) || Number(x.stage === 3) - Number(y.stage === 3) || Number(x.small) - Number(y.small) || Date.parse(y.changed) - Date.parse(x.changed)), top = list[0], [t, you] = state(top), moving = list.filter(w => w.stage < 3).length, joined = list.length - moving;
      return <div className="h-area" key={a}><button type="button" className="h-ah" aria-expanded={!isShut(a)} onClick={() => flip(a)}><ChevronRight {...I} /><b>{a}</b><span className={"h-m" + (you ? " you" : "")}>{isShut(a) && top.title + (t ? ". " + t : "")}</span><span className="h-m">{[moving && moving + " moving", joined && joined + " on main"].filter(Boolean).join(", ")}</span></button>
        {!isShut(a) && <div className="h-in">{list.filter(w => !list.some(p => p !== w && w.part && p.branch === w.part)).map(w => <div key={key(w)}>{piece(w)}{list.filter(k => k !== w && k.part && k.part === w.branch).map(k => piece(k, true))}</div>)}</div>}</div>; })}</div> : <p className="muted">Nothing is moving.</p>}
    {([["hold", work.filter(w => off(w) && w.state === "hold"), n => `${n} on hold`], ["finished", work.filter(w => off(w) && w.state === "finished"), n => `${n} finished`], ["still", work.filter(still), n => `${n} ${n === 1 ? "branch hasn’t" : "branches haven’t"} moved in ${board.quiet} days`]] as [string, Work[], (n: number) => string][]).map(([id, list, says]) => !!list.length && <section className="h-sec" key={id}><button type="button" className="linkish h-old" aria-expanded={old === id} onClick={() => setOld(old === id ? "" : id)}>{says(list.length)}</button>{old === id && <div className="h-group h-quiet">{list.sort((a, b) => Date.parse(b.changed) - Date.parse(a.changed)).map(w => piece(w))}</div>}</section>)}
    {pick && <><div className="h-scrim" onClick={() => setCard(null)} /><aside className="h-panel" role="dialog" aria-label={pick.title}>
      <div className="h-top"><p className="h-m">{[pick.area, pick.branch ? (pick.joined ? null : pick.small ? "Small" : "Big") : "A small job"].filter(Boolean).join(" · ")}</p><button type="button" className="icon-btn" aria-label="Close" autoFocus onClick={() => setCard(null)}><X {...I} /></button></div>
      <h2>{pick.title}</h2>{pick.row?.picture && <a className="h-shot" href={url(pick.row.id)}><img src={file(pick.row.id, pick.row.picture)} alt="" /></a>}{track(pick)}
      <dl>{pick.inside && <><dt>Part of</dt><dd><button type="button" className="linkish" onClick={() => setCard(pick.inside)}>{name(pick.inside)}</button></dd></>}
        {!!pick.waits.length && <><dt>Waits for</dt><dd>{pick.waits.map(b => <button type="button" className="linkish" key={b} onClick={() => setCard(b)}>{name(b)}</button>)}</dd></>}
        {!!holds.length && <><dt>Holds up</dt><dd>{holds.map(w => <button type="button" className="linkish" key={w.branch} onClick={() => setCard(w.branch)}>{w.title}</button>)}</dd></>}
        {!!within(pick).length && <><dt>In it</dt><dd>{within(pick).map(w => <button type="button" className="linkish" key={w.branch} onClick={() => setCard(w.branch)}>{w.title}</button>)}</dd></>}
        {pick.branch && <><dt>Branch</dt><dd>{pick.branch}</dd></>}{!!pick.files && <><dt>Size</dt><dd>{pick.files} {pick.files === 1 ? "file" : "files"}</dd></>}<dt>Last change</dt><dd>{day(pick.changed)}, {new Date(pick.changed).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</dd>
        {pick.row && <><dt>In Picks</dt><dd><a className="linkish" href={url(pick.row.id)}>{pick.row.title}</a></dd></>}</dl>
      <p className="h-m"><Link2 {...I} size={14} /> {off(pick) ? "It’s moving again as soon as its branch changes." : pick.branch ? "All of this is read from Git and Picks. A wait ends by itself when the other branch is on main." : "This job has no branch, so its manager wrote it down."}</p></aside></>}
  </>;
}
