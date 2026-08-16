// 调试：分析 /new 页面会话横幅的触发状态。
// 用法：node debug-banner.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-banner.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.navigate', { url: 'https://github.com/' })
await new Promise((r) => setTimeout(r, 5000))

const state = await evaluate(`(() => {
  const out = {};
  out.url = location.href;
  out.alerts = Array.from(document.querySelectorAll('[role="alert"]')).map((a) => a.textContent.trim().slice(0, 80));
  out.hasBannerText = document.body.innerText.includes('You signed in with another tab');
  out.sessionKeys = Object.keys(sessionStorage).slice(0, 10);
  out.localKeys = Object.keys(localStorage).slice(0, 10);
  const sess = sessionStorage.getItem('_gh_sess') || sessionStorage.getItem('gh_sess');
  out.sessToken = sess ? sess.slice(0, 20) + '...' : null;
  out.cookieGhSess = (document.cookie.split(';').map(s => s.trim()).find(s => s.startsWith('_gh_sess=')) || '').slice(0, 40) || null;
  out.metaUser = (document.querySelector('meta[name="user-login"]') || {}).content || null;
  return out;
})()`)
console.log('BANNER STATE:', JSON.stringify(state, null, 2))

cdp.close()
