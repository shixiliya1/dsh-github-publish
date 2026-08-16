// 调试：dump github.com/new 仓库创建页面的表单结构。
// 用法：node debug-repo-form.mjs <webSocketDebuggerUrl>
import { internals } from '../lib/index.js'

const wsUrl = process.argv[2]
if (!wsUrl) {
  console.error('usage: node debug-repo-form.mjs <webSocketDebuggerUrl>')
  process.exit(1)
}

const cdp = new internals.CdpConnection(wsUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.navigate', { url: 'https://github.com/new' })
await new Promise((r) => setTimeout(r, 4500))

const structure = await evaluate(`(() => {
  const form = document.querySelector('form#new_repository') || document.querySelector('form.js-new-repo-form');
  if (!form) {
    return { url: location.href, hasForm: false, title: document.title };
  }
  const fields = Array.from(form.querySelectorAll('input, textarea, select, button')).map((el) => ({
    tag: el.tagName,
    type: el.type || null,
    name: el.name || null,
    id: el.id || null,
    cls: (el.className || '').toString().slice(0, 60),
    placeholder: el.placeholder || null,
    value: el.value ? el.value.slice(0, 40) : null,
    checked: el.checked === undefined ? null : el.checked,
    text: el.textContent ? el.textContent.trim().slice(0, 30) : null,
  }));
  return { url: location.href, hasForm: true, action: form.action, fields };
})()`)
console.log('REPO FORM:', JSON.stringify(structure, null, 2))

cdp.close()
