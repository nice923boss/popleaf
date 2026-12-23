/** Building blocks shared by every page. */
import { useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { ICON_ATTRIBUTES, PATHS } from '../../shared/icons.ts'
import { ApiError, api, message } from './api.ts'
import { Link } from './route.tsx'

export function Icon({ name }: { name: string }) {
  return <span className="glyph" dangerouslySetInnerHTML={{ __html: `<svg ${ICON_ATTRIBUTES}>${PATHS[name] ?? ''}</svg>` }} />
}

type Look = 'main' | 'plain' | 'quiet' | 'risk'

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  look?: Look
  icon?: string
  /** A promise keeps the button busy; a failure is shown as a notice. */
  act?: () => unknown
}

export function Button({ look = 'plain', icon, act, children, disabled, ...rest }: ButtonProps) {
  const [busy, setBusy] = useState(false)
  const run = async () => {
    if (busy) return
    setBusy(true)
    try {
      await act?.()
    } catch (e) {
      notify(message(e), true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" className={`btn ${look}`} aria-busy={busy} disabled={disabled} onClick={act && run} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  )
}

export function LinkButton({ to, look = 'plain', icon, children }: { to: string; look?: Look; icon?: string; children: ReactNode }) {
  const inside = (
    <>
      {icon && <Icon name={icon} />}
      {children}
    </>
  )
  return to.startsWith('/') && !to.startsWith('/api') ? (
    <Link to={to} className={`btn ${look}`}>{inside}</Link>
  ) : (
    <a href={to} className={`btn ${look}`} target={to.startsWith('http') ? '_blank' : undefined} rel="noreferrer">{inside}</a>
  )
}

// ---------------------------------------------------------------- notices

interface Note { id: number; text: string; bad: boolean; undo?: () => unknown }
let show: (n: Note) => void = () => {}
let serial = 0

export function notify(text: string, bad = false, undo?: () => unknown) {
  show({ id: ++serial, text, bad, undo })
}

export function Notices() {
  const [note, setNote] = useState<Note | null>(null)
  show = setNote
  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => setNote(null), note.bad || note.undo ? 8000 : 3500)
    return () => clearTimeout(t)
  }, [note])
  return (
    <div className="notices" role="status">
      {note && (
        <div key={note.id} className={note.bad ? 'note bad' : 'note'}>
          <Icon name={note.bad ? 'warn' : 'check'} />
          <span>{note.text}</span>
          {note.undo && <button type="button" onClick={() => (setNote(null), note.undo?.())}>復原</button>}
          <button type="button" aria-label="關閉" onClick={() => setNote(null)}><Icon name="close" /></button>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- questions

interface Question { title: string; body: string; yes: string; risk?: boolean; answer: (yes: boolean) => void }
let put: (q: Question) => void = () => {}

/** Asks before something that cannot be undone. */
export const ask = (title: string, body: string, yes: string, risk = true) =>
  new Promise<boolean>((answer) => put({ title, body, yes, risk, answer }))

export function Questions() {
  const [q, setQ] = useState<Question | null>(null)
  put = setQ
  const done = (yes: boolean) => (q?.answer(yes), setQ(null))
  return q && (
    <Dialog title={q.title} close={() => done(false)}>
      <p>{q.body}</p>
      <div className="row end">
        <Button autoFocus act={() => done(false)}>取消</Button>
        <Button look={q.risk ? 'risk' : 'main'} act={() => done(true)}>{q.yes}</Button>
      </div>
    </Dialog>
  )
}

export function Dialog({ title, close, children, wide }: { title: string; close: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog
      ref={ref} aria-labelledby={id} className={wide ? 'wide' : ''}
      onCancel={(e) => (e.preventDefault(), close())}
      onPointerDown={(e) => e.target === ref.current && close()}
    >
      <div className="sheet">
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </dialog>
  )
}

// ---------------------------------------------------------------- forms

export function Field({ label, help, children }: { label: string; help?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {help && <p className="help">{help}</p>}
    </div>
  )
}

export function Switch({ label, help, on, change, disabled }: { label: string; help?: ReactNode; on: boolean; change: (on: boolean) => unknown; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="switch">
      <button type="button" role="switch" id={id} aria-checked={on} disabled={disabled} onClick={async () => {
        try {
          await change(!on)
        } catch (e) {
          notify(message(e), true)
        }
      }}><i /></button>
      <label htmlFor={id}>{label}{help && <small>{help}</small>}</label>
    </div>
  )
}

export function Copy({ text, label = '複製' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button look="quiet" icon={done ? 'check' : 'copy'} act={async () => {
      await navigator.clipboard.writeText(text)
      setDone(true)
      setTimeout(() => setDone(false), 1600)
    }}>{done ? '已複製' : label}</Button>
  )
}

/** Area that takes files by drop, click or paste. */
export function Drop({ accept, multiple, take, children, folders }: {
  accept: string; multiple?: boolean; folders?: boolean; take: (files: Map<string, File>) => unknown; children: ReactNode
}) {
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const give = async (files: Map<string, File>) => {
    if (!files.size) return
    try {
      await take(files)
    } catch (e) {
      notify(message(e), true)
    }
  }
  const fromList = (l: Iterable<File>) => give(new Map([...l].map((f) => [f.webkitRelativePath || f.name, f])))
  useEffect(() => {
    const paste = (e: ClipboardEvent) => e.clipboardData?.files.length && fromList(e.clipboardData.files)
    addEventListener('paste', paste)
    return () => removeEventListener('paste', paste)
  })
  return (
    <div
      className={over ? 'drop over' : 'drop'}
      onDragOver={(e) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        e.preventDefault()
        setOver(false)
        const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry()).filter((x) => !!x)
        if (folders && entries.some((x) => x.isDirectory)) give(await readFolders(entries))
        else fromList(e.dataTransfer.files)
      }}
    >
      <input ref={input} type="file" accept={accept} multiple={multiple} hidden onChange={(e) => {
        fromList(e.target.files ?? [])
        e.target.value = ''
      }} />
      <button type="button" onClick={() => input.current?.click()}>{children}</button>
    </div>
  )
}

async function readFolders(entries: FileSystemEntry[]): Promise<Map<string, File>> {
  const out = new Map<string, File>()
  const walk = async (e: FileSystemEntry): Promise<void> => {
    if (e.isFile) {
      const f = await new Promise<File>((ok, no) => (e as FileSystemFileEntry).file(ok, no))
      out.set(e.fullPath.slice(1), f)
      return
    }
    if (/^(\.|_|node_modules$)/.test(e.name)) return
    const reader = (e as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no))
      if (!some.length) return
      for (const x of some) await walk(x)
    }
  }
  for (const e of entries) await walk(e)
  return out
}

// ---------------------------------------------------------------- data

export interface Loaded<T> { data: T | null; error: string | null; reload: () => Promise<void>; set: (v: T) => void }

export function useApi<T>(path: string | null): Loaded<T> {
  const [data, set] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    if (!path) return
    try {
      set(await api<T>('GET', path))
      setError(null)
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setError(message(e))
    }
  }, [path])
  useEffect(() => {
    set(null)
    void reload()
  }, [reload])
  return { data, error, reload, set }
}

/** Shows a loading or failure state until the data is there. */
export function Ready<T>({ of, children }: { of: Loaded<T>; children: (data: T) => ReactNode }) {
  if (of.data !== null) return children(of.data)
  if (of.error) return <Empty title={of.error}><Button icon="restart" act={of.reload}>再試一次</Button></Empty>
  return <div className="waiting" role="status" aria-label="載入中"><i /></div>
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><h2>{title}</h2>{children}</div>
}

export function Page({ title, lead, actions, children }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <main>
      <header className="page-head">
        <div><h1>{title}</h1>{lead && <p className="lead">{lead}</p>}</div>
        {actions && <div className="row">{actions}</div>}
      </header>
      {children}
    </main>
  )
}
