import { toast } from '../dom.ts'

export async function copy(text: string) {
  await navigator.clipboard.writeText(text).then(() => toast('網址複製好了'), () => toast(text, 8000))
}

export async function share(title: string) {
  const url = location.origin + location.pathname
  if (navigator.share && navigator.maxTouchPoints > 0) await navigator.share({ title, url }).catch(() => {})
  else await copy(url)
}
