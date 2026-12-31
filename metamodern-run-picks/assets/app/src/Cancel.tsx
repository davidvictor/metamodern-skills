import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { canceledAt, canceledStamp, hasFeedback, openQuestions, plain, roundKey } from "./logic";
import type { Answers, Looks, QuestionSet } from "./logic";

const I = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
/** What the page showed when the box opened. Only that is removed: whatever was asked, answered or finished meanwhile makes it a no. */
type Shown = { stamp: string; expectedSeq?: number; expectedCanceled?: string; prints?: Record<string, string> };
/** What someone is about to take off the list. Without questions, it is everything open in the topic and anything not sent. `look` is finished work instead. */
export type Canceling = { id: string; round: number; title: string; questions?: string[]; count: number; unsent?: boolean; who?: string | null; waiting?: boolean; look?: boolean; shown?: Shown };

const post = async (id: string, route: "cancel" | "looked", body: unknown) => {
  const r = await fetch("/picks/" + encodeURIComponent(id) + "/" + route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw Error(String(r.status));
  return r.json();
};
export const cancelIt = ({ id, round, questions, shown }: Canceling): Promise<{ at: string; stands?: string }> => post(id, "cancel", { to: "canceled", round, questions, stamp: shown?.stamp, expectedSeq: shown?.expectedSeq, expectedCanceled: shown?.expectedCanceled });
export const putBack = (id: string, what: { at: string } | { questions: string[] }): Promise<{ at?: string; stands?: string }> => post(id, "cancel", { to: "back", ...what });
/** Reads a topic at the moment someone wants to remove it, so the box asks about exactly what goes. Null when nothing is left to remove. */
export async function toRemove(id: string, look: boolean): Promise<Canceling | null> {
  const r = await fetch("/picks/" + encodeURIComponent(id) + "/data", { cache: "no-store" });
  if (!r.ok) throw Error(String(r.status));
  const d = await r.json() as { stamp: string; questions: QuestionSet & { ask?: unknown }; answers: Answers; looks: Looks; recipient?: { name: string; delivery?: string | null } | null };
  const round = d.questions.round ?? 1, saved = d.answers.rounds?.[round], name = plain(d.questions.title || id), titles = new Map(d.questions.questions.map(q => [q.id, plain(q.title)]));
  if (look) {
    const prints = Object.fromEntries(Object.entries(d.looks).filter(([, l]) => !l.looked && !l.missing).map(([q, l]) => [q, l.print])), ids = Object.keys(prints);
    return ids.length ? { id, round, look, count: ids.length, title: ids.length === 1 ? titles.get(ids[0]) ?? name : name, shown: { stamp: d.stamp, prints } } : null;
  }
  const open = openQuestions(d.questions, d.answers), unsent = !!d.recipient && !d.recipient.delivery && hasFeedback(saved) && !canceledAt(d.answers, roundKey(round));
  if (!open.length && !unsent) return null;
  return { id, round, count: open.length, unsent, title: open.length === 1 && !unsent && !d.questions.ask ? plain(open[0].title) : name, shown: { stamp: d.stamp, expectedSeq: saved?.seq ?? 0, expectedCanceled: canceledStamp(d.answers) } };
}
/** Takes exactly those finished things off. Gives back how to undo it, and how many stayed because they changed or can't be opened. */
export async function removeLooks({ id, round, shown }: Canceling) {
  const { done, changed } = await post(id, "looked", { to: "removed", round, stamp: shown!.stamp, prints: shown!.prints }) as { done: string[]; changed: string[] };
  const prints = Object.fromEntries(done.map(q => [q, shown!.prints![q]]));
  return { went: done.length, stayed: changed.length, undo: () => post(id, "looked", { to: "back", round, prints }) as Promise<unknown> };
}
/** The last thing in a menu, apart from the rest. */
export const remove = (run: () => void, name = "Remove…") => ({ name, run, danger: true });

/** Three dots at the end of something, or a right-click on it. */
export function RowMenu({ label, children, items }: { label: string; children?: ReactNode; items: { name: string; hint?: string; icon?: ReactNode; href?: string; run?: () => void; danger?: boolean }[] }) {
  const [at, setAt] = useState<null | "button" | { left: number; top: number }>(null), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    const off = (e: Event) => { if (!ref.current?.querySelector(".menu")?.contains(e.target as Node) && !(e.target as Element).closest?.("[data-dots]")) setAt(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setAt(null); ref.current?.querySelector<HTMLElement>("[data-dots]")?.focus(); } }, from = scrollY;
    // From the dots, the menu moves with its row. One opened where someone right-clicked would be left behind.
    const moved = () => { if (at !== "button" && Math.abs(scrollY - from) > 8) setAt(null); };
    addEventListener("pointerdown", off); addEventListener("keydown", esc); addEventListener("scroll", moved, true);
    ref.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
    return () => { removeEventListener("pointerdown", off); removeEventListener("keydown", esc); removeEventListener("scroll", moved, true); };
  }, [at]);
  const menu = <span className="menu-w dots">
    <button type="button" className="icon-btn" data-dots aria-label={"More for " + label} aria-haspopup="menu" aria-expanded={!!at} onClick={() => setAt(at ? null : "button")}><MoreHorizontal {...I} /></button>
    {at && <div className="menu" role="menu" style={at === "button" ? undefined : { position: "fixed", right: "auto", ...at }}>{items.map(i => i.href ? <a role="menuitem" className="menu-i" key={i.name} href={i.href}>{i.name}</a>
      : <button type="button" role="menuitem" className={"menu-i" + (i.danger ? " danger" : "")} key={i.name} onClick={() => { setAt(null); i.run?.(); }}><span>{i.danger && <Trash2 {...I} />}{i.name}</span>{i.hint && <span className="menu-h">{i.hint}</span>}</button>)}</div>}</span>;
  return <div className={children ? "h-rw" : "dots-w"} ref={ref} onContextMenu={children ? e => {
    if ((e.target as Element).closest(".menu, input, textarea")) return;
    e.preventDefault(); setAt({ left: Math.max(8, Math.min(e.clientX, innerWidth - 250)), top: Math.max(8, Math.min(e.clientY, innerHeight - 110)) });
  } : undefined}>{children}{menu}</div>;
}

/** Asks first. The safe answer has the focus, and nothing is lost either way. */
export function ConfirmCancel({ what, send = cancelIt, onClose, onDone }: { what: Canceling; send?: typeof cancelIt; onClose: () => void; onDone: (at: string) => void }) {
  const box = useRef<HTMLDialogElement>(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => { box.current?.showModal(); }, []);
  const title = what.title.replace(/[“”]/g, "");
  const go = async () => {
    setBusy(true); setFailed(false);
    try { const { at } = await send(what); onDone(at); } catch { setBusy(false); setFailed(true); }
  };
  return <dialog ref={box} className="explore-dialog confirm" data-confirm aria-labelledby="confirm-t" onClose={onClose} onKeyDown={e => e.stopPropagation()} onClick={e => { if (e.target === box.current) box.current?.close(); }}>
    <h3 id="confirm-t">Remove “{title}”</h3>
    <p className="muted">{what.look ? `${what.count > 1 ? `These ${what.count} finished things won’t` : "It won’t"} count as “Looks good”, and no agent gets a message.`
      : `${what.unsent ? "The answer you started won’t be sent. " : what.count > 1 ? `All ${what.count} questions go. ` : ""}No agent gets a message, and it isn’t a yes or a no.`} You can still find {what.count > 1 ? "them" : "it"} under Decisions.</p>
    {failed && <p className="h-bad" role="alert">Nothing was removed. It changed since, or Picks can’t be reached. Close this to see it as it is now.</p>}
    <div className="explore-actions"><Button type="button" size="sm" variant="secondary" autoFocus onClick={() => box.current?.close()}>Keep it</Button>
      <Button type="button" size="sm" className="dangerBtn" disabled={busy} data-confirm-yes onClick={() => void go()}>Remove</Button></div>
  </dialog>;
}
