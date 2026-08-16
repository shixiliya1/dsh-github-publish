// 调试：dump repo-delete-menu-dialog 内部结构。
// 用法：node debug-del3.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-del3.mjs <webSocketDebuggerUrl>')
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

const dump = await evaluate(`(() => {
  const dlg = document.querySelector('#repo-delete-menu-dialog');
  if (!dlg || !dlg.open) return { hasDialog: false };
  const inputs = Array.from(dlg.querySelectorAll('input')).map((i) => ({ name: i.name, id: i.id, placeholder: i.placeholder, cls: (i.className || '').toString().slice(0, 50) }));
  const btns = Array.from(dlg.querySelectorAll('button')).map((b) => ({ text: (b.textContent || '').trim().slice(0, 80), cls: (b.className || '').toString().slice(0, 60), disabled: b.disabled, id: b.id }));
  const links = Array.from(dlg.querySelectorAll('a')).map((a) => ({ text: (a.textContent || '').trim().slice(0, 60), href: a.href }));
  return { hasDialog: true, text: dlg.textContent.slice(0, 300), inputs, btns, links };
})()`)
console.log('DELETE DIALOG:', JSON.stringify(dump, null, 2))

cdp.close()
