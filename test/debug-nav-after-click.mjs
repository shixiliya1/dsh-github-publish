// 调试：点击最终删除按钮后的导航序列跟踪。
// 用法：node debug-nav-after-click.mjs
import { internals } from '../lib/index.js'

const port = 9222
const OWNER = 'shixiliya1'
const REPO = 'dsh-publish-test-repo'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
const cdp = new internals.CdpConnection(target.webSocketDebuggerUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.enable')
cdp.on('Page.javascriptDialogOpening', () => cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}))

await cdp.send('Page.navigate', { url: `https://github.com/${OWNER}/${REPO}/settings` })
for (let i = 0; i < 40; i++) {
  const state = await evaluate('document.readyState').catch(() => 'loading')
  if (state === 'complete' || state === 'interactive') break
  await sleep(500)
}
await sleep(1500)
await evaluate(`(() => { const b = document.querySelector('#dialog-show-repo-delete-menu-dialog'); if (b) b.click(); return !!b; })()`)
await sleep(1500)
for (let s = 0; s < 2; s++) {
  await evaluate(`(() => {
    const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
    const btn = dlg && dlg.querySelector('#repo-delete-proceed-button');
    if (btn && !btn.disabled) btn.click();
    return true;
  })()`)
  await sleep(1500)
}
await evaluate(`(() => {
  const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
  const input = dlg.querySelector('#verification_field');
  input.focus();
  return true;
})()`)
await sleep(500)
await cdp.send('Input.insertText', { text: `${OWNER}/${REPO}` })
let enabled = false
for (let i = 0; i < 20; i++) {
  enabled = await evaluate(`(() => {
    const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
    const btn = dlg && dlg.querySelector('#repo-delete-proceed-button');
    return btn ? !btn.disabled : false;
  })()`)
  if (enabled) break
  await sleep(500)
}
console.log('enabled:', enabled)
await evaluate(`(() => {
  const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
  dlg.querySelector('#repo-delete-proceed-button').click();
  return true;
})()`)

// 跟踪导航序列 30 秒
const navLog = []
for (let i = 0; i < 60; i++) {
  await sleep(500)
  const u = await evaluate('location.href').catch(() => 'ERR')
  const last = navLog[navLog.length - 1]
  if (last !== u) {
    navLog.push(u)
    console.log(`T+${((i + 1) * 0.5).toFixed(1)}s:`, u)
  }
  if (i > 40 && navLog.length >= 3 && navLog[navLog.length - 1] === navLog[navLog.length - 2]) break
}

// 最终检查仓库
const resp = await evaluate(`(async () => {
  const r = await fetch('https://github.com/${OWNER}/${REPO}', { credentials: 'include', redirect: 'follow' });
  const t = await r.text();
  return { status: r.status, notFound: t.includes('Page not found') };
})()`)
console.log('REPO CHECK:', JSON.stringify(resp))

try {
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`)
} catch { /* noop */ }
cdp.close()
