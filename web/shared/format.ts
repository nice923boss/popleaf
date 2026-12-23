/** Numbers, sizes and dates for people. */
export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  return kb < 1000 ? `${kb.toFixed(kb < 10 ? 1 : 0)} KB` : `${(kb / 1024).toFixed(1)} MB`
}

export const count = (n: number) => n.toLocaleString('zh-TW')
export const percent = (n: number) => `${Math.round(n * 100)}%`

const clock = new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const full = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' })

export const exact = (seconds: number) => full.format(seconds * 1000)

export function ago(seconds: number): string {
  const s = Date.now() / 1000 - seconds
  if (s < 60) return '剛剛'
  if (s < 3600) return `${Math.floor(s / 60)} 分鐘前`
  if (s < 86400) return `${Math.floor(s / 3600)} 小時前`
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} 天前`
  return clock.format(seconds * 1000)
}
