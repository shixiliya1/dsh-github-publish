// 调试：处理原生 confirm 的 gist 删除流程 dump。
// 用法：node debug-del-gist4.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-del-gist4.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const evaluate = (expression) => internals.evaluate(cdp, expression)

// 自动接受原生 JS 对话框（confirm）—— 需要先 Page.enable 才能收到事件
await cdp.send('Page.enable')
cdp.on('Page.javascriptDialogOpening', (params) => {
  console.log('JS DIALOG:', params.message)
  cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {})
})

await cdp.send('Page.navigate', { url: 'https://gist.github.com/shixiliya1/465eec6538b731fb7265311eebcbb1dc' })
for (let i = 0; i < 40; i++) {
  const state = await evaluate('document.readyState').catch(() => 'loading')
  if (state === 'complete' || state === 'interactive') break
  await sleep(500)
}
await sleep(2000)

// 异步点击，避免 confirm 阻塞 evaluate 返回
const scheduled = await evaluate(`(() => {
  setTimeout(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => b.className.includes('Button--danger') && (b.textContent || '').includes('Delete'));
    if (btn) btn.click();
  }, 0);
  return true;
})()`)
console.log('scheduled:', scheduled)
await sleep(5000)

const dump = await evaluate(`(() => {
  const dialogs = Array.from(document.querySelectorAll('dialog')).filter((d) => d.open);
  return {
    dialogs: dialogs.map((dlg) => ({
      id: dlg.id,
      text: dlg.textContent.slice(0, 250),
      inputs: Array.from(dlg.querySelectorAll('input')).map((i) => ({ name: i.name, id: i.id })),
      btns: Array.from(dlg.querySelectorAll('button')).map((b) => ({ text: (b.textContent || '').trim().slice(0, 70), id: b.id, disabled: b.disabled })),
    })),
    url: location.href,
  };
})()`)
console.log('GIST DELETE DIALOG:', JSON.stringify(dump, null, 2))

cdp.close()
