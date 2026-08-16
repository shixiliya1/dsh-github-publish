// 调试：点击 gist 删除按钮后 dump 确认对话框（轮询式等待）。
// 用法：node debug-del-gist3.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-del-gist3.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const evaluate = (expression) => internals.evaluate(cdp, expression)

// 用插件的 navigateAndWait 轮询等待页面就绪
await cdp.send('Page.navigate', { url: 'https://gist.github.com/shixiliya1/465eec6538b731fb7265311eebcbb1dc' })
for (let i = 0; i < 40; i++) {
  const state = await evaluate('document.readyState').catch(() => 'loading')
  if (state === 'complete' || state === 'interactive') break
  await sleep(500)
}
await sleep(2000)
console.log('url:', await evaluate('location.href'))

const clicked = await evaluate(`(() => {
  const btn = Array.from(document.querySelectorAll('button')).find((b) => b.className.includes('Button--danger') && (b.textContent || '').includes('Delete'));
  if (btn) btn.click();
  return !!btn;
})()`)
console.log('clicked:', clicked)
await sleep(4000)

const dump = await evaluate(`(() => {
  const dialogs = Array.from(document.querySelectorAll('dialog')).filter((d) => d.open);
  return {
    dialogs: dialogs.map((dlg) => ({
      id: dlg.id,
      text: dlg.textContent.slice(0, 250),
      inputs: Array.from(dlg.querySelectorAll('input')).map((i) => ({ name: i.name, id: i.id })),
      btns: Array.from(dlg.querySelectorAll('button')).map((b) => ({ text: (b.textContent || '').trim().slice(0, 70), id: b.id, disabled: b.disabled })),
    })),
    bodySnippet: document.body ? document.body.innerText.slice(0, 100) : null,
  };
})()`)
console.log('GIST DELETE DIALOG:', JSON.stringify(dump, null, 2))

cdp.close()
