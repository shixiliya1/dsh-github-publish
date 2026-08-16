// 调试：打开仓库创建页的可见性下拉，dump 菜单 DOM 结构。
// 用法：node debug-visibility.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-visibility.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.navigate', { url: 'https://github.com/new' })
await new Promise((r) => setTimeout(r, 4500))

// 点击可见性按钮
await evaluate(`(() => {
  const b = document.querySelector('#visibility-anchor-button');
  if (!b) return false;
  b.click();
  return true;
})()`)
await new Promise((r) => setTimeout(r, 1500))

// dump 所有含 role 的元素与可见菜单
const structure = await evaluate(`(() => {
  const roles = Array.from(document.querySelectorAll('[role]')).map((el) => ({
    role: el.getAttribute('role'),
    cls: (el.className || '').toString().slice(0, 60),
    text: (el.textContent || '').trim().slice(0, 60),
    ariaChecked: el.getAttribute('aria-checked'),
    ariaSelected: el.getAttribute('aria-selected'),
    visible: !!(el.offsetParent || el.getClientRects().length),
  }));
  const menus = Array.from(document.querySelectorAll('[data-menu-trigger], [role="menu"], [data-testid*="menu"], .prc-Overlay, [data-portal-root] [role]')).map((el) => ({
    tag: el.tagName,
    role: el.getAttribute('role'),
    cls: (el.className || '').toString().slice(0, 80),
    text: (el.textContent || '').trim().slice(0, 120),
  }));
  return { roles: roles.slice(0, 40), menus: menus.slice(0, 10) };
})()`)
console.log('VISIBILITY DOM:', JSON.stringify(structure, null, 2))

cdp.close()
