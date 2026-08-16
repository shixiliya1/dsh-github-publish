// 调试：测试经典契约 POST https://github.com/repositories 是否仍有效。
// 用法：node debug-repo-post.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-repo-post.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

// 1) 导航到 /new，取 authenticity_token
await cdp.send('Page.navigate', { url: 'https://github.com/new' })
await new Promise((r) => setTimeout(r, 4500))

const pageState = await evaluate(`(() => ({
  url: location.href,
  title: document.title,
  tokenInForm: (() => {
    const f = document.querySelector('form[action="https://github.com/new"]');
    const el = f ? f.querySelector('input[name="authenticity_token"]') : null;
    return el ? el.value : null;
  })(),
}))()`)
console.log('PAGE:', JSON.stringify(pageState))

// 2) 经典 POST /repositories（带 authenticity_token）
const tokenExpr = `(document.querySelector('form input[name="authenticity_token"]') || {}).value || ''`
const token = await evaluate(tokenExpr)
const name = 'dsh-repo-contract-test-' + Date.now().toString(36).slice(-6)
const body = new URLSearchParams({
  authenticity_token: token,
  'repository[name]': name,
  'repository[visibility]': 'private',
  'repository[auto_init]': '1',
})
const result = await evaluate(`(async () => {
  const r = await fetch('https://github.com/repositories', {
    method: 'POST',
    credentials: 'include',
    redirect: 'follow',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: ${JSON.stringify(body.toString())},
  });
  const text = await r.text();
  return { status: r.status, url: r.url, text: text.slice(0, 600) };
})()`)
console.log('CLASSIC POST RESULT:', JSON.stringify(result, null, 2))

cdp.close()
