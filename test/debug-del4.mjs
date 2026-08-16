// 调试：点击 repo-delete-proceed-button 后 dump 最终确认对话框。
// 用法：node debug-del4.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-del4.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

await cdp.send('Page.navigate', { url: 'https://github.com/shixiliya1/dsh-publish-test-repo/settings' })
await sleep(5000)
await evaluate(`(() => { const btn = document.querySelector('#dialog-show-repo-delete-menu-dialog'); if (btn) btn.click(); return !!btn; })()`)
await sleep(2500)
await evaluate(`(() => { const btn = document.querySelector('#repo-delete-proceed-button'); if (btn) btn.click(); return !!btn; })()`)
await sleep(3000)

const dump = await evaluate(`(() => {
  const dialogs = Array.from(document.querySelectorAll('dialog')).filter((d) => d.open);
  return dialogs.map((dlg) => {
    const inputs = Array.from(dlg.querySelectorAll('input')).map((i) => ({ name: i.name, id: i.id, placeholder: i.placeholder, cls: (i.className || '').toString().slice(0, 50) }));
    const btns = Array.from(dlg.querySelectorAll('button')).map((b) => ({ text: (b.textContent || '').trim().slice(0, 80), cls: (b.className || '').toString().slice(0, 60), disabled: b.disabled, id: b.id }));
    return { id: dlg.id, text: dlg.textContent.slice(0, 250), inputs, btns };
  });
})()`)
console.log('FINAL DIALOGS:', JSON.stringify(dump, null, 2))

cdp.close()
