// 调试：dump gist.github.com 新建 gist 页面的表单结构（真实选择器），并模拟真实 UI 提交、抓取网络请求。
// 用法：node debug-gist-form.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-gist-form.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

// 导航到新建 gist 页面
await cdp.send('Page.navigate', { url: 'https://gist.github.com/' })
await new Promise((r) => setTimeout(r, 4500))

// dump 表单结构
const structure = await evaluate(`(() => {
  const forms = Array.from(document.querySelectorAll('form')).map((f) => ({
    action: f.action,
    id: f.id,
    className: f.className,
    method: f.method,
  }));
  const inputs = Array.from(document.querySelectorAll('form input, form textarea, form button')).map((el) => ({
    tag: el.tagName,
    type: el.type || null,
    name: el.name || null,
    id: el.id || null,
    cls: (el.className || '').toString().slice(0, 60),
    placeholder: el.placeholder || null,
    value: el.value ? el.value.slice(0, 40) : null,
    text: el.textContent ? el.textContent.trim().slice(0, 40) : null,
  }));
  return { forms, inputs };
})()`)
console.log('FORM STRUCTURE:', JSON.stringify(structure, null, 2))

cdp.close()
