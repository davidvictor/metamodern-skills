import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, ChevronDown, Circle, CircleAlert, CircleSlash, House, List, LoaderCircle, MessageSquare, MoreHorizontal, X } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { Checkbox } from "@/components/arc/checkbox/checkbox";
import { ConfirmCancel, RowMenu, remove } from "./Cancel";
import type { Canceling } from "./Cancel";
import { S, SET, askCancel, bringBack, canSend, cancelHere, canceled, closeCancel, change, copy, hasFeedback, loadHistory, reloadSaved, sendPicks, setNotWhatIMeant, standPicks, tapLook, useStore, view } from "./store";
import type { SetEntry } from "./store";
import { answered, canceledAt, describe, fmt, glance, letter, lookWord, marksOf, meanwhile, optionNotes, project, sourceLink, whereOf, yours, plain, saidBefore } from "./logic";
import type { Glyph, Heard, Question, Round, SetView } from "./logic";
import { DesignLine, Html, NoteBox, QuestionCard, SourceLine, Telling, fileSrc, openIn } from "./Question";
import { Home } from "./Home";
import { Viewer } from "./Viewer";
import { setTabIcon } from "./tabIcon";
import type { Gallery } from "./Viewer";

/** A title as plain words, for places a link can't go (the bar, the side list). */
export const I = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
export const glyphIcon = (g: Glyph) =>
  g === "picked" ? <Check {...I} /> : g === "note" ? <MessageSquare {...I} /> : g === "none" ? <CircleSlash {...I} /> :
  g === "more" ? <ArrowRight {...I} /> : g === "no" || g === "notyet" ? <X {...I} /> : <Circle {...I} />;

export default function App() {
  useStore();
  if (!SET) return <Home archive={(query, onCancel, turn) => <Archive query={query} onCancel={onCancel} turn={turn} />} theme={<ThemeSwitch />} />;
  if (S.failed) return <Shell title={project.name || "Picks"}><header className="top"><h1>Couldn’t load these picks</h1><p className="lede">Check the link for {SET} or <a href="/picks">see every picks page</a>.</p></header></Shell>;
  if (!S.Q) return <Shell title={project.name || "Picks"}><header className="top"><p className="muted">Loading</p></header></Shell>;
  return <SetPage />;
}

/** One Light or Dark choice for every page. */
type ViewerTheme = { choice(): string; set(c: string): void; switch(o?: { up?: boolean }): HTMLElement };
const viewerTheme = () => (window as { viewerTheme?: ViewerTheme }).viewerTheme;
const THEMES = [["auto", "Match device"], ["light", "Light"], ["dark", "Dark"]] as const;
/** Use the full switch when the bar has room for it. */
function ThemeSwitch() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => { const t = viewerTheme(); if (!t || !ref.current) return; const s = t.switch(); ref.current.append(s); return () => s.remove(); }, []);
  return <span ref={ref} className="theme-sw" />;
}

const HomeLink = () => <a className="home-btn" href="/picks" aria-label="Every picks page" title="All picks"><House {...I} /></a>;

function Shell({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return <div className="app"><header className="bar"><div className="bar-l"><HomeLink /><span className="bar-sep" aria-hidden>/</span><span className="bar-t">{title}</span></div><div className="bar-r">{right}<ThemeSwitch /></div></header><main className="main solo">{children}</main></div>;
}

const dayOf = (s: SetEntry) => { const t = Date.parse(s.date); return isNaN(t) ? 0 : t; };
const monthOf = (t: number) => t ? new Date(t).toLocaleDateString("en-US", { month: "long", year: "numeric" }) : "No date";

/** Every topic there has ever been: what is still open first, then the rest by month, newest first, then the parked ones. */
function Archive({ query: q, onCancel, turn }: { query: string; onCancel: (what: Canceling) => void; turn: number }) {
  const [list, setList] = useState<SetEntry[] | null>(null);
  useEffect(() => { let on = true; fetch("/picks/_list", { cache: "no-store" }).then(r => r.json()).then(l => { if (on) setList(l); }, () => { if (on) setList([]); }); return () => { on = false; }; }, [turn]);
  if (!list) return <p className="muted">Loading</p>;
  const live = (s: SetEntry) => !s.parked && !s.done;
  const query = q.trim().toLowerCase();
  const shown = list.filter(s => [s.title, s.id, s.requester].some(value => value?.toLowerCase().includes(query))).sort((a, b) => dayOf(b) - dayOf(a) || a.title.localeCompare(b.title));
  const active = (s: SetEntry) => live(s) && (s.open > 0 || s.pending || s.delivery === "waiting" || s.delivery === "unconfirmed");
  const toPick = shown.filter(active);
  const parked = shown.filter(s => s.parked);
  const rest = shown.filter(s => !s.parked && !active(s));
  const months: [string, SetEntry[]][] = [];
  rest.forEach(s => { const m = monthOf(dayOf(s)); const last = months[months.length - 1]; if (last?.[0] === m) last[1].push(s); else months.push([m, [s]]); });
  const row = (s: SetEntry) => <div key={s.id} className="set-row" data-set={s.id}>
    <div className="set-t">
      <a className="set-link" href={"/picks/" + encodeURIComponent(s.id)}>{s.title}</a>
      {s.requester && s.threadId ? <ThreadLink name={s.requester} id={s.threadId} />
        : active(s) && <span className="set-requester">{s.requester ?? "No conversation linked"}</span>}
    </div>
    <span className="set-m">{(s.date ? s.date.replace(/, \d{4}$/, "") + " · " : "") + "Round " + s.round}</span>
    {active(s) && <span className="to-pick">{s.delivery === "waiting" ? "Submitted" : s.delivery === "unconfirmed" ? "Check conversation" : s.open ? s.open + " to pick" : "Ready to send"}</span>}
    {active(s) && !s.delivery && <RowMenu label={s.title} items={[remove(() => onCancel({ id: s.id, round: s.round, title: s.title, count: s.open, unsent: s.pending, who: s.requester }))]} />}
  </div>;
  return <div className="h-stack">
    {!!toPick.length && <section className="sets current" aria-label="Current picks"><div className="set-list">{toPick.map(row)}</div></section>}
    {months.map(([m, l]) => <section className="sets" key={m}><h2 className="sets-h">{m}</h2><div className="set-list">{l.map(row)}</div></section>)}
    {!!parked.length && <section className="sets"><h2 className="sets-h">Parked</h2><p className="muted small">These pages no longer need an answer.</p><div className="set-list">{parked.map(row)}</div></section>}
    {!shown.length && <p className="muted">{list.length ? "No picks page matches." : "No picks pages yet."}</p>}
  </div>;
}

/** Use a real app link on the original tap. If the browser stays here,
 * provide the exact title for clients without a thread URL handler. */
function ThreadLink({ name, id }: { name: string; id: string }) {
  const [help, setHelp] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const clear = () => { clearTimeout(timer.current); setHelp(false); };
    document.addEventListener("visibilitychange", clear);
    return () => { clearTimeout(timer.current); document.removeEventListener("visibilitychange", clear); };
  }, []);
  function follow() {
    clearTimeout(timer.current);
    setCopied(false);
    timer.current = window.setTimeout(() => {
      if (!document.hidden) setHelp(true);
    }, 1500);
  }
  return <span className="set-requester">
    Requested by{" "}
    <a className="thread-link" href={"codex://threads/" + encodeURIComponent(id)} onClick={follow}
      aria-label={"Open " + name + " in ChatGPT"}>{name}<ArrowUpRight {...I} /></a>
    {help && <span className="thread-help" role="status">
      If ChatGPT didn’t open, find this conversation in Codex on this computer or your paired phone.
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(name); setCopied(true); }
        catch { window.prompt("Copy the conversation's name", name); }
      }}>{copied ? "Copied" : "Copy its name"}</button>
      <button type="button" onClick={() => setHelp(false)}>Dismiss</button>
    </span>}
  </span>;
}

function StatusLine() {
  const { text, tone } = S.status;
  if (!text) return null;
  const icon = tone === "ok" ? <Check {...I} /> : tone === "busy" ? <LoaderCircle {...I} className="spin" /> : tone === "bad" ? <CircleAlert {...I} /> : null;
  return <span className={"saved" + (tone === "bad" ? " bad" : "")} role="status" data-status={tone} data-empty={text === "Nothing answered yet" || undefined}>{icon}<span className="saved-t">{text === "Nothing answered yet" ? "No picks yet" : text}</span></span>;
}

/** Where the pictures came from, every picks page, parking and page colors. */
function PageMenu() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", off); addEventListener("keydown", esc);
    return () => { removeEventListener("pointerdown", off); removeEventListener("keydown", esc); };
  }, [open]);
  const m = S.meta;
  const source = sourceLink(S.Q?.source);
  // Answers that were never sent count, even when nothing is left to pick.
  const v = view(), ask = v.toPick(), unsent = !!S.recipient && !S.recipient.delivery && hasFeedback() && !v.roundCanceled, left = v.roundCanceled ? 0 : unsent ? Math.max(1, ask.length) : ask.filter(q => !answered(q, v.cur)).length;
  const park = async (to: "parked" | "back") => { setBusy(true); await standPicks(to); setBusy(false); setOpen(false); };
  // The bar is full on a topic, so its page colors are in this menu, with the same three choices.
  // Read fresh each time the menu draws, so a choice made in another tab shows here too.
  const [, redraw] = useState(0);
  const theme = viewerTheme()?.choice() ?? "auto";
  return <div className="menu-w" ref={ref}>
    <button type="button" className="icon-btn" aria-label="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(o => !o)} data-menu><MoreHorizontal {...I} /></button>
    {open && <div className="menu" role="menu">
      {source?.url && <a role="menuitem" className="menu-i" href={source.url} target="_blank" rel="noreferrer">{openIn(source.url)}</a>}
      {S.recipient && <button role="menuitem" type="button" className="menu-i" data-copy onClick={() => { setOpen(false); copy(); }}>Copy my picks</button>}
      <a role="menuitem" className="menu-i" href="/picks"><span>Every picks page</span></a>
      {!!left && !m?.parked && <button role="menuitem" type="button" className="menu-i" data-cancel-all onClick={() => { setOpen(false); askCancel({ id: SET!, round: S.R, title: plain(S.Q!.title || SET!), count: left, unsent, who: S.recipient?.name, waiting: !!S.Q!.waiting?.length }); }}><span>{unsent ? "Remove these answers…" : "Remove what’s open…"}</span></button>}
      {m?.canPark && <><div className="menu-sep" />
      {m?.parked
        ? <button role="menuitem" type="button" className="menu-i" disabled={busy} onClick={() => park("back")} data-unpark><span>Put back with yours to pick</span></button>
        : <button role="menuitem" type="button" className="menu-i" disabled={busy} onClick={() => park("parked")} data-park><span>Park this picks page</span><span className="menu-h">Its questions stop counting as yours.</span></button>}</>}
      {viewerTheme() && <><div className="menu-sep" /><div className="menu-l">Page colors</div>
        {THEMES.map(([v, name]) => <button key={v} role="menuitemradio" aria-checked={theme === v} type="button" className="menu-i menu-r" onClick={() => { viewerTheme()!.set(v); redraw(n => n + 1); }} data-theme-choice={v}><span>{name}</span>{theme === v && <Check {...I} />}</button>)}</>}
    </div>}
  </div>;
}

const deliveryLabel = { waiting: "Submitted", sent: "Sent", unconfirmed: "Check conversation", queued: "Queued", steered: "Delivered", recorded: "Recorded" };

const waitingFor = {
  turn: (app: string) => `${app} gets your picks at its next step, usually within a few seconds.`,
  grouping: (app: string) => `${app} gets this together with your other answers here, within two minutes, or as soon as you’ve answered everything.`,
  off: () => "T3 Code isn’t running. Your picks are saved, and go to the conversation when it opens.",
  lost: () => "Nobody has your picks yet. The conversation that asked is archived or not in T3 Code. They’re saved.",
  asking: () => "The conversation is waiting for you to answer its own question in T3 Code. It gets your picks after that.",
  problem: (app: string) => `Picks can’t reach ${app} right now and keeps trying. Typing anything in the conversation brings them in too.`,
  closed: () => "The conversation is closed. Open it, or tap Send now to continue it in the background.",
  held: (app: string) => `${app} is holding the message for your OK. Open the conversation and let it through, or type anything there.`,
};

/** What the conversation said about the answer shown. */
function Said() {
  return <>{S.received?.reply && <p data-reply>{S.received.reply.text}</p>}{S.received?.did && <p data-did>Done: {S.received.did.text}</p>}</>;
}

function FeedbackReceipt() {
  const c = S.cur, state = S.recipient?.delivery;
  const count = (n: number, label: string) => n + " " + label + (n === 1 ? "" : "s");
  const picks = Object.values(c.picks).flat().length;
  const comparisons = Object.keys(c.explore).length;
  const other = Object.values(c.more).flat().length + Object.values(c.no).flat().length + c.none.length + c.notWhatIMeant.length;
  const parts = [count(picks, "pick"), ...(comparisons ? [count(comparisons, "comparison")] : []),
    ...(other ? [count(other, "other response")] : []),
    count(Object.keys(c.notes).length, "note"), count(Object.values(c.marks).flat().length, "picture comment")];
  return <div className="feedback-receipt" role="status">
    <strong>{state ? deliveryLabel[state] : "Draft"}</strong> · {parts.join(" · ")}
    {state === "waiting" && <p>{waitingFor[S.recipient!.detail ?? "turn"](S.recipient!.app === "claude" ? "Claude" : "Codex")}</p>}
    {state === "sent" && <p>Sent to the original conversation. It hasn’t recorded this revision yet.</p>}
    {state === "unconfirmed" && <p>Your picks are saved, but Picks can’t see them in the conversation yet. If they aren’t there, tap Resend. Each version is recorded once, even if it arrives twice.</p>}
    {state === "queued" && <p>{S.recipient!.t3 ? "In line in T3 Code. The conversation gets it after its current turn." : "Waiting for Codex to confirm the message."}</p>}
    {state === "recorded" && <Said />}
  </div>;
}

function SendMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const state = S.recipient!.delivery;
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); } };
    addEventListener("pointerdown", outside); addEventListener("focusin", outside); addEventListener("keydown", esc);
    return () => { removeEventListener("pointerdown", outside); removeEventListener("focusin", outside); removeEventListener("keydown", esc); };
  }, [open]);
  const send = (mode: "steer" | "queue" | "again") => { setOpen(false); sendPicks(mode); };
  const main = state === "unconfirmed" ? "again" : "steer";
  const label = S.sending ? "Sending…" : state === "waiting" ? "Send now" : state === "unconfirmed" ? "Resend" : state ? deliveryLabel[state] : "Steer";
  const alternate = !state || state === "waiting";
  return <div ref={ref} className="send-group">
    <button className="send-main" type="button" onClick={() => send(main)} data-send
      disabled={!canSend(main)} title={label + " · " + S.recipient!.name}>{label}</button>
    {alternate && <button ref={trigger} className="send-more" type="button" aria-label="Delivery options"
      aria-expanded={open} onClick={() => setOpen(o => !o)}><ChevronDown {...I} /></button>}
    {open && alternate && <div className="menu send-options">
      <button type="button" className="menu-i" disabled={!canSend("steer")} onClick={() => send("steer")}>
        <span>Steer</span><span className="menu-h">Guide the current work. If the conversation is idle, send now.</span>
      </button>
      <button type="button" className="menu-i" disabled={!canSend("queue")} onClick={() => send("queue")}>
        <span>Queue</span><span className="menu-h">{S.recipient?.t3 ? "Send after the current turn, or now if idle." : S.recipient?.app === "claude" ? "Send now if idle. A busy Claude conversation gets this at its next step." : "Send after the current turn, or now if idle."}</span>
      </button>
    </div>}
  </div>;
}

function SetPage() {
  const v = view();
  const Q = S.Q!;
  const open = v.open(), settled = v.settled();
  const settledCount = settled.length + S.hiddenSettled;
  const { done, total } = v.count();
  setTabIcon(S.meta?.parked ? 0 : total - done); // the tab says how many are still open, as answers come in
  const [listOpen, setListOpen] = useState(false);
  const [gallery, setGallery] = useState<Gallery | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const settledRef = useRef<HTMLDetailsElement>(null);
  // The questions still waiting on a tap, in page order: the bar's Next open and the N key go to the first one after the one in view.
  const left = open.filter(q => q.kind !== "look" && glance(q, v.cur).glyph === "open");
  const nextOpen = () => {
    if (!left.length) return;
    const at = open.findIndex(q => q.id === active);
    const after = left.find(q => open.indexOf(q) > at) ?? left[0];
    jump(after.id);
  };

  // After Change, the question it opened scrolls into view.
  useEffect(() => {
    if (!S.jump) return;
    const el = document.getElementById("q-" + S.jump);
    S.jump = null;
    el?.scrollIntoView({ block: "start" });
  });
  // The side list follows the question in view.
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>("[data-q]")];
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(entries => {
      const seen = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (seen) setActive((seen.target as HTMLElement).dataset.q!);
    }, { rootMargin: "-80px 0px -60% 0px" });
    els.forEach(e => io.observe(e));
    return () => io.disconnect();
  }, [open.length]);
  // N goes to the next question that's still open, unless someone is typing.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key.toLowerCase() !== "n" || e.metaKey || e.ctrlKey || e.altKey || gallery || t.closest("textarea, input, [contenteditable]")) return;
      e.preventDefault(); nextOpen();
    };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  });

  function jump(id: string) { setListOpen(false); document.getElementById(id.startsWith("_") ? id.slice(1) : "q-" + id)?.scrollIntoView({ block: "start" }); }
  const toSettled = () => { setListOpen(false); if (settledRef.current) { settledRef.current.open = true; settledRef.current.scrollIntoView({ block: "start" }); } };
  const crumb = "Round " + S.R + (Q.date ? " · " + Q.date.replace(/, \d{4}$/, "") : "");
  const count = !total ? "Nothing to pick" : done + " of " + total + " answered";
  const n = left.length;
  const waiting = Q.waiting ? left.filter(q => Q.waiting!.includes(q.id)).length : n;

  return <div className="app">
    <header className="bar">
      <div className="bar-l">
        <Button size="sm" variant="ghost" className="list-btn" aria-expanded={listOpen} aria-controls="rail" onClick={() => setListOpen(o => !o)} aria-label="The questions"><List {...I} /></Button>
        <HomeLink /><span className="bar-sep" aria-hidden>/</span>
        <span className="bar-t">{plain(Q.title || SET!)}</span>
        <span className="crumb">{crumb}</span>
      </div>
      <div className="bar-r">
        <span className="count" data-count={done + "/" + total}>{count}</span>
        {n > 0 && <button type="button" className="next-btn" onClick={nextOpen} data-next aria-label="Next open question" title="Next open question (N)"><ArrowDown {...I} /><span>Next open</span></button>}
        <StatusLine />
        <PageMenu />
        {v.roundCanceled ? null : S.recipient
          ? <SendMenu />
          : <Button size="sm" variant="primary" className="accentBtn" onClick={copy} data-copy>Copy my picks</Button>}
      </div>
    </header>
    {/* An answer begun here is finished here, because the app can't send it. Once nothing waits, the app has nothing to show. */}
    {S.app && (n > 0 || v.toLook().length > 0) && !(hasFeedback() && !S.recipient?.delivery) && <div className="banner quiet" data-app><p>You can answer this in {S.app.name} too. Both save to the same place.</p><a className="app-link" href={S.app.link}>Open in {S.app.name} <ArrowUpRight {...I} /></a></div>}
    {S.sendError && <div className="banner" role="alert"><p>{S.sendError}</p><Button size="sm" variant="secondary" onClick={copy}>Copy my picks</Button></div>}
    {S.conflict && <div className="banner" data-conflict role="alert">
      <p>These picks changed elsewhere. Your edits here haven’t saved. Copy them before you reload.</p>
      <Button size="sm" variant="secondary" onClick={copy}>Copy my edits</Button>
      <Button size="sm" variant="primary" className="accentBtn" onClick={reloadSaved}>Reload saved picks</Button>
    </div>}
    {S.stale > 0 && <div className="banner" data-stale role="alert"><p>This page moved to round {S.stale}. Your edits here weren’t saved. Copy them before you reload.</p><Button size="sm" variant="primary" className="accentBtn" onClick={() => location.reload()}>Show the new round</Button></div>}
    {(v.roundCanceled || S.justCanceled) && <div className="banner quiet" data-canceled role="status"><p>{v.roundCanceled ? `You removed these answers on ${new Date(v.roundCanceled).toLocaleDateString("en-US", { month: "long", day: "numeric" })}. They weren’t sent.` : S.justCanceled!.text}</p>
      <Button size="sm" variant="secondary" onClick={() => void bringBack({ at: v.roundCanceled ?? S.justCanceled!.at })}>{v.roundCanceled ? "Put them back" : "Undo"}</Button></div>}
    {S.canceling && <ConfirmCancel what={S.canceling} send={what => (what.look ? tapLook(what.questions![0], "removed").then(done => { if (!done) throw Error("Not removed"); return { at: "" }; }) : cancelHere(what))} onClose={closeCancel} onDone={at => (S.canceling!.look ? askCancel(null) : void canceled(at, S.canceling!.count > 1 ? "Removed. They’re under Settled." : "Removed. It’s under Settled."))} />}
    {S.parkError && <div className="banner" role="alert"><p>{S.parkError}</p></div>}
    {!!S.meta?.parked && <div className="banner quiet" data-parked><p>Parked on {new Date(S.meta.parked + "T12:00").toLocaleDateString("en-US", { month: "long", day: "numeric" })}. Its questions don’t count as yours, and your taps still save.</p>{S.meta.canPark && <Button size="sm" variant="secondary" onClick={() => standPicks("back")} data-unpark-banner>Put it back</Button>}</div>}
    <div className="cols">
      <nav className="rail" id="rail" data-open={listOpen ? 1 : 0} aria-label="Questions">
        {!!Q.heard?.length && <button type="button" className="rail-i quiet" onClick={() => jump("_heard")} data-rail="heard"><span className="rail-g"><MessageSquare {...I} /></span><span className="rail-t">What I heard</span><span className="rail-n">{Q.heard.length}</span></button>}
        <Rail v={v} open={open} active={active} jump={jump} />
        <div className="rail-h rail-s">Settled</div>
        <button type="button" className="rail-i quiet" onClick={toSettled}><span className="rail-g">{!!settledCount && <Check {...I} />}</span><span className="rail-t">{settled.some(q => canceledAt(v.A, q.id)) ? "Settled or removed" : settledCount ? "See what’s settled" : "Nothing settled yet"}</span>{!!settledCount && <span className="rail-n">{settledCount}</span>}</button>
      </nav>
      {listOpen && <button type="button" className="rail-scrim" aria-label="Close the list" onClick={() => setListOpen(false)} />}
      <main className="main">
        <header className="top">
          <p className="yours" data-yours>
            {n > 0 && !S.meta?.parked ? <span className="to-pick">{n} to pick</span> : <span className="pill">{S.recipient && !S.recipient.delivery && hasFeedback() ? "Ready to send" : v.toLook().length && !S.meta?.parked ? v.toLook().length + " to look at" : "Nothing to pick"}</span>}
            {S.recipient ? <span role="status">{S.recipient.name}</span>
              : <span>{yoursRest(yours(Q, open, v.cur), n, waiting)}</span>}
          </p>
          {S.recipient && hasFeedback() && <FeedbackReceipt />}
          {/* A finished or parked topic sends nothing any more, and what was said still counts. */}
          {!S.recipient && (S.received?.reply || S.received?.did) && <div className="feedback-receipt"><Said /></div>}
          <h1 dangerouslySetInnerHTML={{ __html: fmt(Q.heading || Q.title) }} />
          {S.recipient && (Q.lede || Q.meanwhile) && <details className="progress-info">
            <summary>About this round</summary>
            {Q.lede && <Html as="p" text={Q.lede} />}
            {waiting > 0 && <p>{S.recipient.name} needs {waiting === 1 ? "one answer" : waiting + " answers"} to continue.</p>}
            {Q.meanwhile && <p>{meanwhile(Q)}</p>}
          </details>}
          {!S.recipient && Q.lede && <Html as="p" className="lede" text={Q.lede} />}
          <SourceLine source={Q.source} />
          <DesignLine design={Q.design} />
          {S.copyText && <textarea className="copybox" readOnly value={S.copyText} aria-label="Your picks, to copy" ref={el => { el?.focus(); el?.select(); }} />}
        </header>
        {!!Q.blocks?.length && <section className="blocks-s">
          {Q.blocksTitle && <Html as="h2" text={Q.blocksTitle} />}
          <div className="blocks">{Q.blocks.map((b, i) => <div className="block" key={i}>
            {b.tag && <BlockTag tone={b.tone}>{b.tag}</BlockTag>}
            {b.title && <Html as="h3" text={b.title} />}
            {b.items && <ul className="plain small">{b.items.map((t, j) => <Html as="li" key={j} text={t} />)}</ul>}
            {b.quotes?.map((x, j) => <blockquote key={j}><Html as="span" text={x.text} />{x.who && <Html as="small" text={x.who} />}</blockquote>)}
          </div>)}</div>
        </section>}
        {!!Q.heard?.length && <HeardBlock items={Q.heard} onOpen={setGallery} />}
        <div className="qs">
          {open.length ? open.map((q, i) => <QuestionCard key={q.id} q={q} n={i + 1} band={v.band(q)} v={v} onOpen={setGallery} />)
            : <p className="muted">Nothing is open on this page.</p>}
        </div>
        {(Q.noteFields || []).map(f => <section key={f.id} className="q q-field"><NoteBox id={f.id} label={f.label} /></section>)}
        {!!Q.after?.length && <section className="after"><h2>After you pick</h2><ol className="plain small">{Q.after.map((t, i) => <Html as="li" key={i} text={t} />)}</ol></section>}
        <details className="settled" ref={settledRef} id="settled" onToggle={e => { if (e.currentTarget.open) void loadHistory(); }}>
          <summary><span>{settled.some(q => canceledAt(v.A, q.id)) ? "Settled or removed" : settledCount ? "Settled" : "Nothing settled yet"}</span>{!!settledCount && <span className="rail-n">{settledCount}</span>}</summary>
          {S.history === "error" ? <p role="alert">Couldn’t load earlier rounds. <button type="button" className="linkish" onClick={() => loadHistory()}>Try again</button></p>
            : S.hiddenSettled ? <p className="muted small" role="status">Loading earlier rounds…</p>
            : settled.length ? <SettledList settled={settled} v={v} onOpen={setGallery} />
            : <p className="muted small">What you pick here moves into this fold in the next round, with what you chose.</p>}
        </details>
      </main>
    </div>
    {gallery && <Viewer gallery={gallery} onClose={() => setGallery(null)} />}
  </div>;
}

/** The top line without its count, which now sits in its own pill in front of it. */
function yoursRest(line: string, n: number, w: number) {
  if (!n) return line.replace(/^Nothing to pick\.\s*/, "") || "The next round will use this link.";
  const rest = line.replace(/^\d+ to pick[.,]\s*/, "");
  return rest ? rest[0].toUpperCase() + rest.slice(1) : (w ? "Waiting for your picks." : "");
}

/** Each prior mark, its words, what changed and a way to flag a misunderstanding. */
function HeardBlock({ items, onOpen }: { items: Heard[]; onOpen: (g: Gallery) => void }) {
  return <section className="heard" id="heard" aria-labelledby="heard-h" data-heard>
    <div className="sec-h"><h2 id="heard-h">What I heard</h2><span className="rail-n">{items.length}</span></div>
    <div className="heard-l">{items.map(h => {
      const off = S.cur.notWhatIMeant.includes(h.id);
      return <div className="heard-i" key={h.id} data-heard-item={h.id} data-off={off ? 1 : 0}>
        {h.cut ? <button type="button" className="heard-cut" aria-label="Open the spot full size" onClick={e => onOpen({ trigger: e.currentTarget, shots: [{ key: "cut", src: fileSrc(h.cut!), short: "1", title: "Where you pointed" }], start: 0, title: "Where you pointed" })}>
          <img src={fileSrc(h.cut)} alt="Where you pointed" loading="lazy" />
        </button> : <span />}
        <div className="heard-w">
          <Html as="p" className="heard-said" text={h.said} />
          <Html as="p" className="heard-did" text={h.did} />
        </div>
        <Checkbox label="Not what I meant" checked={off} onCheckedChange={v => setNotWhatIMeant(h.id, v === true)} data-nwim={h.id} />
      </div>;
    })}</div>
  </section>;
}

function BlockTag({ tone, children }: { tone?: string; children: string }) {
  return <span className={"pill" + (tone ? " t-" + tone : "")}>{children}</span>;
}

function Rail({ v, open, active, jump }: { v: SetView; open: Question[]; active: string | null; jump: (id: string) => void }) {
  return <>
    <div className="rail-h">To pick now</div>
    {open.map(q => {
      const g = q.kind !== "look" ? glance(q, v.cur) : answered(q, v.cur) ? { glyph: "note" as Glyph, label: "Note" } : v.looks[q.id]?.looked?.how === "good" ? { glyph: "picked" as Glyph, label: "Looks good" } : { glyph: "open" as Glyph, label: "" };
      return <button type="button" key={q.id} className={"rail-i" + (active === q.id ? " on" : "")} data-rail={q.id} data-state={g.glyph} data-look={q.kind === "look" ? 1 : 0} onClick={() => jump(q.id)}>
        <span className="rail-g">{glyphIcon(g.glyph)}</span>
        <span className="rail-t">{plain(q.title)}</span>
        <span className="rail-l">{g.label}</span>
      </button>;
    })}
    {!open.length && <p className="muted small rail-empty">Nothing open</p>}
  </>;
}

/** The settled questions, under a heading for the round each was answered in. */
function SettledList({ settled, v, onOpen }: { settled: Question[]; v: SetView; onOpen: (g: Gallery) => void }) {
  const rounds = new Map<number, Question[]>();
  settled.forEach(q => { const r = q.kind === "look" ? q.round || 1 : v.earlier(q)?.round ?? q.round ?? 1; rounds.set(r, [...(rounds.get(r) ?? []), q]); });
  return <div className="done">{[...rounds].sort((a, b) => b[0] - a[0]).map(([r, qs]) => <div className="done-g" key={r}>
    <div className="done-rh">Round {r}</div>
    {qs.map(q => <SettledRow key={q.id} q={q} v={v} onOpen={onOpen} />)}
  </div>)}</div>;
}

/** Comments on finished work that went out before the one that is there now. */
export function SaidBefore({ q, rd }: { q: Question; rd?: Round }) {
  return <>{saidBefore(q, rd).flatMap(s => [...Object.values(s.notes), ...s.marks.map(m => `On ${whereOf(q, m)}: ${m.text}`)]).map((text, i) => <span className="done-n" key={i} data-said-before>{text} · Sent before</span>)}</>;
}
function SettledRow({ q, v, onOpen }: { q: Question; v: SetView; onOpen: (g: Gallery) => void }) {
  const answer = v.earlier(q)?.rd, gone = canceledAt(v.A, q.id), now = q.kind === "look" && v.looks[q.id];
  const note = answer?.notes?.[q.id];
  const marks = marksOf(answer, q.id);
  return <div className="done-r">
    <Html as="span" className="done-q" text={q.title} />
    {gone ? <span className="done-a">Removed {new Date(gone).toLocaleDateString("en-US", { month: "long", day: "numeric" })}</span> : q.kind === "look" ? <span className={"done-a" + (now ? "" : " quiet")}>{lookWord(q, v.A)}{now && now.looked?.how === "cleared" ? " " + new Date(now.looked.at).toLocaleDateString("en-US", { month: "long", day: "numeric" }) : ""}</span>
      : answer && <span className="done-a">{describeShort(q, answer)}</span>}
    {answer && optionNotes(q, answer).map(n => <span className="done-n" key={n.v}>{letter(q, n.v)}: {n.text}</span>)}
    {now && !gone && <Telling id={q.id} />}
    {now && S.lookError?.id === q.id && <span className="looked-bad" role="alert">{S.lookError.text}</span>}
    {q.kind === "look" && <SaidBefore q={q} rd={answer} />}
    {note && <span className="done-n">{note}</span>}
    {!!marks.length && <div className="marknotes" aria-label="Earlier picture comments">{marks.map((m, i) => {
      const stamp = S.PICS[m.picture];
      const unavailable = m.stale ? "Picture changed" : !stamp ? "Picture unavailable" : m.stamp && stamp !== m.stamp ? "Picture changed" : "";
      if (unavailable) return <span key={i} className="done-n">On {whereOf(q, m)}: {m.text} · {unavailable}</span>;
      return <button type="button" className="marknote" key={i} onClick={e => onOpen({
        trigger: e.currentTarget, title: q.title, start: 0, savedMarks: marks.filter(mark => mark.picture === m.picture && !mark.stale && (!mark.stamp || mark.stamp === stamp)),
        shots: [{ key: m.picture, src: fileSrc(m.picture), img: m.picture, title: plain(q.title), short: whereOf(q, m) }],
      })}>
        <span className="pin st sm">{m.n}</span><span className="marknote-w">on {whereOf(q, m)}</span>
        <span className="marknote-t">{m.text}</span>
      </button>;
    })}</div>}
    {gone ? <Button size="sm" variant="secondary" className="done-b" onClick={() => void bringBack({ questions: [q.id] })} data-put-back={q.id}>Put back</Button>
      : now ? !S.meta?.parked && !v.Q.done && <Button size="sm" variant="secondary" className="done-b" disabled={!!S.looking} onClick={() => void tapLook(q.id, "back")} data-look-undo>{now.looked?.how === "good" ? "Undo" : "Put back"}</Button>
      : q.kind !== "look" && <Button size="sm" variant="secondary" className="done-b" onClick={() => change(q.id)} data-change={q.id}>Change</Button>}
  </div>;
}
const describeShort = (q: Question, rd: Round) => { const d = describe(q, rd); return d ? d[0].toUpperCase() + d.slice(1) : ""; };
