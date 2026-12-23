import { LoadError, scanSet } from '../api.ts'
import { h, icon, title } from '../dom.ts'
import { footer } from './shared.ts'

/** The pictures of a work, to print at real size or to show on a second screen. */
export async function picturePage(app: HTMLElement, slug: string) {
  const { works: [work] } = await scanSet({ work: slug })
  const { about } = work
  const targets = work.targets.filter((t) => t.picture)
  if (!about || !targets.length) throw new LoadError('這個作品的圖片沒有開放下載')
  app.replaceChildren(
    h('main', { class: 'pictures' },
      h('header', {}, title(about.title), h('p', { class: 'lead' }, '印出來，或直接開在另一個螢幕上，再用手機掃描。'),
        h('div', { class: 'actions' },
          h('button', { class: 'big', onclick: () => print() }, icon('print'), '列印'),
          h('a', { class: 'plain', href: `/w/${slug}` }, icon('back'), '回到作品'))),
      ...targets.map((t) =>
        h('figure', { style: `--width:${t.widthMm}mm` },
          h('img', { src: t.picture, alt: t.label ?? about.title }),
          h('figcaption', {},
            h('img', { src: `/qr.svg?path=${encodeURIComponent(`/w/${slug}`)}`, alt: '開啟作品的 QR 碼' }),
            h('span', {}, h('strong', {}, about.title), '掃 QR 碼，再用相機對準圖片。'),
            h('a', { class: 'text', href: t.picture, download: `${slug}-${t.id}` }, icon('save'), '下載圖片'))))),
    footer(),
  )
}
