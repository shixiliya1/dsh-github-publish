// 调试：新建 target 处理 gist 删除（先 Page.enable + 监听 dialog，再异步点击）。
// 用法：node debug-del-gist5.mjs
import { internals } from '../lib/index.js'

const port = 9222
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
const cdp = new internals.CdpConnection(target.webSocketDebuggerUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.enable')
cdp.on('Page.javascriptDialogOpening', (params) => {
  console.log('JS DIALOG:', JSON.stringify(params.message))
  cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch((e) => console.log('handle err', e.message))
})

await cdp.send('Page.navigate', { url: 'https://gist.github.com/shixiliya1/465eec6538b731fb7265311eebcbb1dc' })
for (let i = 0; i < 40; i++) {
  const state = await evaluate('document.readyState').catch(() => 'loading')
  if (state === 'complete' || state === 'interactive') break
  await sleep(500)
}
await sleep(2000)
console.log('url:', await evaluate('location.href'))

// 异步点击 Delete（confirm 由事件监听自动 accept）
await evaluate(`(() => {
  setTimeout(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => b.className.includes('Button--danger') && (b.textContent || '').includes('Delete'));
    if (btn) btn.click();
  }, 0);
  return true;
})()`)
await sleep(6000)

const dump = await evaluate(`(() => {
  const dialogs = Array.from(document.querySelectorAll('dialog')).filter((d) => d.open);
  return {
    url: location.href,
    dialogs: dialogs.map((dlg) => ({
      id: dlg.id,
      text: dlg.textContent.slice(0, 250),
      inputs: Array.from(dlg.querySelectorAll('input')).map((i) => ({ name: i.name, id: i.id })),
      btns: Array.from(dlg.querySelectorAll('button')).map((b) => ({ text: (b.textContent || '').trim().slice(0, 70), id: b.id, disabled: b.disabled })),
    })),
  };
})()`)
console.log('GIST DELETE DIALOG:', JSON.stringify(dump, null, 2))

try {
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`)
} catch { /* noop */ }
cdp.close()
