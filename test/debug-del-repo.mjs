// 调试：dump 删除仓库确认对话框的 DOM 结构。
// 用法：node debug-del-repo.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-del-repo.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

await cdp.send('Page.navigate', { url: 'https://github.com/shixiliya1/dsh-publish-test-repo/settings' })
await sleep(5000)

// 找 Delete this repository 按钮
const found = await evaluate(`(() => {
  const btns = Array.from(document.querySelectorAll('button, summary, a')).filter((b) =>
    (b.textContent || '').includes('Delete this repository')
  );
  return btns.map((b) => ({ tag: b.tagName, id: b.id, cls: (b.className || '').toString().slice(0, 60), text: (b.textContent || '').trim().slice(0, 60) }));
})()`)
console.log('DELETE BUTTONS:', JSON.stringify(found))

if (found.length > 0) {
  // 点击
  await evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll('button, summary, a')).find((b) =>
      (b.textContent || '').includes('Delete this repository')
    );
    if (btn) btn.click();
    return true;
  })()`)
  await sleep(4000)
  // 菜单已打开：找菜单里的 Delete 项并点击
  const menuItem = await evaluate(`(() => {
    const items = Array.from(document.querySelectorAll('[role="menuitem"], [role="menuitemradio"], li a, li button')).filter((b) =>
      (b.textContent || '').includes('Delete this repository')
    );
    return items.map((b) => ({ tag: b.tagName, cls: (b.className || '').toString().slice(0, 50), text: (b.textContent || '').trim().slice(0, 50) }));
  })()`)
  console.log('MENU ITEMS:', JSON.stringify(menuItem))
  await evaluate(`(() => {
    const item = Array.from(document.querySelectorAll('[role="menuitem"], [role="menuitemradio"], li a, li button')).find((b) =>
      (b.textContent || '').includes('Delete this repository')
    );
    if (item) item.click();
    return !!item;
  })()`)
  await sleep(4000)
  // dump 真正的确认对话框
  const dlg = await evaluate(`(() => {
    const dlg = document.querySelector('[role="dialog"], dialog, .Box-overlay, [data-testid*="dialog"]');
    if (!dlg) return { hasDialog: false };
    const inputs = Array.from(dlg.querySelectorAll('input')).map((i) => ({ name: i.name, id: i.id, placeholder: i.placeholder, cls: (i.className || '').toString().slice(0, 50) }));
    const btns = Array.from(dlg.querySelectorAll('button')).map((b) => ({ text: (b.textContent || '').trim().slice(0, 70), cls: (b.className || '').toString().slice(0, 50), disabled: b.disabled }));
    return { hasDialog: true, text: dlg.textContent.slice(0, 250), inputs, btns };
  })()`)
  console.log('CONFIRM DIALOG:', JSON.stringify(dlg, null, 2))
}

cdp.close()
