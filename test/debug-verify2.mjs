// 调试：dump 删除对话框完整文本与校验提示。
// 用法：node debug-verify2.mjs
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
for (let step = 0; step < 2; step++) {
  await evaluate(`(() => {
    const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
    const btn = dlg && dlg.querySelector('#repo-delete-proceed-button');
    if (btn && !btn.disabled) btn.click();
    return true;
  })()`)
  await sleep(1500)
}

// 设置值（精确匹配）
await evaluate(`(() => {
  const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
  const input = dlg.querySelector('#verification_field');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, '${OWNER}/${REPO}');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
})()`)
await sleep(2000)

const dump = await evaluate(`(() => {
  const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
  if (!dlg) return { hasDialog: false };
  const input = dlg.querySelector('#verification_field');
  const btn = dlg.querySelector('#repo-delete-proceed-button');
  return {
    fullText: dlg.textContent.replace(/\s+/g, ' ').trim().slice(0, 600),
    inputValue: input ? input.value : null,
    btnDisabled: btn ? btn.disabled : null,
    errorEls: Array.from(dlg.querySelectorAll('[class*="error"], [class*="Error"], [role="alert"]')).map((e) => e.textContent.trim().slice(0, 100)),
    inputAttr: input ? { placeholder: input.placeholder, ariaLabel: input.getAttribute('aria-label'), autocapitalize: input.autocapitalize } : null,
  };
})()`)
console.log('DUMP:', JSON.stringify(dump, null, 2))

try {
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`)
} catch { /* noop */ }
cdp.close()
