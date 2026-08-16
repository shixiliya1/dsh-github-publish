// 调试：点击 README toggle 后 dump 状态变化。
// 用法：node debug-toggle3.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-toggle3.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.navigate', { url: 'https://github.com/new' })
await new Promise((r) => setTimeout(r, 4500))

const before = await evaluate(`(() => {
  const t = document.querySelector('button[class*="ToggleSwitch"]');
  return {
    found: !!t,
    attrs: t ? { ariaChecked: t.getAttribute('aria-checked'), ariaPressed: t.getAttribute('aria-pressed'), ariaLabel: t.getAttribute('aria-label') } : null,
    rowText: t ? t.closest('.controlBoxContainer').textContent.trim().slice(0, 80) : null,
  };
})()`)
console.log('BEFORE:', JSON.stringify(before))

await evaluate(`(() => {
  const t = document.querySelector('button[class*="ToggleSwitch"]');
  if (t) t.click();
  return true;
})()`)
await new Promise((r) => setTimeout(r, 1200))

const after = await evaluate(`(() => {
  const t = document.querySelector('button[class*="ToggleSwitch"]');
  return {
    attrs: t ? { ariaChecked: t.getAttribute('aria-checked'), ariaPressed: t.getAttribute('aria-pressed'), ariaLabel: t.getAttribute('aria-label') } : null,
    rowText: t ? t.closest('.controlBoxContainer').textContent.trim().slice(0, 80) : null,
    switchHtml: t ? t.parentElement.innerHTML.slice(0, 300) : null,
  };
})()`)
console.log('AFTER:', JSON.stringify(after, null, 2))

cdp.close()
