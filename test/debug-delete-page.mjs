// 调试：dump /settings/delete 页面的内容与按钮。
// 用法：node debug-delete-page.mjs
import { internals } from '../lib/index.js'

const port = 9222
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
const cdp = new internals.CdpConnection(target.webSocketDebuggerUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.navigate', { url: 'https://github.com/shixiliya1/dsh-publish-test-repo/settings/delete' })
for (let i = 0; i < 40; i++) {
  const state = await evaluate('document.readyState').catch(() => 'loading')
  if (state === 'complete' || state === 'interactive') break
  await sleep(500)
}
await sleep(3000)

const dump = await evaluate(`(() => ({
  url: location.href,
  title: document.title,
  text: document.body.innerText.slice(0, 700),
  buttons: Array.from(document.querySelectorAll('button, a')).filter((b) => /delete|remove|cancel/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || ''))).map((b) => ({ tag: b.tagName, text: (b.textContent || '').trim().slice(0, 60), id: b.id, cls: (b.className || '').toString().slice(0, 60) })),
}))()`)
console.log('DELETE PAGE:', JSON.stringify(dump, null, 2))

try {
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`)
} catch { /* noop */ }
cdp.close()
