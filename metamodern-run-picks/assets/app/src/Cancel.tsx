import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/arc/button/button";

const I = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
/** What someone is about to take off the list. Without questions, it is everything open in the topic and anything not sent. `look` is finished work instead. */
export type Canceling = { id: string; round: number; title: string; questions?: string[]; count: number; unsent?: boolean; who?: string | null; waiting?: boolean; look?: boolean };

const post = async (id: string, body: unknown) => {
  const r = await fetch("/picks/" + encodeURIComponent(id) + "/cancel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw Error(String(r.status));
  return r.json() as Promise<{ at: string; stands?: string }>;
};
export const cancelIt = ({ id, round, questions }: Canceling) => post(id, { to: "canceled", round, questions });
export const putBack = (id: string, what: { at: string } | { questions: string[] }) => post(id, { to: "back", ...what });

const looked = async (id: string, body: unknown) => {
  const r = await fetch("/picks/" + encodeURIComponent(id) + "/looked", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw Error(String(r.status));
};
/** Takes the finished work off that still waits for a look, as it is now. Gives back how to undo exactly that. */
export async function removeLooks(id: string) {
  const d = await (await fetch("/picks/" + encodeURIComponent(id) + "/data", { cache: "no-store" })).json() as { stamp: string; questions: { round?: number }; looks: Record<string, { print: string; looked: unknown }> };
  const round = d.questions.round ?? 1, prints = Object.fromEntries(Object.entries(d.looks).filter(([, l]) => !l.looked).map(([q, l]) => [q, l.print]));
  await looked(id, { to: "removed", round, stamp: d.stamp, prints });
  return () => looked(id, { to: "back", round, prints });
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
    {failed && <p className="h-bad" role="alert">That didn’t work. It may have changed, so close this and look again.</p>}
    <div className="explore-actions"><Button type="button" size="sm" variant="secondary" autoFocus onClick={() => box.current?.close()}>Keep it</Button>
      <Button type="button" size="sm" className="dangerBtn" disabled={busy} data-confirm-yes onClick={() => void go()}>Remove</Button></div>
  </dialog>;
}
