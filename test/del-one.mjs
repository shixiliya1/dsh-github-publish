// 分步删除单个仓库（带超时保护与逐步输出）。
// 用法：node del-one.mjs <repoName>
import { internals } from '../lib/index.js'

const port = 9222
const OWNER = 'shixiliya1'
const REPO = process.argv[2]
if (!REPO) {
  console.error('usage: node del-one.mjs <repoName>')
  process.exit(1)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const withTimeout = (promise, ms, label) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} 超时 ${ms}ms`)), ms)),
  ])

const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
const cdp = new internals.CdpConnection(target.webSocketDebuggerUrl)
await cdp.open()
const evaluate = (expression, label = 'evaluate') => withTimeout(internals.evaluate(cdp, expression), 25000, label)

await withTimeout(cdp.send('Page.enable'), 10000, 'Page.enable')
cdp.on('Page.javascriptDialogOpening', () => cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}))

// 导航
await cdp.send('Page.navigate', { url: `https://github.com/${OWNER}/${REPO}/settings` })
let ready = false
for (let i = 0; i < 40; i++) {
  const state = await evaluate('document.readyState', 'readyState').catch(() => 'loading')
  if (state === 'complete' || state === 'interactive') {
    ready = true
    break
  }
  await sleep(500)
}
console.log(`[${REPO}] 页面就绪:`, ready)
if (!ready) {
  try { await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`) } catch {}
  cdp.close()
  process.exit(1)
}
await sleep(1500)

const step = async (label, fn) => {
  try {
    const r = await fn()
    console.log(`[${REPO}] ${label}:`, r === undefined ? 'ok' : JSON.stringify(r))
    return r
  } catch (e) {
    console.log(`[${REPO}] ${label}: ERROR ${e.message}`)
    throw e
  }
}

try {
  await step('打开删除对话框', () =>
    evaluate(`(() => { const b = document.querySelector('#dialog-show-repo-delete-menu-dialog'); if (b) b.click(); return !!b; })()`)
  )
  await sleep(1500)
  for (let s = 1; s <= 2; s++) {
    await step(`确认步骤${s}`, () =>
      evaluate(`(() => {
        const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
        const btn = dlg && dlg.querySelector('#repo-delete-proceed-button');
        if (!btn || btn.disabled) return 'no-btn-or-disabled';
        btn.click();
        return 'clicked';
      })()`)
    )
    await sleep(1500)
  }
  const focused = await step('聚焦输入框', () =>
    evaluate(`(() => {
      const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
      const input = dlg && dlg.querySelector('#verification_field');
      if (!input) return false;
      input.focus();
      return true;
    })()`)
  )
  if (focused !== true) throw new Error('未找到验证输入框')
  await sleep(500)
  await step('CDP 键入', () => cdp.send('Input.insertText', { text: `${OWNER}/${REPO}` }))
  let enabled = false
  for (let i = 0; i < 20; i++) {
    enabled = await evaluate(`(() => {
      const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
      const btn = dlg && dlg.querySelector('#repo-delete-proceed-button');
      return btn ? !btn.disabled : false;
    })()`, '按钮状态')
    if (enabled) break
    await sleep(500)
  }
  console.log(`[${REPO}] 按钮启用:`, enabled)
  if (!enabled) throw new Error('按钮未启用')
  await step('点击删除', () =>
    evaluate(`(() => {
      const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
      dlg.querySelector('#repo-delete-proceed-button').click();
      return true;
    })()`)
  )
  // 等待页面变化
  let finalUrl = ''
  for (let i = 0; i < 30; i++) {
    await sleep(2000)
    finalUrl = await evaluate('location.href', 'url').catch(() => '')
    if (!finalUrl.includes('/settings')) break
  }
  console.log(`[${REPO}] 删除后 URL:`, finalUrl)
  // 轮询 404
  let gone = false
  for (let i = 0; i < 20; i++) {
    await sleep(2000)
    const resp = await evaluate(`(async () => {
      const r = await fetch('https://github.com/${OWNER}/${REPO}', { credentials: 'include', redirect: 'follow' });
      const t = await r.text();
      return { status: r.status, notFound: t.includes('Page not found') };
    })()`, 'verify').catch(() => null)
    if (resp && resp.status !== 200 && resp.notFound) {
      gone = true
      break
    }
    if (resp && resp.notFound) {
      gone = true
      break
    }
  }
  console.log(`[${REPO}] 删除完成:`, gone ? 'YES (404)' : 'NO')
} catch (e) {
  console.log(`[${REPO}] 流程失败: ${e.message}`)
}

try {
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`)
} catch { /* noop */ }
cdp.close()
