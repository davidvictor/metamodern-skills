// The one moment being decided. The kit brings the springs, the drags and the messages.
const find = (name, from = document) => from.querySelector(`[data-name=${name}]`)
const card = find('plantCard'), dim = find('wateringPage').nextElementSibling, rows = [...find('plants').children], H = 560
let state = {}, row = null, watered = 0
const rest = () => ({ half: innerHeight - 264, whole: innerHeight - H - 10 }), away = () => innerHeight + 60

// p goes from its row, 0, to its place, 1. y is where its top is.
const y = kit.spring(9999, () => paint()), p = kit.spring(1, () => paint()); p.near = .002
function paint() {
  const grows = state.choice === 'b', to = rest()[state.knobs?.far ?? 'half'], open = grows ? kit.clamp(p.x, 0, 1) : kit.clamp((away() - y.x) / (away() - to), 0, 1)
  card.style.visibility = row ? 'visible' : 'hidden'
  dim.style.opacity = row && state.knobs?.dim ? open * .4 : 0; dim.style.pointerEvents = row ? 'auto' : 'none'
  if (!row) return
  if (!grows) { Object.assign(card.style, { transform: `translateY(${y.x}px)`, clipPath: '', boxShadow: '' }); for (const c of card.children) c.style.opacity = 1; return }
  const r = row.getBoundingClientRect(), side = kit.lerp(8, 0, open)
  card.style.transform = `translateY(${kit.lerp(r.top, y.x, p.x)}px)`
  card.style.clipPath = `inset(0 ${side}px ${Math.max(0, kit.lerp(H - r.height, 0, open))}px round ${kit.lerp(20, 36, open)}px)`
  card.style.boxShadow = open > .98 ? '' : 'none'
  for (const c of card.children) c.style.opacity = kit.clamp(open * 1.6 - .3, 0, 1)
}
function openCard(from) {
  row = from
  find('plant', card).textContent = find('name', row).textContent
  find('say', card).textContent = row.classList.contains('watered') ? 'Not yet' : 'Watered'
  y.bounce = p.bounce = state.knobs.bounce
  if (state.choice === 'b') { y.set(rest()[state.knobs.far]); p.set(0); p.to(1) } else { p.set(1); y.set(away()); y.to(rest()[state.knobs.far]) }
}
function closeCard(speed) {
  const gone = () => { row = null; paint() }
  y.bounce = p.bounce = 0
  if (state.choice === 'b') p.to(0, { done: gone }); else y.to(away(), { speed, done: gone })
}
for (const r of rows) r.addEventListener('click', () => openCard(r))
dim.addEventListener('click', () => closeCard())
find('done', card).addEventListener('click', () => { row.classList.toggle('watered'); kit.changed(rows.some((r) => r.classList.contains('watered'))); closeCard() })
let from = 0
kit.drag(card, {
  start() { from = y.x; y.set(y.x); if (p.x !== 1) p.set(1) },
  move({ dy }) { const top = rest().whole, to = from + dy; y.set(to < top ? top + kit.rubber(to - top, 120) : to) },
  end({ vy }) {
    const { half, whole } = rest(), to = y.x + kit.thrown(vy)
    if (to > half + 110) return closeCard(vy)
    y.bounce = state.knobs.bounce; y.to(Math.abs(to - half) < Math.abs(to - whole) ? half : whole, { speed: vy })
  },
})
addEventListener('resize', () => { if (row) y.set(rest()[state.knobs.far]) })
kit.play({
  set(next) {
    const was = state; state = next
    // Another version starts from the list, so the opening can be compared. A setting is felt at once.
    if (was.choice !== next.choice) { row = null; p.set(1); y.set(away()) } else if (row && was.knobs.far !== next.knobs.far) { y.bounce = next.knobs.bounce; y.to(rest()[next.knobs.far]) }
    paint()
  },
  reset() { for (const r of rows) r.classList.remove('watered'); if (row) closeCard() },
})
