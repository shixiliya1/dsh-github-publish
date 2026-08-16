// 调试：dump github.com/new 页面的所有表单与关键按钮。
// 用法：node debug-repo-all.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-repo-all.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

const structure = await evaluate(`(() => {
  const forms = Array.from(document.querySelectorAll('form')).map((f) => ({
    action: f.action,
    id: f.id,
    cls: (f.className || '').toString().slice(0, 80),
  }));
  const inputs = Array.from(document.querySelectorAll('form input, form textarea, form select, form button')).map((el) => ({
    tag: el.tagName,
    type: el.type || null,
    name: el.name || null,
    id: el.id || null,
    cls: (el.className || '').toString().slice(0, 50),
    placeholder: el.placeholder || null,
    value: el.value ? el.value.slice(0, 30) : null,
    text: el.textContent ? el.textContent.trim().slice(0, 30) : null,
  }));
  // 可能的 React 输入框（不在 form 里）
  const keyInputs = Array.from(document.querySelectorAll('input[aria-label*="Repository"], input[placeholder*="repository"], input[data-testid*="repo"], input[name*="repository"]')).map((el) => ({
    name: el.name || null,
    id: el.id || null,
    cls: (el.className || '').toString().slice(0, 50),
    placeholder: el.placeholder || null,
    aria: el.getAttribute('aria-label'),
  }));
  return { url: location.href, forms, inputs, keyInputs };
})()`)
console.log('REPO ALL:', JSON.stringify(structure, null, 2))

cdp.close()
