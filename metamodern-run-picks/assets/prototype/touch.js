// Goes in with a prototype when it's packed. It says when the prototype is touched, which still does what it does there. It passes a tap with two fingers on to the player, and keeps it from doing anything in the prototype.
(() => {
  let first = 0, two = null, primary = null, quiet = 0
  const now = () => performance.now(), points = (l) => [...l].map((p) => [p.clientX, p.clientY])
  const stop = (e) => { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault() }
  const on = (types, f) => types.split(' ').forEach((t) => addEventListener(t, f, { capture: true, passive: false }))
  on('pointerdown', (e) => { if (e.isTrusted && e.isPrimary) parent.postMessage({ type: 'touch' }, '*'); if (e.pointerType !== 'touch') return; if (e.isPrimary) { primary = e; return } stop(e) })
  on('pointermove pointerup', (e) => { if (two || (e.pointerType === 'touch' && !e.isPrimary)) stop(e) })
  on('click mousedown mouseup', (e) => { if (e.isTrusted && (two || now() < quiet)) stop(e) })
  on('touchstart', (e) => {
    if (e.touches.length === 1) { first = now(); two = null; return }
    if (e.touches.length > 2) { if (two) two.off = true; return stop(e) }
    two = { at: first, from: points(e.touches), off: now() - first > 250 }
    // Whatever the first finger started ends here.
    primary?.target.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: primary.pointerId, pointerType: 'touch', isPrimary: true }))
    stop(e)
  })
  on('touchmove', (e) => { if (!two) return; points(e.touches).forEach(([x, y], i) => { const [a, b] = two.from[i] ?? [x, y]; if (Math.hypot(x - a, y - b) > 14) two.off = true }); stop(e) })
  on('touchend touchcancel', (e) => {
    if (!two) return
    stop(e); quiet = now() + 400
    if (e.touches.length) return
    if (!two.off && e.type === 'touchend' && now() - two.at < 500) parent.postMessage({ type: 'controls' }, '*')
    two = null
  })
})()
