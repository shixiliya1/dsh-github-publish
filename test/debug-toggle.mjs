// 调试：dump 新建仓库页 README toggle（ToggleSwitch）结构。
// 用法：node debug-toggle.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-toggle.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.navigate', { url: 'https://github.com/new' })
await new Promise((r) => setTimeout(r, 4500))

const structure = await evaluate(`(() => {
  const out = [];
  // 找包含 "Add a README" 文本的标签/文本节点附近的元素
  const labels = Array.from(document.querySelectorAll('label, span, div, p, h2, h3')).filter((el) =>
    el.textContent && el.textContent.trim().startsWith('Add a README')
  );
  for (const el of labels.slice(0, 3)) {
    const parent = el.closest('label, .form-checkbox, [class*="ToggleSwitch"], li, div');
    out.push({
      tag: el.tagName,
      text: el.textContent.trim().slice(0, 60),
      parentCls: parent ? (parent.className || '').toString().slice(0, 90) : null,
      parentHtml: parent ? parent.innerHTML.slice(0, 400) : null,
    });
  }
  // 所有 ToggleSwitch 按钮
  const toggles = Array.from(document.querySelectorAll('button[class*="ToggleSwitch"], [role="switch"]')).map((el) => ({
    cls: (el.className || '').toString().slice(0, 80),
    ariaChecked: el.getAttribute('aria-checked'),
    ariaLabel: el.getAttribute('aria-label'),
    id: el.id,
  }));
  return { labels: out, toggles };
})()`)
console.log('TOGGLE DOM:', JSON.stringify(structure, null, 2))

cdp.close()
