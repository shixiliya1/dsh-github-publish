// 调试：观察 /new 页面加载后的会话 alert 与表单状态。
// 用法：node debug-session.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-session.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.navigate', { url: 'https://github.com/new' })
await new Promise((r) => setTimeout(r, 5000))

const state = await evaluate(`(() => ({
  url: location.href,
  alerts: Array.from(document.querySelectorAll('[role="alert"]')).map((a) => a.textContent.trim().slice(0, 120)),
  hasNameInput: !!document.querySelector('#repository-name-input'),
  hasSubmit: Array.from(document.querySelectorAll('button[type="submit"]')).some((b) => (b.textContent || '').includes('Create repository')),
  loggedInMeta: (document.querySelector('meta[name="user-login"]') || {}).content || null,
}))()`)
console.log('SESSION STATE:', JSON.stringify(state, null, 2))

cdp.close()
