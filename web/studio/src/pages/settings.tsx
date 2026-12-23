import { useState } from 'react'
import type { AuditEntry, StudioState } from '../../../shared/types/api.ts'
import { api, message } from '../api.ts'
import { exact } from '../../../shared/format.ts'
import { Button, Field, Icon, notify, Page, Ready, useApi } from '../ui.tsx'

export function SettingsPage({ state, refresh }: { state: StudioState; refresh: () => Promise<void> }) {
  const [site, setSite] = useState(state.site)
  const audit = useApi<AuditEntry[]>('/audit')
  const dirty = site.title !== state.site.title || site.tagline !== state.site.tagline
  return (
    <Page title="設定" actions={<Button icon="out" act={async () => (await api('POST', '/logout'), await refresh())}>登出</Button>}>
      <div className="pair">
        <section className="panel">
          <h2>網站</h2>
          <Field label="站名">{(id) => <input id={id} type="text" maxLength={40} value={site.title} onChange={(e) => setSite({ ...site, title: e.target.value })} />}</Field>
          <Field label="首頁標語">{(id) => <textarea id={id} rows={2} maxLength={120} value={site.tagline} onChange={(e) => setSite({ ...site, tagline: e.target.value })} />}</Field>
          <div className="row">
            <Button look="main" disabled={!dirty || !site.title.trim()} act={async () => (await api('PUT', '/site', site), await refresh(), notify('已儲存'))}>儲存</Button>
          </div>
        </section>
        <Password />
      </div>
      <section className="panel">
        <h2>操作紀錄</h2>
        <Ready of={audit}>
          {(list) => (
            <div className="scroll">
              <table>
                <thead><tr><th>時間</th><th>誰</th><th>做了什麼</th><th>對象</th></tr></thead>
                <tbody>{list.map((a, i) => <tr key={i}><td>{exact(a.at)}</td><td>{a.actor}</td><td>{a.action}</td><td>{[a.subject, a.detail].filter(Boolean).join(' ')}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </Ready>
      </section>
      <p className="help">Popleaf {state.version}</p>
    </Page>
  )
}

function Password() {
  const [old, setOld] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const save = async () => {
    setError('')
    if (next !== again) return setError('兩次輸入的新密碼不一樣')
    try {
      await api('POST', '/password', { old, new: next })
    } catch (e) {
      return setError(message(e))
    }
    setOld(''), setNext(''), setAgain('')
    notify('密碼已更新')
  }
  const box = (label: string, value: string, set: (v: string) => void, kind: string) => (
    <Field label={label}>{(id) => <input id={id} type="password" autoComplete={kind} value={value} onChange={(e) => set(e.target.value)} />}</Field>
  )
  return (
    <section className="panel">
      <h2>管理密碼</h2>
      {box('目前的密碼', old, setOld, 'current-password')}
      {box('新密碼', next, setNext, 'new-password')}
      {box('再輸入一次新密碼', again, setAgain, 'new-password')}
      {error && <p className="error" role="alert"><Icon name="warn" />{error}</p>}
      <div className="row"><Button look="main" disabled={!old || !next || !again} act={save}>更新密碼</Button></div>
    </section>
  )
}
