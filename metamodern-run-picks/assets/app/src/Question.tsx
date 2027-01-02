import { createElement, useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Check, Circle, CircleSlash, Columns2, MessageSquare, X } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { Checkbox } from "@/components/arc/checkbox/checkbox";
import { Textarea } from "@/components/arc/textarea/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/arc/toggle-group/toggle-group";
import { RowMenu, remove } from "./Cancel";
import { S, SET, askCancel, keep, setExplore, setGo, setKeepBoth, setNone, setNote, setStance, leaveTried, tapLook } from "./store";
import { answered, canExplore, canKeepBoth, comparison, describe, fmt, goesFurther, goWord, inLine, isLetter, keptBoth, letter, madeFrom, marksOf, noted, noteKey, opts, saidBefore, sourceLink, stanceOf, step, triedOn, whereOf } from "./logic";
import type { Band, Design, Mark, Opt, Pic, Question, Round, SetView, Source, Stance } from "./logic";
import { MarkLayer } from "./Viewer";
import type { Gallery, Shot } from "./Viewer";

const I = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
const KIND = { one: "Pick one", several: "Pick any", go: "Go, or not yet", look: "Nothing to pick" } as const;

/** Text with the page's two kinds of markup (bold and links), and nothing else. */
export function Html({ as, text, className }: { as: string; text: string; className?: string }) {
  return createElement(as, { className, dangerouslySetInnerHTML: { __html: fmt(text) } });
}
/** A picture's address carries its stamp, so one that was replaced is drawn again. What the page says it showed is then what the person saw. */
export const fileSrc = (img: string) => "/picks/" + encodeURIComponent(SET!) + "/files/" + img.split("/").map(encodeURIComponent).join("/") + (S.PICS[img] ? "?v=" + encodeURIComponent(S.PICS[img]) : "");

const APPS: [string, string][] = [["figma.com", "Figma"], ["kite.new", "Kite"], ["github.com", "GitHub"], ["framer.com", "Framer"]];
/** "Open in Figma" for an app the page knows, else "Open the source". */
export const openIn = (url: string) => {
  const host = new URL(url).hostname, app = APPS.find(([name]) => host === name || host.endsWith("." + name));
  return app ? "Open in " + app[1] : "Open the source";
};
/** Where the pictures came from: its label, and a link when there is one. */
export function SourceLine({ source }: { source?: Source }) {
  const from = sourceLink(source);
  if (!from) return null;
  return <p className="source-line">{typeof source === "object" && source.label && <span>{source.label}</span>}
    {from.url && <a className="linkish" href={from.url} target="_blank" rel="noreferrer">{openIn(from.url)}<ArrowUpRight {...I} size={14} /></a>}</p>;
}

/** The branch, commit and file the pictures were made from. */
export function DesignLine({ design }: { design?: Design }) {
  const line = madeFrom(design);
  return line ? <p className="source-line">{line}</p> : null;
}

const St = ({ icon, children, tone }: { icon: React.ReactNode; children: React.ReactNode; tone?: string }) => <span className={"st" + (tone ? " st-" + tone : "")}>{icon}{children}</span>;

/** Where a question stands, in words, at the right of its title. */
function State({ q }: { q: Question }) {
  const c = S.cur, id = q.id;
  const note = noted(q, c) || marksOf(c, id).length > 0;
  if (q.kind === "look") return S.looks[id]?.looked?.how === "good" ? <St tone="pick" icon={<Check {...I} />}>Looks good</St> : note ? <St icon={<MessageSquare {...I} />}>Answered with a note</St> : null;
  if (c.none.includes(id)) return <St icon={<CircleSlash {...I} />}>None of these</St>;
  const p = c.picks[id];
  if (q.kind === "go") {
    if (p === "go") return <St tone="pick" icon={<Check {...I} />}>{goWord(q, "go")}</St>;
    if (p === "notyet") return <St icon={<X {...I} />}>{goWord(q, "notyet")}</St>;
  }
  const L = (list: string[]) => list.map(x => letter(q, x)).join(", ");
  const picked = q.kind === "go" ? [] : ([] as string[]).concat((p as string | string[] | undefined) ?? []);
  const more = c.more[id] ?? [], no = c.no[id] ?? [];
  const out = [];
  if (picked.length) out.push(goesFurther(q, c) ? <St key="p" icon={<ArrowRight {...I} />}>Take further: {L(picked)}</St>
    : <St key="p" tone="pick" icon={<Check {...I} />}>Picked {L(picked)}{q.exploring && ", done exploring"}</St>);
  if (c.explore[id]?.length) out.push(<St key="e" icon={<Columns2 {...I} />}>Explore {comparison(q, c)}</St>);
  if (keptBoth(q, c)) out.push(<St key="m" tone="pick" icon={<Columns2 {...I} />}>Keep both, {more.map(x => letter(q, x)).join(" + ")}</St>);
  else if (more.length) out.push(<St key="m" icon={<ArrowRight {...I} />}>Keep going with {L(more)}</St>);
  if (no.length) out.push(<St key="n" icon={<X {...I} />}>No to {L(no)}</St>);
  if (out.length) return <>{out}</>;
  if (note) return <St icon={<MessageSquare {...I} />}>Answered with a note</St>;
  return <St tone="open" icon={<Circle {...I} />}>Open</St>;
}

/** Keep a partial selection inside the dialog, so it can never reach autosave or Send. */
function Explore({ q, list }: { q: Question; list: Opt[] }) {
  const c = S.cur, id = q.id;
  const paths = c.explore[id] ?? [], on = paths.length > 0;
  const rejected = c.no[id] ?? [];
  const both = list.length === 2;
  const dialog = useRef<HTMLDialogElement>(null);
  const [selection, select] = useState<string[]>([]);
  const blocked = c.none.includes(id) ? "Clear “None of these” to compare options."
    : list.filter(o => !rejected.includes(o.v)).length < 2 ? "Clear a No to compare at least two options." : "";
  const close = () => dialog.current?.close();
  const prompt = on ? "Remove a path from the comparison before saying No to it." : "You can compare with or without a favorite.";
  return <div className="explore">
    {both
      ? <Button type="button" size="sm" variant="secondary" data-explore-both="" aria-pressed={on}
          disabled={!!blocked && !on} aria-describedby={"explore-hint-" + id}
          onClick={() => setExplore(q, on ? [] : list.map(o => o.v))}>
          {on ? <Check {...I} /> : <Columns2 {...I} />}Explore both
        </Button>
      : <Button type="button" size="sm" variant="secondary" data-explore-options="" aria-haspopup="dialog"
          disabled={!!blocked && !on} aria-describedby={"explore-hint-" + id}
          onClick={() => { select(paths); dialog.current?.showModal(); }}>
          <Columns2 {...I} />{on ? "Edit comparison" : "Explore options"}
        </Button>}
    <span className="muted small" role="status" id={"explore-hint-" + id}>{blocked || prompt}</span>
    {!both && <dialog data-explore-dialog="" ref={dialog} className="explore-dialog" aria-labelledby={"explore-title-" + id}
      onKeyDown={e => e.stopPropagation()}>
      <h3 id={"explore-title-" + id}>Explore options</h3>
      <p className="small muted">Choose at least two to see side by side. Your pick stays the same.</p>
      <div className="explore-list">
        {list.map(o => <Checkbox key={o.v} data-explore-option={o.v} checked={selection.includes(o.v)}
          label={(isLetter(o.v) ? o.v.toUpperCase() + " · " : "") + o.name}
          disabled={rejected.includes(o.v)} description={rejected.includes(o.v) ? "Clear No to include this option." : undefined}
          onCheckedChange={value => select(value === true ? [...selection, o.v] : selection.filter(v => v !== o.v))} />)}
      </div>
      <div className="explore-actions">
        {on && <Button type="button" variant="ghost" size="sm" data-explore-clear=""
          onClick={() => { setExplore(q, []); close(); }}>Clear</Button>}
        <Button type="button" variant="secondary" size="sm" onClick={close}>Cancel</Button>
        <Button type="button" size="sm" className="accentBtn" data-explore-apply="" disabled={selection.length < 2}
          onClick={() => { setExplore(q, selection); close(); }}>Apply</Button>
      </div>
    </dialog>}
  </div>;
}

/** For two options that should both go on. It answers the question, and the next round shows both. */
function KeepBoth({ q }: { q: Question }) {
  const on = keptBoth(q, S.cur);
  return <div className="explore">
    <Button type="button" size="sm" variant="secondary" data-keep-both="" aria-pressed={on} aria-describedby={"keep-hint-" + q.id}
      onClick={() => setKeepBoth(q, !on)}>{on ? <Check {...I} /> : <Columns2 {...I} />}Keep both</Button>
    <span className="muted small" role="status" id={"keep-hint-" + q.id}>{on ? "Both go on. You won’t be asked to choose." : "Both go on, and you don’t have to choose."}</span>
  </div>;
}

function Figure({ pic, label, onOpen, wide, marks }: { pic: Pic; label: string; onOpen: (trigger: HTMLButtonElement) => void; wide?: boolean; marks?: Mark[] }) {
  const src = fileSrc(pic.img);
  const size = S.sizes[pic.img];
  const n = marks?.length ?? 0;
  return <figure className={"stage" + (wide ? " wide" : "")}>
    <button type="button" className="shot" style={size ? { width: `min(100%, ${Math.min(size[0], pic.maxWidth || size[0])}px, var(--shot-limit) * ${size[0] / size[1]})` } : undefined} onClick={e => onOpen(e.currentTarget)} aria-label={"Open " + (label || pic.caption || "the picture") + " full size, to point at it" + (n ? ", " + n + (n === 1 ? " note" : " notes") : "")} data-shot={pic.img}>
      <img src={src} width={size?.[0]} height={size?.[1]} draggable={false} alt={pic.alt || pic.caption || label || ""} loading="lazy" style={{ width: size ? "100%" : undefined, maxWidth: pic.maxWidth ? `min(100%, ${Number(pic.maxWidth)}px)` : undefined }} />
      {!!n && <span className="mk-mini" aria-hidden><MarkLayer marks={marks!} small /></span>}
    </button>
  </figure>;
}

/** Comments on finished work that went out before the one that is there now. */
export function SaidBefore({ q, rd }: { q: Question; rd?: Round }) {
  return <>{saidBefore(q, rd).flatMap(s => [...Object.values(s.notes), ...s.marks.map(m => `On ${whereOf(q, m)}: ${m.text}`)]).map((text, i) => <span className="done-n" key={i} data-said-before>{text} · Sent before</span>)}</>;
}
export function QuestionCard({ q, n, band, v, onOpen }: { q: Question; n: number; band: Band; v: SetView; onOpen: (g: Gallery) => void }) {
  const c = S.cur;
  const list = opts(q);
  const goPictures = q.kind === "go" && !!q.options;
  const showOptions = q.kind === "one" || q.kind === "several" || goPictures;
  // Every picture in the question, for the full-size view: the context pictures, then the options'.
  const shots: Shot[] = [
    ...(q.pictures ?? []).map((p, i) => ({ key: "p" + i, src: fileSrc(p.img), img: p.img, option: null, short: String(i + 1), title: p.caption || "Picture " + (i + 1) })),
    ...(showOptions ? list.filter(o => o.img).map(o => ({ key: "o" + o.v, src: fileSrc(o.img!), img: o.img, option: o.v, short: isLetter(o.v) && q.kind !== "go" ? o.v.toUpperCase() : o.name, title: (isLetter(o.v) && q.kind !== "go" ? o.v.toUpperCase() + " · " : "") + o.name + (o.caption ? " · " + o.caption : "") })) : []),
  ];
  const open = (trigger: HTMLButtonElement, key: string, focus?: Mark) => onOpen({ trigger, shots, start: Math.max(0, shots.findIndex(s => s.key === key)), title: q.title, q, focus });
  const marks = marksOf(c, q.id);
  const on = (img: string) => marks.filter(m => m.picture === img && !m.stale);
  const keyOf = (m: Mark) => { const s = shots.find(s => s.img === m.picture && (m.option == null ? s.option == null : s.option === m.option)) ?? shots.find(s => s.img === m.picture); return s?.key ?? ""; };
  const tag = band === "changing" ? "Changing" : (q.round || 1) === S.R ? "New" : "Still open";
  const e = band === "changing" ? v.earlier(q) : null;
  const tried = triedOn(q, c);
  const goV = typeof c.picks[q.id] === "string" ? (c.picks[q.id] as string) : undefined;
  const cols = Math.min(list.length, 3);

  return <section className="q" id={"q-" + q.id} data-q={q.id} data-kind={q.kind}>
    <header className="q-h">
      <div className="q-row">
        <span className="q-n">{n}</span>
        <Html as="h2" text={q.title} />
        <span className="q-state" data-state-for={q.id}><State q={q} /></span>
        {band === "open" && q.kind !== "look" && !answered(q, c) && !S.meta?.parked && <RowMenu label={q.title} items={[remove(() => askCancel({ id: SET!, round: S.R, title: q.title, questions: [q.id], count: 1, who: S.recipient?.name, waiting: !!v.Q.waiting?.includes(q.id) }))]} />}
        {q.kind === "look" && !!S.looks[q.id] && !S.looks[q.id].looked && !S.meta?.parked && !v.Q.done && <RowMenu label={q.title} items={[remove(() => askCancel({ id: SET!, round: S.R, title: q.title, questions: [q.id], count: 1, look: true }))]} />}
      </div>
      <p className="q-meta"><span>{q.exploring ? "Pick, or take further" : KIND[q.kind]}</span><span aria-hidden>·</span><span className={tag === "New" ? "new" : undefined}>{tag}</span></p>
      {q.kind === "look" && (S.looks[q.id]?.before || q.changed) && <p className="q-new" data-changed={q.id}>{S.looks[q.id]?.before && <b>New version</b>}{q.changed && <Html as="span" text={q.changed} />}</p>}
      {q.why && <Html as="p" className="q-why" text={q.why} />}
      <SourceLine source={q.source} />
      <DesignLine design={q.design} />
    </header>
    {q.items && <ul className="plain small">{q.items.map((t, i) => <Html as="li" key={i} text={t} />)}</ul>}
    {!!q.pictures?.length && <div className="context">{q.pictures.map((p, i) => <div className="ctx" key={i}>
      <Figure pic={p} label={p.caption || ""} wide marks={on(p.img)} onOpen={trigger => open(trigger, "p" + i)} />
      {p.caption && <Html as="p" className="cap" text={p.caption} />}
    </div>)}</div>}
    {showOptions && <div className={"opts" + (q.layout === "rows" ? " rows" : "")} style={{ "--cols": cols, "--cols2": Math.min(cols, 2) } as React.CSSProperties}>
      {list.map(o => <OptionCard key={o.v} q={q} o={o} marks={o.img ? marks.filter(m => m.option === o.v && !m.stale) : []} stance={q.kind === "go" ? (goV === o.v ? "pick" : undefined) : stanceOf(q, c, o.v)} dimAll={c.none.includes(q.id)} onOpen={trigger => open(trigger, "o" + o.v)} />)}
    </div>}
    {canExplore(v.Q, q) && <Explore q={q} list={list} />}
    {canKeepBoth(v.Q, q) && <KeepBoth q={q} />}
    {q.kind === "go" && step(q) && <p className="go-for" data-go-for={q.id}><b>{goWord(q, "go")}</b> means I will {step(q)}.</p>}
    {q.kind === "go" && <div className="ctl go">
      <ToggleGroup type="multiple" size="md" label="Your answer" value={goV ? [goV] : []} onValueChange={next => setGo(q, next.find(x => x !== goV) as "go" | "notyet" | undefined)}>
        <ToggleGroupItem value="go" className="pickItem" data-go="go"><Check {...I} />{goWord(q, "go")}</ToggleGroupItem>
        <ToggleGroupItem value="notyet" data-go="notyet"><X {...I} />{goWord(q, "notyet")}</ToggleGroupItem>
      </ToggleGroup>
    </div>}
    {q.kind === "look" && <SaidBefore q={q} rd={S.A?.rounds?.[S.R]} />}
    {!!marks.length && <div className="marknotes" aria-label="Your notes on the pictures">
      {marks.map((m, i) => m.stale ? <span key={i} className="done-n" data-stale>On {whereOf(q, m)}: {m.text} · Picture changed</span> : <button type="button" key={i} className="marknote" data-marknote={m.option ?? m.picture} data-n={m.n} onClick={e => open(e.currentTarget, keyOf(m), m)}>
        <span className="pin st sm">{m.n}</span>
        <span className="marknote-w">on {whereOf(q, m)}</span><span className="muted" aria-hidden>·</span>
        <span className="marknote-t">{m.text}</span>
      </button>)}
    </div>}
    {!!inLine(q.calls) && <p className="q-calls"><span className="calls-k">My calls, not yours:</span> <span dangerouslySetInnerHTML={{ __html: fmt(inLine(q.calls)) }} /></p>}
    {e && <p className="was small"><span className="muted">Picked in round {e.round}: {describe(q, e.rd) || "a note"}.</span> <button type="button" className="linkish" onClick={() => keep(q.id)} data-keep={q.id}>Keep it as it was</button></p>}
    {tried.length > 0 && <p className="was small" data-tried={q.id}><span className="muted">Goes with your answer{tried[0].earlier ? ", from an earlier version of the prototype" : ""}: {tried.map(t => letter(q, t.v) + " " + t.text).join("; ")}.</span> <button type="button" className="linkish" onClick={() => leaveTried(q)}>Leave it out</button></p>}
    <div className="answer">
      <NoteBox id={q.id} label={q.exploring ? "Add a note on all of them" : "Add a note"} side={(q.kind === "one" || q.kind === "several") && <div className="none">
        <ToggleGroup type="multiple" size="sm" label="None of these" value={c.none.includes(q.id) ? ["none"] : []} onValueChange={next => setNone(q, next.includes("none"))}>
          <ToggleGroupItem value="none" data-none={q.id} disabled={!!c.explore[q.id]?.length}
            title={c.explore[q.id]?.length ? "Clear the comparison first." : undefined}><CircleSlash {...I} />None of these</ToggleGroupItem>
        </ToggleGroup>
      </div>} />
      {q.kind === "look" && <LookAnswer q={q} />}
    </div>
  </section>;
}

/** One tap for finished work that is fine as it is. Words say more, so with a comment there is no tap to make, unless the comment was on an earlier version. */
function LookAnswer({ q }: { q: Question }) {
  const it = S.looks[q.id], good = it?.looked?.how === "good", sent = it?.looked?.how === "answered" ? "Sent with your answer" : it?.looked?.how === "removed" ? "Removed" : "";
  if (!it || S.meta?.parked || S.Q?.done || (!good && !sent && !it.before && answered(q, S.cur))) return null;
  const busy = !!S.looking, wrong = S.lookError?.id === q.id ? S.lookError.text : "";
  return <div className="looked" data-looked={q.id} data-how={it.looked?.how ?? ""}>
    {sent ? <><span className="looked-s">{sent}</span><Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void tapLook(q.id, "back")} data-look-undo>Put back</Button></>
      : good ? <><span className="looked-t"><Check {...I} />Looks good</span><Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => void tapLook(q.id, "back")} data-look-undo>Undo</Button></>
      : <Button type="button" size="md" variant="secondary" disabled={busy} onClick={() => void tapLook(q.id, "good")} data-look-good><Check {...I} />Looks good</Button>}
    <Telling id={q.id} />
    {wrong && <span className="looked-bad" role="alert">{wrong}</span>}
  </div>;
}
/** Where the message about a look is. */
export function Telling({ id }: { id: string }) {
  const it = S.looks[id], who = S.recipient?.name;
  if (!it?.telling || !who) return null;
  const good = it.looked?.how === "good";
  const text = { soon: good ? `${who} hears about it in a moment` : `${who} hears it’s open again in a moment`, sent: good ? `${who} knows` : `${who} knows it’s open again`, waiting: `Waiting for ${who}`, unconfirmed: `Couldn’t confirm that ${who} got it` }[it.telling];
  return <span className="looked-s" role="status">{text}{it.telling === "unconfirmed" && <Button type="button" size="sm" variant="ghost" disabled={!!S.looking} onClick={() => void tapLook(id, "again")} data-look-again>Check</Button>}</span>;
}

function OptionCard({ q, o, stance, dimAll, onOpen, marks }: { q: Question; o: Opt; stance: Stance | undefined; dimAll: boolean; onOpen: (trigger: HTMLButtonElement) => void; marks: Mark[] }) {
  const lettered = q.kind !== "go" && isLetter(o.v);
  const L = lettered ? o.v.toUpperCase() : "";
  const fig = o.img ? <Figure pic={{ img: o.img, caption: o.caption, alt: o.alt, maxWidth: o.maxWidth }} label={(L ? L + " · " : "") + o.name} marks={marks} onOpen={onOpen} />
    : o.mock ? <figure className="stage mockstage"><div className="mockhtml shot-mock" dangerouslySetInnerHTML={{ __html: o.mock }} /></figure> : null;
  const words = <>
    <div className="opt-n">{lettered && <span className="letter">{L}</span>}<span className="opt-name">{o.name}</span>{o.rec && <span className="rec">Recommended</span>}</div>
    {o.words && <Html as="p" className="opt-w" text={o.words} />}
    {o.caption && o.img && <Html as="p" className="opt-c" text={o.caption} />}
    <SourceLine source={o.source} />
    <DesignLine design={o.design} />
  </>;
  const ctl = q.kind === "go" ? null : <div className="ctl">
    <ToggleGroup type="multiple" size="sm" label={"Your answer on " + (L || o.name)} value={stance ? [stance] : []} onValueChange={next => setStance(q, o.v, next.find(x => x !== stance) as Stance | undefined)}>
      <ToggleGroupItem value="pick" className="pickItem" data-stance="pick"><Check {...I} />{L ? "Pick " + L : "Pick"}</ToggleGroupItem>
      {/* While exploring, Keep going would mean the same thing as Take further. */}
      {q.exploring ? <ToggleGroupItem value="further" data-stance="further"><ArrowRight {...I} />Take further</ToggleGroupItem>
        : <ToggleGroupItem value="more" data-stance="more"><ArrowRight {...I} />Keep going</ToggleGroupItem>}
      <ToggleGroupItem value="no" data-stance="no" disabled={S.cur.explore[q.id]?.includes(o.v)}
        title={S.cur.explore[q.id]?.includes(o.v) ? "Remove this option from the comparison first." : undefined}><X {...I} />No</ToggleGroupItem>
    </ToggleGroup>
  </div>;
  const dim = stance === "no" || dimAll;
  const comment = !!q.exploring && <div className="opt-note"><NoteBox id={noteKey(q, o.v)} label={"Your comment on " + (L || o.name)} placeholder="Add a comment" rows={1} /></div>;
  if (q.layout === "rows") return <div className="opt" data-opt={o.v} data-on={stance === "pick" ? 1 : 0} data-dim={dim ? 1 : 0}>
    <div className="opt-words">{words}{ctl}{comment}</div>{fig}
  </div>;
  return <div className="opt" data-opt={o.v} data-on={stance === "pick" ? 1 : 0} data-dim={dim ? 1 : 0}>{comment ? <><div className="opt-top">{fig}{words}</div>{ctl}{comment}</> : <>{fig}{words}{ctl}</>}</div>;
}

/** The message box: wraps, grows with what's in it, keeps line breaks, Return starts a new line, saves as you type. */
export function NoteBox({ id, label, side, rows = 2, placeholder = "What’s working, what isn’t, or what you’d rather see." }: { id: string; label: string; side?: React.ReactNode; rows?: number; placeholder?: string }) {
  const saved = S.cur.notes[id] || "";
  const [text, setText] = useState(saved);
  const ref = useRef<HTMLTextAreaElement>(null);
  // What the file says wins, except while the box is being typed in.
  useEffect(() => { if (document.activeElement !== ref.current && saved !== text.trim()) setText(saved); }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  // Browsers without field-sizing grow the box by hand.
  useEffect(() => {
    const el = ref.current;
    if (!el || CSS.supports("field-sizing", "content")) return;
    el.style.height = "auto"; el.style.height = el.scrollHeight + 2 + "px";
  }, [text]);
  return <div className={"note" + (side ? " has-side" : "")}>{side}<Textarea ref={ref} label={label.replace(/\*\*/g, "")} rows={rows} maxLength={4000} value={text} data-note={id}
    onChange={ev => { setText(ev.target.value); setNote(id, ev.target.value); }}
    placeholder={placeholder} /></div>;
}
