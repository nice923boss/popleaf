import { useState } from 'react'
import { api, message } from '../api.ts'
import { Button, Field, Icon } from '../ui.tsx'

/** First visit: choose the owner's password. Later: sign in with it. */
export function Gate({ first, done }: { first: boolean; done: () => Promise<void> }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const enter = async () => {
    setError('')
    if (first && password !== again) return setError('兩次輸入的密碼不一樣')
    try {
      await api('POST', first ? '/setup' : '/login', { password })
      await done()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <div className="gate">
      <form onSubmit={(e) => e.preventDefault()}>
        <img src="/favicon.svg" alt="" />
        <h1>{first ? '設定管理密碼' : 'Popleaf Studio'}</h1>
        <p className="lead">{first ? '只有知道這組密碼的人，才能在這台電腦上架與發布作品。' : '輸入管理密碼。'}</p>
        {/* Lets password managers file the entry under a name. */}
        <input type="text" name="username" autoComplete="username" value="Popleaf" readOnly hidden />
        <Field label="密碼" help={first && '至少 10 個字元。忘記時可在這台電腦執行 popleaf reset-password。'}>
          {(id) => <input id={id} type="password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={first ? 'new-password' : 'current-password'} />}
        </Field>
        {first && (
          <Field label="再輸入一次">
            {(id) => <input id={id} type="password" required value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />}
          </Field>
        )}
        {error && <p className="error" role="alert"><Icon name="warn" />{error}</p>}
        <Button type="submit" look="main" disabled={!password} act={enter}>{first ? '開始使用' : '登入'}</Button>
      </form>
      <footer>製作者：黃政文</footer>
    </div>
  )
}
