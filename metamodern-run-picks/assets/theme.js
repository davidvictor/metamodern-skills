/* Light and Dark for every picks page. The page loads /picks/_theme.js in its head, before it paints. */
(() => {
  const KEY = 'picks-theme', CHOICES = [['auto', 'Match device'], ['light', 'Light'], ['dark', 'Dark']];
  const attrs = (document.currentScript?.dataset.attr || 'data-theme').split(',').map(a => a.trim());
  const media = matchMedia('(prefers-color-scheme: dark)'), root = document.documentElement, switches = new Set();
  const choice = () => { const v = localStorage.getItem(KEY); return v === 'light' || v === 'dark' ? v : 'auto'; };
  const get = () => { const c = choice(); return c === 'auto' ? (media.matches ? 'dark' : 'light') : c; };
  let shown = null;
  function apply() {
    const m = get();
    for (const a of attrs) root.setAttribute(a, m);
    root.style.colorScheme = m;
    for (const s of switches) if (s.isConnected) paint(s); else switches.delete(s);
    if (shown !== m) { const first = shown === null; shown = m; if (!first) dispatchEvent(new CustomEvent('viewer-theme', { detail: m })); }
  }
  const set = c => { if (c === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, c); apply(); };
  media.addEventListener('change', () => { if (choice() === 'auto') apply(); });
  addEventListener('storage', e => { if (e.key === KEY) apply(); });   // another tab changed it

  const ICON = {
    auto: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="5.75"/><path d="M8 2.25a5.75 5.75 0 0 1 0 11.5Z" fill="currentColor" stroke="none"/></svg>',
    light: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="2.75"/><path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M3.6 12.4l1.05-1.05M11.35 4.65l1.05-1.05"/></svg>',
    dark: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><path d="M13.25 9.6A5.5 5.5 0 0 1 6.4 2.75a5.5 5.5 0 1 0 6.85 6.85Z"/></svg>',
    check: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.75 8.25 2.75 2.75 5.75-6"/></svg>'
  };
  const CSS = `
.vt{position:relative;display:inline-flex;flex:none;font:500 13px/1.2 var(--text,Inter,ui-sans-serif,system-ui,sans-serif)}
.vt-btn{display:inline-grid;place-items:center;width:32px;height:32px;border-radius:9px;border:1px solid var(--line,var(--border,#DDDCD7));background:var(--surface,var(--card,#fff));color:var(--ink2,var(--text-secondary,#5C5F66));cursor:pointer;padding:0;-webkit-tap-highlight-color:transparent}
.vt-btn svg{width:16px;height:16px}
@media (hover:hover){.vt-btn:hover{color:var(--ink,var(--foreground,#17181A))}.vt-item:hover{background:var(--plate,var(--sunk,var(--surface-2,rgba(127,127,127,.12))))}}
.vt-btn:focus-visible,.vt-item:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.vt-menu{position:absolute;z-index:1000;top:calc(100% + 6px);right:0;min-width:176px;padding:4px;border-radius:12px;background:var(--surface,var(--card,#fff));color:var(--ink,var(--foreground,#17181A));border:1px solid var(--line,var(--border,#DDDCD7));box-shadow:0 8px 24px -4px rgba(0,0,0,.18)}
.vt[data-up] .vt-menu{top:auto;bottom:calc(100% + 6px);right:auto;left:0}
.vt-menu[hidden]{display:none}
.vt-head{padding:6px 10px 4px;color:var(--ink2,var(--text-secondary,#5C5F66));font-weight:500;font-size:12px}
.vt-item{display:flex;align-items:center;gap:10px;width:100%;padding:7px 10px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.vt-item svg{width:16px;height:16px;flex:none}
.vt-item .vt-tick{margin-left:auto;visibility:hidden;color:var(--accent)}
.vt-item[aria-checked="true"] .vt-tick{visibility:visible}`;
  let styled = false;
  function makeSwitch({ up = false } = {}) {
    if (!styled) { styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.append(s); }
    const box = document.createElement('div');
    box.className = 'vt'; if (up) box.dataset.up = '';
    box.innerHTML = `<button type="button" class="vt-btn" aria-haspopup="menu" aria-expanded="false"></button><div class="vt-menu" role="menu" hidden><div class="vt-head">Page colors</div>${CHOICES.map(([v, name]) => `<button type="button" class="vt-item" role="menuitemradio" data-v="${v}">${ICON[v]}<span>${name}</span><span class="vt-tick">${ICON.check}</span></button>`).join('')}</div>`;
    const btn = box.querySelector('.vt-btn'), menu = box.querySelector('.vt-menu');
    const open = on => { menu.hidden = !on; btn.setAttribute('aria-expanded', String(on)); if (on) menu.querySelector('[aria-checked="true"]')?.focus(); };
    btn.onclick = e => { e.stopPropagation(); open(menu.hidden); };
    menu.onclick = e => { const b = e.target.closest('.vt-item'); if (!b) return; e.stopPropagation(); set(b.dataset.v); open(false); btn.focus(); };
    box.addEventListener('pointerdown', e => e.stopPropagation());
    box.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); open(false); btn.focus(); return; }
      if (menu.hidden || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault(); const items = [...menu.querySelectorAll('.vt-item')], i = items.indexOf(document.activeElement);
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    });
    document.addEventListener('pointerdown', e => { if (!box.contains(e.target)) open(false); });
    switches.add(box); paint(box);
    return box;
  }
  function paint(box) {
    const c = choice(), name = CHOICES.find(x => x[0] === c)[1];
    const btn = box.querySelector('.vt-btn');
    btn.innerHTML = ICON[c]; btn.title = `Page colors: ${name}`; btn.setAttribute('aria-label', `Page colors: ${name}`);
    for (const b of box.querySelectorAll('.vt-item')) b.setAttribute('aria-checked', String(b.dataset.v === c));
  }

  window.viewerTheme = { get, choice, set, switch: makeSwitch };
  apply();
  const fill = () => { for (const s of document.querySelectorAll('[data-theme-switch]:empty')) s.append(makeSwitch({ up: 'up' in s.dataset })); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill); else fill();
})();
