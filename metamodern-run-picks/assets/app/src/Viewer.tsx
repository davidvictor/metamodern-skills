/* A picture full size: zoom, switch between the question's pictures (A, B, C), Escape to close, and point at it.
   Mouse and pencil drag to mark an area. Fingers hold first so scrolling never draws. Each mark
   gets its words in a box beside it. Places are kept as a share of the picture (0 to 1), so they hold at any zoom. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as RPointerEvent } from "react";
import { ChevronLeft, ChevronRight, Minus, MousePointer2, Pencil, Plus, Square, Trash2, X } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { Textarea } from "@/components/arc/textarea/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/arc/toggle-group/toggle-group";
import { S, marksSent, setMarks, useStore } from "./store";
import { nextNumber } from "../../../scripts/lib/rules.mjs";
import { marksOf } from "./logic";
import type { Mark, Question } from "./logic";

export type Shot = { key: string; src: string; short: string; title: string; img?: string; option?: string | null };
export type Gallery = { trigger: HTMLButtonElement; shots: Shot[]; start: number; title: string; q?: Question; savedMarks?: Mark[]; focus?: { picture: string; n: number } };

const I = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3];
const MAX = 3;
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));
type Box = { x: number; y: number; w?: number; h?: number; kind: "point" | "area" };
type Draft = Box & { idx: number | null; text: string };
type Drag = { pointer: number; touch: boolean; armed: boolean; swipe: boolean; mode: "new" | "move"; x0: number; y0: number; px: number; py: number; idx?: number; ox?: number; oy?: number; moved: boolean };

/** A mark's place in the picture's own pixels. */
export const pxOf = (m: Box, of: [number, number]) => m.kind === "area"
  ? [Math.round(m.x * of[0]), Math.round(m.y * of[1]), Math.round((m.x + (m.w ?? 0)) * of[0]), Math.round((m.y + (m.h ?? 0)) * of[1])]
  : [Math.round(m.x * of[0]), Math.round(m.y * of[1])];

/** The numbered marks over a picture, on the page (small) or in the full-size view. */
export function MarkLayer({ marks, active, small, over }: { marks: (Box & { n: number })[]; active?: number | null; small?: boolean; over?: Record<number, Box> }) {
  return <>{marks.map((m0, i) => {
    const m = over?.[i] ? { ...m0, ...over[i] } : m0;
    return m.kind === "area"
      ? <div key={i} data-mi={i} className={"mk-area" + (active === i ? " act" : "") + (small ? " sm" : "")} style={{ left: m.x * 100 + "%", top: m.y * 100 + "%", width: (m.w ?? 0) * 100 + "%", height: (m.h ?? 0) * 100 + "%" }}><span className={"pin tag" + (small ? " sm" : "")}>{m.n}</span></div>
      : <span key={i} data-mi={i} className={"pin" + (active === i ? " act" : "") + (small ? " sm" : "")} style={{ left: m.x * 100 + "%", top: m.y * 100 + "%" }}>{m.n}</span>;
  })}</>;
}

export function Viewer({ gallery, onClose }: { gallery: Gallery; onClose: () => void }) {
  useStore();
  const { shots, q } = gallery;
  const [at, setAt] = useState(gallery.start);
  const [zoom, setZoom] = useState<number | null>(null); // null: fit the window
  const [fit, setFit] = useState(1);
  const [nat, setNat] = useState<[number, number] | null>(null);
  const [room, setRoom] = useState<[number, number]>([800, 600]);
  const [draft, setDraftState] = useState<Draft | null>(null);
  const [rubber, setRubber] = useState<Box | null>(null);
  const [moving, setMoving] = useState<{ idx: number; x: number; y: number } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const draftRef = useRef<Draft | null>(null);
  const drag = useRef<Drag | null>(null);
  const hold = useRef<number | undefined>(undefined);
  const [armed, setArmed] = useState(false);
  const pinch = useRef<{ distance: number; start: number; x: number; y: number } | null>(null);
  const anchor = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const shot = shots[at];
  const canMark = !!q && !!shot.img && !gallery.savedMarks;
  const showNotes = canMark || !!gallery.savedMarks;
  const setDraft = (d: Draft | null) => { draftRef.current = d; setDraftState(d); };

  // Every mark on the question, and which of them sit on this picture (with their place in the whole list).
  const all = gallery.savedMarks ?? (q ? marksOf(S.cur, q.id) : []);
  const here = all.map((m, idx) => ({ m, idx })).filter(e => e.m.picture === shot.img);
  const localOf = (idx: number | null | undefined) => (idx == null ? -1 : here.findIndex(e => e.idx === idx));

  const measure = () => {
    const el = stage.current;
    if (!el) return;
    setRoom([el.clientWidth, el.clientHeight]);
    if (!nat) return;
    const css = getComputedStyle(el);
    const w = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    const h = el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom);
    setFit(Math.max(0.01, Math.min(1, w / nat[0], h / nat[1])));
  };
  useLayoutEffect(measure, [nat]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    if (stage.current) observer.observe(stage.current);
    return () => observer.disconnect();
  }, [nat]);
  useEffect(() => {
    // iOS doesn't necessarily focus a tapped button. Keep the actual opener
    // so a fold or keyboard resize can't strand the reader at an old offset.
    const back = gallery.trigger;
    const question = back.closest<HTMLElement>("[data-q]");
    const width = innerWidth;
    // Opened from a listed note: open that note. Otherwise the close button takes focus.
    const f = gallery.focus;
    const i = f ? marksOf(S.cur, q?.id ?? "").findIndex(m => m.picture === f.picture && m.n === f.n) : -1;
    if (i > -1) { const m = marksOf(S.cur, q!.id)[i]; setDraft({ idx: i, kind: m.kind, x: m.x, y: m.y, w: m.w, h: m.h, text: m.text }); }
    else closeBtn.current?.focus();
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      window.clearTimeout(hold.current);
      root.style.overflow = prev;
      const target = back.isConnected ? back : question;
      if (!target) return;
      target.focus({ preventScroll: true });
      const bounds = target.getBoundingClientRect();
      const toolbar = document.querySelector(".bar")?.getBoundingClientRect().bottom ?? 0;
      if (width !== innerWidth || bounds.bottom <= toolbar || bounds.top >= innerHeight) {
        target.scrollIntoView({ block: "center", behavior: "instant" });
      }
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Marks ----------
  const commit = (list: Mark[]) => q && setMarks(q.id, list);
  /** Closes the note box: words are kept, an empty box is dropped. */
  const finish = () => {
    const d = draftRef.current;
    if (!d) return;
    setDraft(null);
    const text = d.text.trim();
    if (!text || !q || !nat || !shot.img) return;
    const list = marksOf(S.cur, q.id).slice();
    if (d.idx == null) {
      const m: Mark = { n: 0, picture: shot.img, option: shot.option ?? null, kind: d.kind, x: d.x, y: d.y, px: [], of: nat, text, stamp: S.PICS[shot.img] ?? "" };
      if (d.kind === "area") { m.w = d.w; m.h = d.h; }
      m.px = pxOf(m, nat);
      list.push(m);
    } else if (list[d.idx]) list[d.idx] = { ...list[d.idx], text };
    commit(list);
  };
  const cancel = () => setDraft(null);
  const remove = (idx: number) => { setDraft(null); if (q) commit(marksOf(S.cur, q.id).filter((_, i) => i !== idx)); };
  const edit = (idx: number) => { finish(); const m = marksOf(S.cur, q!.id)[idx]; if (m) setDraft({ idx, kind: m.kind, x: m.x, y: m.y, w: m.w, h: m.h, text: m.text }); };

  // Clicking anywhere outside the note box closes it (words kept).
  useEffect(() => {
    if (!draft) return;
    const away = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest?.("[data-composer]") || t.closest?.("[data-layer]")) return; // the picture handles its own clicks
      finish();
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  });

  const scale = zoom ?? fit;
  const cancelGesture = () => {
    window.clearTimeout(hold.current);
    drag.current = null;
    setArmed(false); setRubber(null); setMoving(null);
  };
  const go = (i: number) => {
    const next = (i + shots.length) % shots.length;
    if (next === at) return;
    finish(); cancelGesture(); pinch.current = null; anchor.current = null;
    setAt(next); setNat(null); setZoom(null); setHover(null);
    stage.current?.scrollTo(0, 0);
  };
  const zoomAt = (value: number | null) => {
    const el = stage.current, pic = layer.current;
    if (!el || !pic || !nat) return;
    const r = pic.getBoundingClientRect(), s = el.getBoundingClientRect();
    const cx = s.left + s.width / 2, cy = s.top + s.height / 2;
    anchor.current = { x: (cx - r.left) / r.width, y: (cy - r.top) / r.height, cx, cy };
    setZoom(value);
  };
  useLayoutEffect(() => {
    const el = stage.current, pic = layer.current, a = anchor.current;
    if (!el || !pic || !a) return;
    const r = pic.getBoundingClientRect();
    el.scrollBy(r.left + r.width * a.x - a.cx, r.top + r.height * a.y - a.cy);
    anchor.current = null;
  }, [zoom, scale]);
  // Leave one-finger drags to native scrolling. Only a deliberate hold or
  // two-finger pinch takes over, and only inside the open picture viewer.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    function touch(e: TouchEvent) {
      if ((e.target as HTMLElement).closest("[data-composer]")) return;
      if (e.touches.length < 2) {
        if (pinch.current) { pinch.current = null; cancelGesture(); }
        if (e.type === "touchmove" && drag.current?.armed && e.cancelable) e.preventDefault();
        return;
      }
      if (e.cancelable) e.preventDefault();
      const pic = layer.current;
      if (!pic || !nat || e.touches.length !== 2 || draftRef.current) return;
      const [a, b] = [e.touches[0], e.touches[1]];
      const cx = (a.clientX + b.clientX) / 2, cy = (a.clientY + b.clientY) / 2;
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (!pinch.current) {
        cancelGesture();
        const r = pic.getBoundingClientRect();
        pinch.current = { distance: Math.max(1, distance), start: scale, x: clamp((cx - r.left) / r.width), y: clamp((cy - r.top) / r.height) };
      } else {
        const p = pinch.current;
        const next = clamp(p.start * distance / p.distance, fit, MAX);
        anchor.current = { x: p.x, y: p.y, cx, cy };
        setZoom(next <= fit + 0.002 ? null : next);
      }
    }
    el.addEventListener("touchstart", touch, { passive: false });
    el.addEventListener("touchmove", touch, { passive: false });
    el.addEventListener("touchend", touch);
    el.addEventListener("touchcancel", touch);
    return () => {
      el.removeEventListener("touchstart", touch); el.removeEventListener("touchmove", touch);
      el.removeEventListener("touchend", touch); el.removeEventListener("touchcancel", touch);
    };
  }, [nat, scale, fit]);
  const step = (dir: 1 | -1) => {
    const now = scale;
    const next = dir > 0 ? STEPS.find(s => s > now + 0.001) : [...STEPS].reverse().find(s => s < now - 0.001);
    if (next) zoomAt(next <= fit ? null : Math.min(MAX, next));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("textarea, input")) return;
      if (e.key === "Escape") { e.preventDefault(); if (draftRef.current) finish(); else onClose(); }
      else if (e.key === "ArrowRight") go(at + 1);
      else if (e.key === "ArrowLeft") go(at - 1);
      else if (e.key === "+" || e.key === "=") step(1);
      else if (e.key === "-") step(-1);
      else if (e.key === "0") zoomAt(null);
      else if (/^[a-z]$/i.test(e.key) && !e.metaKey && !e.ctrlKey) { const i = shots.findIndex(s => s.short.toLowerCase() === e.key.toLowerCase()); if (i > -1) go(i); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const atPoint = (e: RPointerEvent) => { const r = layer.current!.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)] as const; };
  const down = (e: RPointerEvent) => {
    if (!e.isPrimary || pinch.current) { cancelGesture(); return; }
    if (!nat || e.button !== 0 || (e.target as HTMLElement).closest("[data-composer]")) return;
    if (draftRef.current) { finish(); return; }
    const [x, y] = atPoint(e);
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-mi]");
    const hit = el ? here[Number(el.dataset.mi)] : undefined;
    const touch = e.pointerType === "touch";
    const d: Drag = {
      pointer: e.pointerId, touch, armed: !touch || !!(e.target as HTMLElement).closest(".pin"),
      swipe: false, mode: hit ? "move" : "new", x0: x, y0: y, px: e.clientX, py: e.clientY,
      idx: hit?.idx, ox: hit?.m.x, oy: hit?.m.y, moved: false,
    };
    drag.current = d;
    if (touch && canMark && !d.armed) {
      hold.current = window.setTimeout(() => {
        if (drag.current !== d || d.swipe) return;
        d.armed = true; setArmed(true);
      }, 340);
    }
    if (!touch) layer.current!.setPointerCapture(e.pointerId);
  };
  const geometry = (d: Drag, e: RPointerEvent): Box => {
    const [x, y] = atPoint(e);
    if (d.mode === "new") return { kind: "area", x: Math.min(x, d.x0), y: Math.min(y, d.y0), w: Math.abs(x - d.x0), h: Math.abs(y - d.y0) };
    const m = all[d.idx!];
    return { kind: m.kind, x: clamp(d.ox! + x - d.x0, 0, 1 - (m.w ?? 0)), y: clamp(d.oy! + y - d.y0, 0, 1 - (m.h ?? 0)) };
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointer || d.swipe) return;
    if (!d.moved && Math.hypot(e.clientX - d.px, e.clientY - d.py) < (d.touch ? 10 : 6)) return;
    if (!d.armed || !canMark) { window.clearTimeout(hold.current); d.swipe = true; return; }
    d.moved = true;
    const box = geometry(d, e);
    if (d.mode === "new") setRubber(box);
    else setMoving({ idx: d.idx!, x: box.x, y: box.y });
  };
  const up = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    cancelGesture();
    const dx = e.clientX - d.px, dy = e.clientY - d.py;
    if (d.swipe || (d.touch && !d.armed && Math.hypot(dx, dy) > 10)) {
      if (d.touch && shots.length > 1 && zoom == null && Math.abs(dx) > 54 && Math.abs(dx) > 1.6 * Math.abs(dy)) go(at + (dx < 0 ? 1 : -1));
      return;
    }
    if (!canMark || !q || !nat) return;
    if (!d.moved) {
      if (d.mode === "move") edit(d.idx!);
      else setDraft({ idx: null, kind: "point", x: d.x0, y: d.y0, text: "" });
      return;
    }
    // Calculate from the release event even when the last move hasn't painted.
    const box = geometry(d, e);
    if (d.mode === "move") {
      const list = marksOf(S.cur, q.id).slice();
      const m = { ...list[d.idx!], x: box.x, y: box.y };
      m.px = pxOf(m, m.of); list[d.idx!] = m; commit(list);
    } else if ((box.w ?? 0) > 0.01 && (box.h ?? 0) > 0.01) {
      setDraft({ ...box, idx: null, text: "" });
    }
  };

  // Keep the note and its Save button above the software keyboard. Safari
  // scrolls the visual viewport independently of the layout viewport.
  const [keyboardEdge, setKeyboardEdge] = useState<number | null>(null);
  const composing = !!draft;
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    if (!composing || !viewport) return;
    const update = () => setKeyboardEdge(innerWidth <= 760 && viewport.scale === 1 && innerHeight - viewport.height > 100
      ? Math.max(0, innerHeight - viewport.offsetTop - viewport.height) : null);
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => { viewport.removeEventListener("resize", update); viewport.removeEventListener("scroll", update); };
  }, [composing]);

  // ---------- Where the note box sits ----------
  const W = nat ? nat[0] * scale : 0, H = nat ? nat[1] * scale : 0;
  const CW = Math.min(320, room[0] - 32);
  const box = (): React.CSSProperties => {
    if (!draft) return {};
    if (keyboardEdge != null || window.innerWidth <= 760) return { position: "fixed", zIndex: 8, left: 10, right: 10,
      bottom: keyboardEdge == null ? "max(10px, env(safe-area-inset-bottom))" : keyboardEdge + 8,
      maxHeight: (window.visualViewport?.height ?? innerHeight) - 16, overflow: "auto" };
    const spareX = Math.max(0, (room[0] - W) / 2) - 12;
    const right = (draft.x + (draft.w ?? 0)) * W, left = draft.x * W;
    const gap = draft.kind === "point" ? 40 : 14;
    const top = draft.y * H, bottom = (draft.y + (draft.h ?? 0)) * H;
    const low = top > H - 210;
    const style: React.CSSProperties = { width: CW };
    if (right + gap + CW <= W + spareX) style.left = right + gap;
    else if (left - 14 - CW >= -spareX) style.left = left - 14 - CW;
    else {
      // No room at either side (a phone): under the mark, or over it when the mark is low.
      style.left = clamp(left - CW / 2, -spareX, W + spareX - CW);
      if (low) style.bottom = H - top + (draft.kind === "point" ? 36 : 10);
      else style.top = (draft.kind === "point" ? top : bottom) + 12;
      return style;
    }
    if (low) style.bottom = draft.kind === "point" ? H - top + 36 : H - bottom - 8;
    else style.top = Math.max(-12, top - 34);
    return style;
  };
  const n = draft ? (draft.idx == null ? (shot.img && nat ? nextNumber({ picture: shot.img, stamp: S.PICS[shot.img] ?? "", of: nat }, all, marksSent(q?.id ?? "")) : here.length + 1) : all[draft.idx]?.n ?? 0) : 0;
  const activeLocal = draft ? localOf(draft.idx) : hover != null ? localOf(hover) : null;
  const over = moving ? { [localOf(moving.idx)]: { kind: all[moving.idx].kind, x: moving.x, y: moving.y, w: all[moving.idx].w, h: all[moving.idx].h } } : undefined;

  return <div className="viewer" role="dialog" aria-modal="true" aria-label={shot.title} data-viewer>
    <div className="viewer-bar">
      <div className="viewer-l"><span className="viewer-t">{shot.title}</span>{canMark && <span className="muted small viewer-c" data-mark-count={here.length}>{here.length === 1 ? "1 note" : here.length + " notes"}</span>}</div>
      <div className="viewer-r" data-many={shots.length > 4 || shots.some(s => s.short.length > 3) ? 1 : 0}>
        {shots.length > 1 && <>
          <Button size="sm" variant="ghost" aria-label="The picture before" onClick={() => go(at - 1)}><ChevronLeft {...I} /></Button>
          {shots.length <= 8 && <ToggleGroup size="sm" label="Pictures" value={shot.key} onValueChange={k => go(shots.findIndex(s => s.key === k))}>
            {shots.map(s => <ToggleGroupItem key={s.key} value={s.key} label={s.title}>{s.short.length <= 3 ? s.short : s.short.slice(0, 14)}</ToggleGroupItem>)}
          </ToggleGroup>}
          <Button size="sm" variant="ghost" aria-label="The picture after" onClick={() => go(at + 1)}><ChevronRight {...I} /></Button>
        </>}
        <span className="zoom">
          <Button size="sm" variant="ghost" aria-label="Smaller" disabled={scale <= fit} onClick={() => step(-1)}><Minus {...I} /></Button>
          <button type="button" className="zoom-n" onClick={() => zoomAt(zoom === null ? (fit >= 1 ? 2 : 1) : null)} title={zoom === null ? (fit >= 1 ? "Zoom in" : "Show at full size") : "Fit the window"}>{zoom === null ? "Fit" : Math.round(scale * 100) + "%"}</button>
          <Button size="sm" variant="ghost" aria-label="Larger" disabled={scale >= MAX - 0.001} onClick={() => step(1)}><Plus {...I} /></Button>
        </span>
        <Button ref={closeBtn} size="sm" variant="secondary" onClick={() => { finish(); onClose(); }} aria-label="Close (Escape)"><X {...I} />Close</Button>
      </div>
    </div>
    <div className={"viewer-body" + (showNotes ? " marking" : "")}>
      <div className={"viewer-stage" + (zoom == null ? " fitted" : "")} ref={stage}>
        <div className={"mk" + (canMark && nat ? " live" : "") + (armed ? " armed" : "")} ref={layer} data-layer style={nat ? { width: W, height: H } : undefined}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancelGesture}
          onMouseDown={e => { if (!(e.target as HTMLElement).closest("[data-composer]")) e.preventDefault(); /* after a tap, this event would take focus out of the new comment */ }}>
          <img key={shot.src} src={shot.src} alt={shot.title} className="viewer-img" draggable={false}
            onLoad={e => setNat([e.currentTarget.naturalWidth, e.currentTarget.naturalHeight])}
            style={nat ? { width: W, height: H } : { maxWidth: "100%", maxHeight: "100%" }} />
          {nat && <MarkLayer marks={here.map(e => e.m)} active={activeLocal} over={over} />}
          {rubber && <div className="mk-area rubber" style={{ left: rubber.x * 100 + "%", top: rubber.y * 100 + "%", width: (rubber.w ?? 0) * 100 + "%", height: (rubber.h ?? 0) * 100 + "%" }} />}
          {nat && draft && draft.idx == null && (draft.kind === "area"
            ? <div className="mk-area act" style={{ left: draft.x * 100 + "%", top: draft.y * 100 + "%", width: (draft.w ?? 0) * 100 + "%", height: (draft.h ?? 0) * 100 + "%" }}><span className="pin tag">{n}</span></div>
            : <span className="pin act" style={{ left: draft.x * 100 + "%", top: draft.y * 100 + "%" }}>{n}</span>)}
          {nat && draft && <div className="composer" style={box()} data-composer onPointerDown={e => e.stopPropagation()}>
            <Textarea label={(draft.kind === "area" ? "Area " : "Point ") + n} rows={2} maxLength={4000} autoFocus value={draft.text} placeholder="What about this spot?"
              onChange={e => setDraft({ ...draft, text: e.target.value })}
              onKeyDown={e => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); finish(); }
                else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(); }
              }} />
            <div className="composer-f">
              {draft.idx != null ? <Button size="sm" variant="ghost" className="del" data-mark-delete onClick={() => remove(draft.idx!)}><Trash2 {...I} />Delete</Button>
                : <span className="muted small keys"><kbd>{/Mac|iP/.test(navigator.platform) ? "⌘" : "Ctrl"}</kbd><kbd>Return</kbd> saves</span>}
              <Button size="sm" variant="ghost" onClick={cancel}>Cancel</Button>
              <Button size="sm" variant="primary" className="accentBtn" disabled={!draft.text.trim()} onClick={finish} data-mark-save>Save</Button>
            </div>
          </div>}
        </div>
      </div>
      {showNotes && <aside className="viewer-side" aria-label="Notes on this picture">
        <div className="side-h">Notes on this picture</div>
        {!here.length && <p className="muted small side-empty"><span className="mouse-tip">Click a spot or drag across an area to leave a note.</span><span className="touch-tip">Tap to comment. Hold, then drag to mark an area. Pinch to zoom.</span></p>}
        {here.map(({ m, idx }) => (
          <div className={"wnote" + (activeLocal === localOf(idx) ? " act" : "")} key={idx} data-side-note={m.n} onMouseEnter={() => setHover(idx)} onMouseLeave={() => setHover(null)}>
            <span className="pin st">{m.n}</span>
            <div className="wnote-b">
              <div className="wnote-k muted small">{m.kind === "area" ? <><Square {...I} /> Area</> : <><MousePointer2 {...I} /> Point</>}</div>
              <p>{m.text}</p>
            </div>
            {canMark && <span className="wnote-a">
              <Button size="sm" variant="ghost" aria-label={"Change note " + m.n} onClick={() => edit(idx)}><Pencil {...I} /></Button>
              <Button size="sm" variant="ghost" aria-label={"Delete note " + m.n} onClick={() => remove(idx)}><Trash2 {...I} /></Button>
            </span>}
          </div>
        ))}
        {canMark && !!here.length && <p className="muted small touch-tip">Tap a pin to edit. Drag it to move the note.</p>}
        {canMark && !!here.length && <p className="muted small side-hint">Drag a mark to move it, or click it to change its words.</p>}
      </aside>}
    </div>
  </div>;
}
