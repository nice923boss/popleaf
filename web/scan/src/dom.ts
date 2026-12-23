import { ICON_ATTRIBUTES, PATHS } from '../../shared/icons.ts'

type Child = Node | string | null | undefined | false
type Props = Record<string, unknown>

/** Creates an element. `on…` props become listeners, `class` and `html` are special. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'html') el.innerHTML = String(v)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  el.append(...children.filter((c): c is Node | string => !!c || c === ''))
  return el
}

/** A heading that breaks between words. Chinese has no spaces, so browsers would split a word in two. */
export function title(text: string): HTMLHeadingElement {
  const found = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter('zh-Hant', { granularity: 'word' }).segment(text)].map((s) => s.segment) : [text]
  // A run of single characters is usually a name the dictionary does not know: 小紅帽.
  const words = found.reduce<string[]>((out, w, i) => (i && w.length === 1 && found[i - 1].length === 1 && out[out.length - 1].length < 4 ? [...out.slice(0, -1), out[out.length - 1] + w] : [...out, w]), [])
  // Marks such as 「 and ， stay with their neighbours: keep-all still knows where they may stand.
  return h('h1', { class: words.length > 1 ? 'words' : undefined }, ...words.flatMap((w, i) => (i ? [h('wbr'), w] : [w])))
}

export function icon(name: string): SVGSVGElement {
  const t = document.createElement('template')
  t.innerHTML = `<svg ${ICON_ATTRIBUTES}>${PATHS[name] ?? ''}</svg>`
  return t.content.firstChild as SVGSVGElement
}

/** Shows a short message at the bottom of the screen. */
export function toast(text: string, ms = 3200) {
  document.querySelector('.toast')?.remove()
  const el = h('div', { class: 'toast', role: 'status' }, text)
  document.body.append(el)
  setTimeout(() => el.classList.add('leaving'), ms)
  setTimeout(() => el.remove(), ms + 400)
}
