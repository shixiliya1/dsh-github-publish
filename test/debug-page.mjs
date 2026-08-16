// 调试：连接指定 CDP 页面，dump 页面 DOM 里与登录状态相关的信息。
// 用法：node debug-page.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-page.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()

const expr = `(() => {
  const out = {};
  out.url = location.href;
  out.ready = document.readyState;
  out.hasDataLogin = !!document.querySelector('a[data-login]');
  const candidates = [];
  for (const a of document.querySelectorAll('a[href*="shixiliya1"], a[data-login], a[data-hovercard-type="user"]')) {
    candidates.push(a.outerHTML.slice(0, 220));
  }
  out.anchorCandidates = candidates.slice(0, 6);
  out.metaUserLogin = (() => {
    const m = document.querySelector('meta[name="user-login"]');
    return m ? m.getAttribute('content') : null;
  })();
  out.cookieNames = document.cookie.split(';').map((s) => s.trim().split('=')[0]).filter(Boolean).slice(0, 20);
  out.bodySnippet = document.body ? document.body.innerText.slice(0, 160) : null;
  return out;
})()`

try {
  const value = await internals.evaluate(cdp, expr)
  console.log(JSON.stringify(value, null, 2))
} catch (error) {
  console.error('EVAL ERROR:', error.message)
}
cdp.close()
