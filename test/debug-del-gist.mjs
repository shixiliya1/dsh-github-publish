// 调试：dump gist 页面的删除按钮/流程。
// 用法：node debug-del-gist.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-del-gist.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

await cdp.send('Page.navigate', { url: 'https://gist.github.com/shixiliya1/465eec6538b731fb7265311eebcbb1dc' })
await sleep(5000)

const dump = await evaluate(`(() => {
  const candidates = Array.from(document.querySelectorAll('button, summary, a, [role="menuitem"]')).filter((b) => {
    const t = (b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '');
    return /delete/i.test(t);
  });
  return candidates.map((b) => ({ tag: b.tagName, id: b.id, cls: (b.className || '').toString().slice(0, 60), text: (b.textContent || '').trim().slice(0, 50), aria: b.getAttribute('aria-label') }));
})()`)
console.log('GIST DELETE CANDIDATES:', JSON.stringify(dump, null, 2))

cdp.close()
