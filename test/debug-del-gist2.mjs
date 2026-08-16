// 调试：点击 gist 删除按钮后 dump 确认对话框。
// 用法：node debug-del-gist2.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-del-gist2.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

await cdp.send('Page.navigate', { url: 'https://gist.github.com/shixiliya1/465eec6538b731fb7265311eebcbb1dc' })
await sleep(8000)
await evaluate(`(() => {
  const btn = Array.from(document.querySelectorAll('button')).find((b) => b.className.includes('Button--danger') && (b.textContent || '').includes('Delete'));
  if (btn) btn.click();
  return !!btn;
})()`)
await sleep(4000)

const dump = await evaluate(`(() => {
  const dialogs = Array.from(document.querySelectorAll('dialog')).filter((d) => d.open);
  if (dialogs.length === 0) {
    // 非 dialog 浮层
    const overlays = Array.from(document.querySelectorAll('[role="dialog"], .Overlay, [data-testid*="dialog"]')).filter((el) => el.getBoundingClientRect().width > 0);
    return { dialogs: [], overlays: overlays.map((o) => ({ id: o.id, cls: (o.className || '').toString().slice(0, 60), text: (o.textContent || '').trim().slice(0, 200) })) };
  }
  return {
    dialogs: dialogs.map((dlg) => ({
      id: dlg.id,
      text: dlg.textContent.slice(0, 250),
      inputs: Array.from(dlg.querySelectorAll('input')).map((i) => ({ name: i.name, id: i.id })),
      btns: Array.from(dlg.querySelectorAll('button')).map((b) => ({ text: (b.textContent || '').trim().slice(0, 70), id: b.id, disabled: b.disabled, cls: (b.className || '').toString().slice(0, 50) })),
    })),
  };
})()`)
console.log('GIST DELETE DIALOG:', JSON.stringify(dump, null, 2))

cdp.close()
