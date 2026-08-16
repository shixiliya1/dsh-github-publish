// 调试：点击最终删除按钮后 dump /settings/delete 页面内容。
// 用法：node debug-delete-page2.mjs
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
for (let i = 0; i < 20; i++) {
  const en = await evaluate(`(() => {
    const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
    const btn = dlg && dlg.querySelector('#repo-delete-proceed-button');
    return btn ? !btn.disabled : false;
  })()`)
  if (en) break
  await sleep(500)
}
await evaluate(`(() => {
  const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
  dlg.querySelector('#repo-delete-proceed-button').click();
  return true;
})()`)
await sleep(4000)

const dump = await evaluate(`(() => ({
  url: location.href,
  title: document.title,
  text: document.body.innerText.slice(0, 800),
  buttons: Array.from(document.querySelectorAll('button, a')).filter((b) => /delete|confirm|proceed/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || ''))).map((b) => ({ tag: b.tagName, text: (b.textContent || '').trim().slice(0, 70), id: b.id, cls: (b.className || '').toString().slice(0, 60) })),
}))()`)
console.log('AFTER CLICK PAGE:', JSON.stringify(dump, null, 2))

try {
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`)
} catch { /* noop */ }
cdp.close()
