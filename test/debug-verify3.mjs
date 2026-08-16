// 调试：纯 CDP Input.insertText 键入验证文本，检查按钮是否启用。
// 用法：node debug-verify3.mjs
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

// 聚焦输入框
await evaluate(`(() => {
  const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
  const input = dlg.querySelector('#verification_field');
  input.focus();
  return true;
})()`)
await sleep(500)
// 纯 CDP 输入（真实键击管线）
await cdp.send('Input.insertText', { text: `${OWNER}/${REPO}` })
await sleep(2500)

const state = await evaluate(`(() => {
  const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
  const input = dlg ? dlg.querySelector('#verification_field') : null;
  const btn = dlg ? dlg.querySelector('#repo-delete-proceed-button') : null;
  return {
    inputValue: input ? input.value : null,
    btnDisabled: btn ? btn.disabled : null,
    promptText: dlg ? dlg.textContent.replace(/\s+/g, ' ').match(/To confirm[^"]*"([^"]*)"/) : null,
  };
})()`)
console.log('STATE:', JSON.stringify(state, null, 2))

// 若按钮已启用，点击删除（验证完整流程）
if (state.btnDisabled === false) {
  await evaluate(`(() => {
    const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
    const btn = dlg.querySelector('#repo-delete-proceed-button');
    btn.click();
    return true;
  })()`)
  await sleep(6000)
  const url = await evaluate('location.href').catch(() => '')
  console.log('AFTER CLICK URL:', url)
}

try {
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`)
} catch { /* noop */ }
cdp.close()
