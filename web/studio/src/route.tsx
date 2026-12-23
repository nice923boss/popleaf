/** Addresses inside the studio. */
import { useSyncExternalStore, type AnchorHTMLAttributes } from 'react'

const listeners = new Set<() => void>()
const tell = () => listeners.forEach((f) => f())
addEventListener('popstate', tell)

export function go(path: string) {
  history.pushState(null, '', path)
  scrollTo(0, 0)
  tell()
}

export const usePath = () =>
  useSyncExternalStore(
    (f) => (listeners.add(f), () => listeners.delete(f)),
    () => location.pathname,
  )

export function Link({ to, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      href={to}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return
        e.preventDefault()
        go(to)
      }}
      {...rest}
    />
  )
}
