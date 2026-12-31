// The motion kit: goes into a prototype's own page. It has no look of its own.
//   kit.play({ set(state, first) {}, reset() {} })   listens to the player. `state` is { choice, knobs, look }.
//   kit.changed(true)                                turns Start over on.
//   const y = kit.spring(0, (v) => …, { response: .4, bounce: .2 }); y.to(300, { speed }); y.set(0); y.x
//   kit.drag(el, { start(p), move(p), end(p) })      p has dx, dy, vx and vy. A drag never ends in a click.
const kit = (() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)'), moving = new Set(), tell = (m) => parent.postMessage(m, '*')
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t
  let last = 0, frame = 0
  const tick = (t) => { const dt = Math.min((t - last) / 1000 || 1 / 60, 1 / 8); last = t; for (const s of [...moving]) s.step(dt); frame = moving.size ? requestAnimationFrame(tick) : 0 }
  const spring = (x, on, { response = .4, bounce = 0 } = {}) => ({
    x, goal: x, v: 0, response, bounce,
    // Caught where it is, at any moment.
    set(to) { moving.delete(this); this.x = this.goal = to; this.v = 0; on(to) },
    to(goal, { speed, done } = {}) {
      this.goal = goal; this.done = done; if (speed !== undefined) this.v = speed
      if (reduced.matches) { this.set(goal); done?.(); return }
      moving.add(this); if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick) }
    },
    step(dt) {
      const w = 2 * Math.PI / this.response, c = 2 * (1 - this.bounce) * w, n = Math.ceil(dt * 240), h = dt / n
      for (let i = 0; i < n; i++) { this.v += (-w * w * (this.x - this.goal) - c * this.v) * h; this.x += this.v * h }
      const near = this.near ?? .2
      if (Math.abs(this.x - this.goal) < near && Math.abs(this.v) < near * 12) { moving.delete(this); this.x = this.goal; this.v = 0; on(this.x); this.done?.() } else on(this.x)
    },
  })
  function drag(el, { start, move, end }) {
    let d = null, eat = 0
    // As a rule, not on the element: a prototype that rewrites the element's style would lose it, and the browser would take the drag.
    el.dataset.drags = ''
    if (!document.getElementById('drags')) document.head.append(Object.assign(document.createElement('style'), { id: 'drags', textContent: '[data-drags],[data-drags] *{touch-action:none}' }))
    el.addEventListener('pointerdown', (e) => { if (!d && e.isPrimary && !e.button) d = { id: e.pointerId, x: e.clientX, y: e.clientY, pts: [] } })
    const p = (e) => { const b = d.pts.at(-1), a = d.pts.find((q) => b.t - q.t < 90) ?? b, s = (b.t - a.t) / 1000, still = e.timeStamp - b.t > 90 || s < .008; return { dx: e.clientX - d.x, dy: e.clientY - d.y, vx: still ? 0 : (b.x - a.x) / s, vy: still ? 0 : (b.y - a.y) / s } }
    addEventListener('pointermove', (e) => {
      if (e.pointerId !== d?.id) return
      if (!d.on) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return; Object.assign(d, { on: true, x: e.clientX, y: e.clientY }); try { el.setPointerCapture(e.pointerId) } catch {} start?.() }
      d.pts.push({ x: e.clientX, y: e.clientY, t: e.timeStamp }); if (d.pts.length > 12) d.pts.shift()
      move(p(e))
    })
    const up = (e) => { if (e.pointerId !== d?.id) return; if (d.on) { eat = performance.now() + 350; end(p(e)) } d = null }
    addEventListener('pointerup', up)
    // Taken over by something else, such as a second finger. It ends where it was, and is never a throw.
    addEventListener('pointercancel', (e) => { if (e.pointerId !== d?.id) return; const l = d.pts.at(-1); if (d.on) end({ dx: l ? l.x - d.x : 0, dy: l ? l.y - d.y : 0, vx: 0, vy: 0 }); d = null })
    el.addEventListener('click', (e) => { if (performance.now() < eat) { e.stopImmediatePropagation(); e.preventDefault() } }, true)
  }
  let first = true
  return {
    spring, drag, clamp, lerp,
    // Where a throw would end up, and how much an edge gives.
    thrown: (v) => v * .166, rubber: (o, size) => Math.sign(o) * (Math.abs(o) * size * .55) / (size + .55 * Math.abs(o)),
    changed: (on) => tell({ type: 'state', changed: on }),
    play({ set, reset }) {
      addEventListener('message', ({ source, data }) => {
        if (source !== parent) return
        if (data?.type === 'set') { document.documentElement.dataset.look = data.look; set(data, first); first = false }
        if (data?.type === 'reset') { reset(); tell({ type: 'state', changed: false }) }
      })
      addEventListener('error', (e) => tell({ type: 'problem', text: String(e.message).slice(0, 200) }))
      addEventListener('unhandledrejection', (e) => tell({ type: 'problem', text: String(e.reason?.message ?? e.reason).slice(0, 200) }))
      document.fonts.ready.then(() => tell({ type: 'ready', format: 'play/1' }))
    },
  }
})()
