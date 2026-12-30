/* The tab icon: how many are still open, on the project's accent. All picked shows a check. */
import { project } from "./logic";

export function tabIconSvg(open: number): string {
  const { accent, onAccent, tab } = project, own = open > 0 ? tab?.open : tab?.done;
  const inner = open > 0
    ? `<text class="n" x="66" y="70" text-anchor="middle" dominant-baseline="central" font-family="Inter, -apple-system, sans-serif" font-weight="700" font-size="80">${open > 9 ? "9+" : open}</text>`
    : tab?.mark ? tab.mark.replace("<svg", '<svg x="0" y="0" width="132" height="132"')
    : `<path class="c" d="m38 68 20 20 37-42" fill="none" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`;
  const colors = (m: "light" | "dark") => `.b{fill:${(own ?? accent)[m]}}.n{fill:${own ? "#FFF" : onAccent[m]}}.c{stroke:${own ? "#FFF" : onAccent[m]}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 132 132"><style>${colors("light")}@media (prefers-color-scheme: dark){${colors("dark")}}</style><circle class="b" cx="66" cy="66" r="64"/>${inner}</svg>`;
}

let last = "";
export function setTabIcon(open: number) {
  const svg = tabIconSvg(open);
  if (svg === last) return;
  last = svg;
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) { link = document.createElement("link"); link.rel = "icon"; document.head.appendChild(link); }
  link.type = "image/svg+xml";
  link.href = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
