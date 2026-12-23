import { useState } from 'react'
import type { IssuedToken, TokenList } from '../../../shared/types/api.ts'
import { api } from '../api.ts'
import { ago } from '../../../shared/format.ts'
import { ask, Button, Copy, Dialog, Field, notify, Page, Ready, Switch, useApi } from '../ui.tsx'

const PROMPTS = [
  '用 popleaf 做一個新作品：辨識圖是我附的圖片，風格照著它。故事分三段，最後主角揮手說再見。做好後上傳成草稿給我預覽。',
  '幫我檢查這張圖適不適合當辨識圖，不適合的話告訴我要改哪裡。',
  '把「小紅帽」第二段的節奏放慢，加上點一下花會開的互動，再發布新版本。',
]

export function ClaudePage() {
  const tokens = useApi<TokenList>('/tokens')
  const [publish, setPublish] = useState(true)
  const [naming, setNaming] = useState(false)
  const connect = async () => {
    await api('POST', '/connect', { canPublish: publish })
    await tokens.reload()
    notify('Claude Code 可以上架了')
  }
  const revoke = async (id: number, name: string) => {
    if (!(await ask(`撤銷「${name}」？`, '使用這把金鑰的程式會立刻失去權限。', '撤銷'))) return
    await api('DELETE', `/tokens/${id}`)
    await tokens.reload()
    notify('已撤銷')
  }
  return (
    <Page title="Claude Code" lead="給圖片和想要的風格，Claude 桌面版的 Code 模式會做好立體動畫並上架到這裡。">
      <Ready of={tokens}>
        {(t) => (
          <>
            <ol className="steps">
              <li className="panel">
                <h2>授權這台電腦的 Claude Code</h2>
                {t.connected ? <p className="ok">已授權。要換權限就重新授權一次，要停用就在下面撤銷。</p>
                  : <p>金鑰會寫進這個專案的資料夾，Claude 自己會讀，不必貼到對話裡。</p>}
                <Switch label="可以直接發布" help="關掉後，Claude 只能上傳草稿，由你按發布。" on={publish} change={setPublish} />
                <div className="row"><Button look={t.connected ? 'plain' : 'main'} icon="key" act={connect}>{t.connected ? '重新授權' : '授權'}</Button></div>
              </li>
              <li className="panel">
                <h2>在 Code 模式打開專案資料夾</h2>
                <p><code className="path">{t.home}</code></p>
                <div className="row">
                  <Copy text={t.home} label="複製路徑" />
                  <Button look="quiet" icon="folder" act={() => api('POST', '/reveal')}>打開資料夾</Button>
                </div>
              </li>
              <li className="panel">
                <h2>附上圖片，說你想要什麼</h2>
                <ul className="prompts">{PROMPTS.map((p) => <li key={p}><p>{p}</p><Copy text={p} /></li>)}</ul>
              </li>
            </ol>
            <section className="panel">
              <div className="row between">
                <h2>金鑰</h2>
                <Button icon="add" act={() => setNaming(true)}>建立金鑰</Button>
              </div>
              <p className="help">給這台電腦上的其他工具用。管理 API 只接受本機連線，拿到金鑰的人從外面也用不了。</p>
              <ul className="versions">
                {t.tokens.map((k) => (
                  <li key={k.id}>
                    <div>
                      <h3>{k.name}</h3>
                      <p>{k.canPublish ? '可發布' : '只能上傳草稿'}，{k.usedAt ? `${ago(k.usedAt)}用過` : '還沒用過'}，<code>{k.hint}</code></p>
                    </div>
                    <Button look="quiet" act={() => revoke(k.id, k.name)}>撤銷</Button>
                  </li>
                ))}
              </ul>
              {!t.tokens.length && <p>目前沒有金鑰。</p>}
            </section>
            {naming && <NewKey close={() => setNaming(false)} done={tokens.reload} />}
          </>
        )}
      </Ready>
    </Page>
  )
}

function NewKey({ close, done }: { close: () => void; done: () => Promise<void> }) {
  const [name, setName] = useState('')
  const [canPublish, setCanPublish] = useState(false)
  const [token, setToken] = useState('')
  const make = async () => {
    const issued = await api<IssuedToken>('POST', '/tokens', { name, canPublish })
    setToken(issued.token)
    await done()
  }
  return (
    <Dialog title={token ? '金鑰只顯示這一次' : '建立金鑰'} close={close}>
      {token ? (
        <>
          <p><code className="path">{token}</code></p>
          <p>關掉之後就看不到了。弄丟的話撤銷再建一把。</p>
          <div className="row end"><Copy text={token} label="複製金鑰" /><Button look="main" act={close}>我存好了</Button></div>
        </>
      ) : (
        <>
          <Field label="給誰用">{(id) => <input id={id} type="text" autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Switch label="可以直接發布" on={canPublish} change={setCanPublish} />
          <div className="row end"><Button act={close}>取消</Button><Button look="main" disabled={!name.trim()} act={make}>建立</Button></div>
        </>
      )}
    </Dialog>
  )
}
