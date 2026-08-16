// 调试：删除仓库确认框的 verification_field 输入与按钮启用条件。
// 用法：node debug-verify-input.mjs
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

// 用多种方式设置输入值，逐步检查按钮状态
const results = []
const check = async (label) => {
  const s = await evaluate(`(() => {
    const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
    const input = dlg ? dlg.querySelector('#verification_field') : null;
    const btn = dlg ? dlg.querySelector('#repo-delete-proceed-button') : null;
    return { hasInput: !!input, inputValue: input ? input.value : null, btnDisabled: btn ? btn.disabled : null, btnText: btn ? btn.textContent.trim().slice(0, 40) : null };
  })()`)
  results.push({ label, ...s })
}

await check('初始')

// 方法1：直接赋值 + input/change
await evaluate(`(() => {
  const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
  const input = dlg.querySelector('#verification_field');
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, '${OWNER}/${REPO}');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  input.dispatchEvent(new Event('blur', { bubbles: true }));
  return input.value;
})()`)
await sleep(1500)
await check('方法1 原生setter+input+change+blur')

// 方法2：模拟键盘输入（insertText）——用 CDP Input.insertText 需要 focus
await evaluate(`(() => {
  const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
  const input = dlg.querySelector('#verification_field');
  input.focus();
  return true;
})()`)
await cdp.send('Input.insertText', { text: `${OWNER}/${REPO}` })
await sleep(1500)
await check('方法2 CDP insertText')

console.log(JSON.stringify(results, null, 2))

try {
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`)
} catch { /* noop */ }
cdp.close()
