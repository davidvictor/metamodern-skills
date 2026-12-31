// Turns one Elyx screen or part into HTML and CSS, in Light and Dark. Needs the `elyx` command.
//   const page = screen('/path/to/watering.elyx', 'wateringPage')   gives { html, css, letters }
// Every layer keeps its name as data-name, so the piece's own code can find it. Icons and pictures go inside.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'

const esc = (s) => s.replace(/[&<>]/g, (c) => `&#${c.charCodeAt()};`)
const elyx = (...args) => JSON.parse(execFileSync('elyx', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'] }))
const keyOf = (t) => `${t.sourceRef}|${t.overridePath}`
let made = 0
/** Every picture that went inside, as it is in the file, and the file it came from. */
export const pictures = new Map()

/** A picture as it goes inside the file: WebP, no wider than it's shown at two or three pixels a point. */
export function picture(file, width = 1206, quality = 76) {
  if (extname(file) === '.svg') {
    const data = encodeURIComponent(readFileSync(file, 'utf8').trim())
    pictures.set(data, resolve(file))
    return `url("data:image/svg+xml,${data}")`
  }
  const out = join(mkdtempSync(join(tmpdir(), 'play-')), 'p.webp')
  execFileSync('cwebp', ['-quiet', '-m', '6', '-q', String(quality), '-resize', String(width), '0', file, '-o', out])
  const data = readFileSync(out).toString('base64')
  pictures.set(data, resolve(file))
  return `url(data:image/webp;base64,${data})`
}
/** A font with only the letters it needs. */
export function font(family, weight, file, letters) {
  const out = join(mkdtempSync(join(tmpdir(), 'play-')), 'f.woff2')
  execFileSync('pyftsubset', [file, `--text=${letters}`, '--flavor=woff2', '--drop-tables+=meta', `--output-file=${out}`])
  return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(out).toString('base64')})}`
}
export function screen(file, ref, { dark = 'appearance=dark' } = {}) {
  const at = [file, '--ref', ref], tree = elyx('tree', ...at, '--depth', 'full').tree, id = `s${made++}`
  const looks = [[], ['--context', dark]].map((more) => new Map(elyx('css', ...at, '--format', 'json', ...more).rules.map((r) => [keyOf(r.target), r.declarations])))
  const letters = new Set(), css = [`.${id},.${id} *{box-sizing:border-box}`]
  let n = 0
  const write = (l) => l.map((d) => `${d.property}:${d.value.replace(/url\("(?!data:)([^"]+)"\)/g, (_, f) => picture(f))}`).join(';')
  const layer = (node) => {
    if (node.hidden) return ''
    const c = `${id}-${n++}`, key = keyOf(node.target), light = (looks[0].get(key) ?? []).map((d) => ({ ...d })), night = looks[1].get(key) ?? []
    // Two things the stylesheet leaves out: the space between letters, and the shape of an icon.
    const space = node.text?.font.letterSpacing; if (space && space !== 'normal') light.push({ property: 'letter-spacing', value: String(space).endsWith('%') ? `${parseFloat(space) / 100}em` : `${parseFloat(space)}px` })
    if (node.asset) { const shape = `${picture(node.asset.contents)} center/contain no-repeat`; light.push({ property: '-webkit-mask', value: shape }, { property: 'mask', value: shape }) }
    css.push(`.${c}{${write(light)}}`)
    const other = night.filter((d) => light.find((l) => l.property === d.property)?.value !== d.value)
    if (other.length) css.push(`[data-look=dark] .${c}{${write(other)}}`)
    for (const l of node.text?.content ?? '') letters.add(l)
    return `<div class="${c}${n === 1 ? ` ${id}` : ''}" data-name="${esc(node.name)}">${node.text ? esc(node.text.content) : node.children.map(layer).join('')}</div>`
  }
  return { html: layer(tree), css: css.join('\n'), letters: [...letters].join('') }
}
