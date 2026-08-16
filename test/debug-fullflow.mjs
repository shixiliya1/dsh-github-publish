// 调试：完整复现插件 repo 创建流程，逐步打印状态。
// 用法：node debug-fullflow.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-fullflow.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const alerts = () => evaluate(`Array.from(document.querySelectorAll('[role="alert"]')).map((a) => a.textContent.trim().slice(0, 100))`).catch(() => [])

// 1) 模拟 connect 的导航
await cdp.send('Page.navigate', { url: 'https://github.com/' })
await new Promise((r) => setTimeout(r, 4000))
console.log('STEP1 github.com:', JSON.stringify(await alerts()))

// 2) 导航到 /new
await cdp.send('Page.navigate', { url: 'https://github.com/new' })
await new Promise((r) => setTimeout(r, 4000))
console.log('STEP2 /new loaded:', JSON.stringify(await alerts()))
console.log('STEP2 nameInput:', await evaluate(`!!document.querySelector('#repository-name-input')`))

// 3) 填表
await evaluate(internals.setInputExpression ? '' : '')
// 直接用插件的 setInputExpression？internals 没导出，这里内联
const setInput = (selector, value) => evaluate(`(() => {
  const el = document.querySelector(${JSON.stringify(selector)});
  if (!el) return false;
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
  setter.call(el, ${JSON.stringify(value)});
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
})()`)
console.log('STEP3 fill name:', await setInput('#repository-name-input', 'dsh-flow-debug-' + Date.now().toString(36).slice(-5)))
console.log('STEP3 fill desc:', await setInput('input[name="Description"]', 'flow debug'))

// 4) 可见性 Private
await evaluate(`(() => { const b = document.querySelector('#visibility-anchor-button'); if (b) b.click(); return true; })()`)
await new Promise((r) => setTimeout(r, 1200))
const picked = await evaluate(`(() => {
  for (const it of document.querySelectorAll('[role="menuitemradio"]')) {
    if ((it.textContent || '').trim().toLowerCase().startsWith('private')) { it.click(); return true; }
  }
  return false;
})()`)
console.log('STEP4 picked private:', picked)
await new Promise((r) => setTimeout(r, 800))

// 5) README toggle
await evaluate(`(() => { const t = document.querySelector('button[class*="ToggleSwitch"]'); if (t) t.click(); return true; })()`)
await new Promise((r) => setTimeout(r, 800))
console.log('STEP5 toggle pressed:', await evaluate(`(() => { const t = document.querySelector('button[class*="ToggleSwitch"]'); return t ? t.getAttribute('aria-pressed') : null; })()`))

// 6) 提交
const submitted = await evaluate(`(() => {
  const btn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) => (b.textContent || '').includes('Create repository'));
  if (!btn) return false;
  btn.click();
  return true;
})()`)
console.log('STEP6 submitted:', submitted)
await new Promise((r) => setTimeout(r, 3000))
console.log('STEP6+3s url:', await evaluate('location.href'))
console.log('STEP6+3s alerts:', JSON.stringify(await alerts()))
await new Promise((r) => setTimeout(r, 5000))
console.log('STEP6+8s url:', await evaluate('location.href'))
console.log('STEP6+8s alerts:', JSON.stringify(await alerts()))

cdp.close()
