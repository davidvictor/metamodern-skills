// Goes in with a prototype when it's packed. It says when the prototype is touched, which still does what it does there. It passes a tap with two fingers on to the player, and keeps it from doing anything in the prototype.
(() => {
  let two = null, primary = null, quiet = 0
  const landed = new Map()
  const now = () => performance.now(), points = (l) => [...l].map((p) => [p.identifier, p.clientX, p.clientY])
  const stop = (e) => { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault() }
  const on = (types, f) => types.split(' ').forEach((t) => addEventListener(t, f, { capture: true, passive: false }))
  // A pinch here would zoom the page around the prototype too, because that page's own rule stops at the frame. Scrolling stays, and what drags keeps its stricter rule.
  document.head.append(Object.assign(document.createElement('style'), { textContent: 'html{touch-action:pan-x pan-y!important}' }))
  // Only Safari has these.
  on('gesturestart gesturechange', (e) => e.preventDefault())
  // Every finger counts: with one on the prototype and one beside it, this one may not be the first.
  on('pointerdown', (e) => { if (e.isTrusted) parent.postMessage({ type: 'touch' }, '*'); if (e.pointerType !== 'touch') return; if (e.isPrimary) { primary = e; return } stop(e) })
  on('pointermove pointerup', (e) => { if (two || (e.pointerType === 'touch' && !e.isPrimary)) stop(e) })
  on('click mousedown mouseup', (e) => { if (e.isTrusted && (two || now() < quiet)) stop(e) })
  on('touchstart', (e) => {
    // When each finger landed. Two can land in one moment, and then nothing comes for the first one alone.
    const down = new Set([...e.touches].map((p) => p.identifier)), fresh = new Set([...e.changedTouches].map((p) => p.identifier))
    for (const id of landed.keys()) if (!down.has(id)) landed.delete(id)
    for (const id of down) if (fresh.has(id) || !landed.has(id)) landed.set(id, now())
    if (e.touches.length === 1) { two = null; return }
    if (e.touches.length > 2) { if (two) two.off = true; return stop(e) }
    const first = Math.min(...landed.values())
    two = { at: first, from: new Map(points(e.touches).map(([id, x, y]) => [id, [x, y]])), off: two?.off || now() - first > 250 }
    // Whatever the first finger started ends here.
    primary?.target.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: primary.pointerId, pointerType: 'touch', isPrimary: true })); primary = null
    stop(e)
  })
  // By finger, not by place: when the first one lifts, the other takes its place in the list.
  on('touchmove', (e) => { if (!two) return; points(e.touches).forEach(([id, x, y]) => { const [a, b] = two.from.get(id) ?? [x, y]; if (Math.hypot(x - a, y - b) > 14) two.off = true }); stop(e) })
  on('touchend touchcancel', (e) => {
    // Some browsers use a finger's number again.
    for (const p of e.changedTouches) landed.delete(p.identifier)
    if (!e.touches.length) landed.clear()
    if (!two) return
    stop(e); quiet = now() + 400
    if (e.touches.length) return
    if (!two.off && e.type === 'touchend' && now() - two.at < 500) parent.postMessage({ type: 'controls' }, '*')
    two = null
  })
})()
