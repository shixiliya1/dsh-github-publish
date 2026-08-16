// 调试：精确复刻插件时间线（新建标签页 + 快速导航 + 立即填表），轮询 alert 出现时机。
// 用法：node debug-timeline.mjs
import { internals } from '../lib/index.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 1) 新建标签页（与插件 connectBrowser 相同）
const target = await (await fetch('http://127.0.0.1:9222/json/new?about:blank', { method: 'PUT' })).json()
console.log('target created:', target.id)

const cdp = new internals.CdpConnection(target.webSocketDebuggerUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

// 2) 导航 github.com（同 connectBrowser，等 readyState complete 即继续）
await cdp.send('Page.navigate', { url: 'https://github.com/' })
for (let i = 0; i < 40; i++) {
  const state = await evaluate('document.readyState').catch(() => 'loading')
  if (state === 'complete' || state === 'interactive') break
  await sleep(300)
}
console.log('STEP1 github.com ready')

// 3) 导航 /new（同 createRepoViaUi）
await cdp.send('Page.navigate', { url: 'https://github.com/new' })
for (let i = 0; i < 40; i++) {
  const state = await evaluate('document.readyState').catch(() => 'loading')
  if (state === 'complete' || state === 'interactive') break
  await sleep(300)
}
console.log('STEP2 /new ready, alerts:', JSON.stringify(await evaluate(`Array.from(document.querySelectorAll('[role="alert"]')).map((a) => a.textContent.trim().slice(0, 80))`)))

// 4) 立即填表（插件无额外等待）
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
const name = 'dsh-timeline-debug-' + Date.now().toString(36).slice(-5)
console.log('STEP3 fill name:', await setInput('#repository-name-input', name))
console.log('STEP3 name value now:', await evaluate(`document.querySelector('#repository-name-input').value`))

// 5) 可见性
await evaluate(`(() => { const b = document.querySelector('#visibility-anchor-button'); if (b) b.click(); return true; })()`)
await sleep(1200)
console.log('STEP4 picked:', await evaluate(`(() => {
  for (const it of document.querySelectorAll('[role="menuitemradio"]')) {
    if ((it.textContent || '').trim().toLowerCase().startsWith('private')) { it.click(); return true; }
  }
  return false;
})()`))

// 6) 提交
console.log('STEP5 submit:', await evaluate(`(() => {
  const btn = Array.from(document.querySelectorAll('button[type="submit"]')).find((b) => (b.textContent || '').includes('Create repository'));
  if (!btn) return false;
  btn.click();
  return true;
})()`))

// 7) 轮询 url + alerts
for (let i = 0; i < 8; i++) {
  await sleep(2000)
  const state = await evaluate(`(() => ({
    url: location.href,
    alerts: Array.from(document.querySelectorAll('[role="alert"]')).map((a) => a.textContent.trim().slice(0, 60)),
  }))()`)
  console.log(`T+${(i + 1) * 2}s:`, JSON.stringify(state))
  if (/^https:\/\/github\.com\/[^/]+\/[^/?#]+/.test(state.url)) break
}

cdp.close()
console.log('DONE')
