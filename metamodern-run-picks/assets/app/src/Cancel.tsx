import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { MoreHorizontal, X } from "lucide-react";
import { Button } from "@/components/arc/button/button";

const I = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
/** What someone is about to let go of. Without questions, it is everything open in the topic and anything not sent. */
export type Canceling = { id: string; round: number; title: string; questions?: string[]; count: number; unsent?: boolean; who?: string | null; waiting?: boolean };

const post = async (id: string, body: unknown) => {
  const r = await fetch("/picks/" + encodeURIComponent(id) + "/cancel", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw Error(String(r.status));
  return r.json() as Promise<{ at: string; stands?: string }>;
};
export const cancelIt = ({ id, round, questions }: Canceling) => post(id, { to: "canceled", round, questions });
export const putBack = (id: string, what: { at: string } | { questions: string[] }) => post(id, { to: "back", ...what });

/** Three dots at the end of something, or a right-click on it. */
export function RowMenu({ label, children, items }: { label: string; children?: ReactNode; items: { name: string; hint?: string; icon?: ReactNode; href?: string; run?: () => void }[] }) {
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
      : <button type="button" role="menuitem" className="menu-i" key={i.name} onClick={() => { setAt(null); i.run?.(); }}><span>{i.name}</span>{i.hint && <span className="menu-h">{i.hint}</span>}</button>)}</div>}</span>;
  return <div className={children ? "h-rw" : "dots-w"} ref={ref} onContextMenu={children ? e => {
    if ((e.target as Element).closest(".menu, input, textarea")) return;
    e.preventDefault(); setAt({ left: Math.max(8, Math.min(e.clientX, innerWidth - 250)), top: Math.max(8, Math.min(e.clientY, innerHeight - 110)) });
  } : undefined}>{children}{menu}</div>;
}

/** Asks first. The safe answer has the focus, and nothing is lost either way. */
export function ConfirmCancel({ what, send = cancelIt, onClose, onDone }: { what: Canceling; send?: typeof cancelIt; onClose: () => void; onDone: (at: string) => void }) {
  const box = useRef<HTMLDialogElement>(null), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  useEffect(() => { box.current?.showModal(); }, []);
  const many = what.unsent || what.count > 1, it = many ? "them" : "it", who = what.who || "";
  const go = async () => {
    setBusy(true); setFailed(false);
    try { const { at } = await send(what); onDone(at); } catch { setBusy(false); setFailed(true); }
  };
  return <dialog ref={box} className="explore-dialog confirm" data-confirm aria-labelledby="confirm-t" onClose={onClose} onKeyDown={e => e.stopPropagation()} onClick={e => { if (e.target === box.current) box.current?.close(); }}>
    <h3 id="confirm-t">{what.unsent ? "Cancel these answers?" : what.count > 1 ? `Cancel these ${what.count} questions?` : "Cancel this question?"}</h3>
    <p className="confirm-n">{what.title}</p>
    <p className="muted">{what.unsent ? `They won’t be sent${who ? ` to ${who}` : ""}, and anything still open there goes away too. Your answers are kept.`
      : what.waiting && who ? `${who} is waiting for this and won’t be told. To tell them no, answer it.` : `${many ? "They go" : "It goes"} away without an answer.`} You can put {it} back from Decisions.</p>
    {failed && <p className="h-bad" role="alert">That didn’t work. It may have changed, so close this and look again.</p>}
    <div className="explore-actions"><Button type="button" size="sm" variant="secondary" autoFocus onClick={() => box.current?.close()}>Keep {it}</Button>
      <Button type="button" size="sm" className="accentBtn" disabled={busy} data-confirm-yes onClick={() => void go()}><X {...I} />Cancel {it}</Button></div>
  </dialog>;
}
