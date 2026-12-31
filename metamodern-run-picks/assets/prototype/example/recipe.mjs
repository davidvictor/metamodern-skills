// A made-up question, to show every part: how should a plant's card open?
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = (f) => new URL(f, import.meta.url), read = (f) => readFileSync(here(f), 'utf8'), design = fileURLToPath(here('design/watering.elyx'))

/** Gets what it needs from Picks: `screen` turns an Elyx screen into HTML, `font` trims one to the letters used, `picture` makes one small, and `kit` is the motion kit. */
export default function recipe({ screen, kit }) {
  const page = screen(design, 'wateringPage'), card = screen(design, 'plantCard'), piece = read('piece.js')
  // With a font of your own: const fonts = font('Name', 400, '/path/Name.ttf', page.letters + card.letters + piece), and put it first in the style.
  const css = (page.css + card.css).replaceAll('"SF Pro Text"', '-apple-system, system-ui')
  return {
    html: `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Watering</title><style>${css}${read('piece.css')}</style><body>${page.html}<div id="dim"></div>${card.html}<script>${kit}${piece}</script></body></html>`,
    play: {
      kind: 'one', title: 'Watering', question: 'How should a plant’s card open?', devices: ['iphone'],
      note: 'This question is made up.', answer: 'Answer in the conversation that sent you this link.',
      choices: [
        { v: 'a', name: 'It rises from the bottom', try: 'Tap a plant, then throw the card up, down and halfway.' },
        { v: 'b', name: 'It grows out of its row', try: 'Tap the last plant, then the first. Watch where the card comes from.' },
      ],
      knobs: [
        { id: 'far', name: 'Opens', kind: 'choice', value: 'half', options: [['half', 'Halfway'], ['whole', 'All the way']], says: { half: 'opening halfway', whole: 'opening all the way' } },
        { id: 'bounce', name: 'Bounce', kind: 'range', min: 0, max: 0.6, step: 0.05, value: 0.15, says: 'with bounce at {value}' },
        { id: 'dim', name: 'Dim the list behind', kind: 'switch', value: true, says: { on: 'with the list dimmed', off: 'with the list not dimmed' } },
      ],
    },
  }
}
