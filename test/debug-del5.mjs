// 调试：逐步推进删除确认流程直到出现输入框/最终删除按钮。
// 用法：node debug-del5.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-del5.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

await cdp.send('Page.navigate', { url: 'https://github.com/shixiliya1/dsh-publish-test-repo/settings' })
await sleep(5000)
await evaluate(`(() => { const btn = document.querySelector('#dialog-show-repo-delete-menu-dialog'); if (btn) btn.click(); return !!btn; })()`)
await sleep(2000)

for (let step = 1; step <= 4; step++) {
  const state = await evaluate(`(() => {
    const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open);
    if (!dlg) return { hasDialog: false };
    const proceed = dlg.querySelector('#repo-delete-proceed-button');
    const inputs = Array.from(dlg.querySelectorAll('input')).map((i) => ({ name: i.name, id: i.id, placeholder: i.placeholder }));
    const btns = Array.from(dlg.querySelectorAll('button')).map((b) => ({ text: (b.textContent || '').trim().slice(0, 70), id: b.id, disabled: b.disabled, cls: (b.className || '').toString().slice(0, 50) }));
    return { hasDialog: true, text: dlg.textContent.slice(0, 200), inputs, btns, hasProceed: !!proceed };
  })()`)
  console.log(`STEP${step}:`, JSON.stringify(state, null, 2))
  const proceedNow = state.hasDialog && state.hasProceed && !state.inputs.length
  if (!proceedNow) break
  await evaluate(`(() => { const btn = document.querySelector('#repo-delete-proceed-button'); if (btn) btn.click(); return !!btn; })()`)
  await sleep(2000)
}

cdp.close()
