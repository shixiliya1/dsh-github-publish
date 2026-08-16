// 调试 gist 创建接口：在 gist.github.com 页面上下文复现 XHR，打印 csrf 提取与响应细节。
// 用法：node debug-gist.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-gist.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()

async function run(expression) {
  return internals.evaluate(cdp, expression)
}

// 1) 导航到 gist.github.com
await cdp.send('Page.navigate', { url: 'https://gist.github.com/' })
await new Promise((r) => setTimeout(r, 4000))

// 2) dump 页面状态
const state = await run(`(() => ({
  url: location.href,
  hasCsrfMeta: !!document.querySelector('meta[name="csrf-token"]'),
  csrfMeta: (document.querySelector('meta[name="csrf-token"]') || {}).content || null,
  hasAuthToken: !!document.querySelector('input[name="authenticity_token"]'),
  authToken: (document.querySelector('input[name="authenticity_token"]') || {}).value || null,
  loggedIn: !!document.querySelector('meta[name="user-login"]'),
  userLogin: (document.querySelector('meta[name="user-login"]') || {}).content || null,
  formAction: (document.querySelector('form.js-new-gist-form') || {}).action || null,
}))()`)
console.log('PAGE STATE:', JSON.stringify(state, null, 2))

// 3) 用页面 fetch 复现创建请求（同插件逻辑）
const csrf = state.csrfMeta || state.authToken
const payload = {
  description: 'debug-gist-test',
  public: false,
  files: { 'debug.md': { content: '# debug\nhello' } },
  _saved: false,
}
const expr = `(async () => {
  const r = await fetch('https://gist.github.com/gists', {
    method: 'POST',
    credentials: 'include',
    redirect: 'follow',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ${csrf ? `'X-CSRF-Token': ${JSON.stringify(csrf)},` : ''}
    },
    body: JSON.stringify(${JSON.stringify(payload)}),
  });
  const text = await r.text();
  return { status: r.status, url: r.url, text: text.slice(0, 1200) };
})()`
const result = await run(expr)
console.log('POST RESULT:', JSON.stringify(result, null, 2))

cdp.close()
