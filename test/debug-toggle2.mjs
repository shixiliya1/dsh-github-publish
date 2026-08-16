// 调试：dump 新建仓库页 toggle 的父链与周围文本。
// 用法：node debug-toggle2.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-toggle2.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.navigate', { url: 'https://github.com/new' })
await new Promise((r) => setTimeout(r, 4500))

const structure = await evaluate(`(() => {
  const toggle = document.querySelector('button[class*="ToggleSwitch"]');
  if (!toggle) return { found: false };
  const chain = [];
  let el = toggle;
  for (let i = 0; i < 6 && el; i++) {
    chain.push({
      tag: el.tagName,
      cls: (el.className || '').toString().slice(0, 70),
      text: (el.textContent || '').trim().slice(0, 120),
    });
    el = el.parentElement;
  }
  // 页面中所有 checkbox 及标签
  const checks = Array.from(document.querySelectorAll('input[type="checkbox"]')).map((c) => ({
    name: c.name, id: c.id, checked: c.checked,
    label: (document.querySelector('label[for="' + c.id + '"]') || {}).textContent || null,
    cls: (c.className || '').toString().slice(0, 50),
  }));
  return { found: true, chain, checks };
})()`)
console.log('TOGGLE2 DOM:', JSON.stringify(structure, null, 2))

cdp.close()
