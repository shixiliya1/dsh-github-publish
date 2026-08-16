// 调试：打开删除菜单后全面 dump 浮层结构（含可见性判断）。
// 用法：node debug-del2.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-del2.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

await cdp.send('Page.navigate', { url: 'https://github.com/shixiliya1/dsh-publish-test-repo/settings' })
await sleep(5000)

// 点击 Delete this repository 按钮
await evaluate(`(() => {
  const btn = document.querySelector('#dialog-show-repo-delete-menu-dialog');
  if (btn) btn.click();
  return !!btn;
})()`)
await sleep(2500)

// 全面 dump：所有 dialog/overlay/menu + 可见性
const dump = await evaluate(`(() => {
  const all = Array.from(document.querySelectorAll('[role="dialog"], [role="menu"], [role="menuitem"], .Overlay, [data-testid*="dialog"], dialog, .js-delete-repo, [data-turbo-frame]'));
  return all.map((el) => {
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      tag: el.tagName,
      role: el.getAttribute('role'),
      id: el.id,
      cls: (el.className || '').toString().slice(0, 70),
      visible: rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden',
      text: (el.textContent || '').trim().slice(0, 80),
    };
  }).filter((x) => x.visible || x.role === 'menuitem');
})()`)
console.log('DUMP:', JSON.stringify(dump, null, 2))

cdp.close()
