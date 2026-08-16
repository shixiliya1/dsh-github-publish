// 清理测试残留：删除测试仓库与 gist（UI 驱动，逐个验证）。
// 用法：node cleanup.mjs
import { internals } from '../lib/index.js'

const port = 9222
const OWNER = 'shixiliya1'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 待删除清单（仅本会话测试创建的内容）
const REPOS = [
  'dsh-publish-test-repo',
  'dsh-flow-debug-k0ru2',
  'dsh-plugin-flow-debug-k63br',
  'dsh-timeline-debug-k4t6e',
  'dsh-publish-acceptance',
  'dsh-fix-verify',
  'dsh-fix-stability-2',
]
const GISTS = [
  '465eec6538b731fb7265311eebcbb1dc',
  'b580f009835ebb8412aaf466494f28a3',
  '81710477514d8377e33220894c49e972',
  'c474018c9e90434bb02e389940c5b6bf',
]

const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
const cdp = new internals.CdpConnection(target.webSocketDebuggerUrl)
await cdp.open()
const evaluate = (expression) => internals.evaluate(cdp, expression)

await cdp.send('Page.enable')
cdp.on('Page.javascriptDialogOpening', (params) => {
  console.log('  [confirm]', JSON.stringify((params.message || '').slice(0, 60)))
  cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {})
})

async function navigateWait(url) {
  await cdp.send('Page.navigate', { url })
  for (let i = 0; i < 40; i++) {
    const state = await evaluate('document.readyState').catch(() => 'loading')
    if (state === 'complete' || state === 'interactive') return
    await sleep(500)
  }
}

async function repoExists(name) {
  try {
    const resp = await evaluate(`(async () => {
      const r = await fetch('https://github.com/${OWNER}/${name}', { credentials: 'include', redirect: 'follow' });
      const t = await r.text();
      return { status: r.status, notFound: t.includes('Page not found') };
    })()`)
    return resp.status === 200 && !resp.notFound
  } catch {
    return null
  }
}

/** React 受控输入：原生 setter + input/change 事件。 */
function setInput(selector, value) {
  return evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const proto = window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`)
}

async function deleteRepo(name) {
  console.log(`--- 删除仓库 ${OWNER}/${name} ---`)
  const before = await repoExists(name)
  if (before === false) {
    console.log('  不存在，跳过')
    return 'skipped'
  }
  await navigateWait(`https://github.com/${OWNER}/${name}/settings`)
  await sleep(1500)
  // 1) 打开删除对话框
  const opened = await evaluate(`(() => { const b = document.querySelector('#dialog-show-repo-delete-menu-dialog'); if (b) b.click(); return !!b; })()`)
  if (!opened) return `FAIL: 未找到删除按钮`
  await sleep(1500)
  // 2) 推进两步确认（按钮文本逐步变化，点两次 proceed）
  for (let step = 0; step < 2; step++) {
    const clicked = await evaluate(`(() => {
      const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
      const btn = dlg && dlg.querySelector('#repo-delete-proceed-button');
      if (!btn || btn.disabled) return false;
      btn.click();
      return true;
    })()`)
    if (!clicked) return `FAIL: 确认按钮第 ${step + 1} 步不可用`
    await sleep(1500)
  }
  // 3) 真实键击输入验证文本（GitHub 校验真实输入，setter 方式不会启用按钮）
  const focused = await evaluate(`(() => {
    const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
    const input = dlg && dlg.querySelector('#verification_field');
    if (!input) return false;
    input.focus();
    return true;
  })()`)
  if (!focused) return 'FAIL: 未找到验证输入框'
  await sleep(500)
  await cdp.send('Input.insertText', { text: `${OWNER}/${name}` })
  // 4) 轮询等待最终删除按钮启用
  let enabled = false
  for (let i = 0; i < 15; i++) {
    enabled = await evaluate(`(() => {
      const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
      const btn = dlg && dlg.querySelector('#repo-delete-proceed-button');
      return btn ? !btn.disabled : false;
    })()`)
    if (enabled) break
    await sleep(500)
  }
  if (!enabled) return 'FAIL: 最终删除按钮未启用（输入未被接受）'
  // 5) 点击删除
  await evaluate(`(() => {
    const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
    const btn = dlg.querySelector('#repo-delete-proceed-button');
    btn.click();
    return true;
  })()`)
  // 6) 等待删除完成：轮询仓库 404（最多 30s）
  for (let i = 0; i < 30; i++) {
    await sleep(2000)
    const after = await repoExists(name)
    if (after === false) {
      console.log('  ✅ 已删除（验证 404）')
      return 'deleted'
    }
  }
  return 'FAIL: 删除后仓库仍可访问'
}

async function deleteGist(id) {
  console.log(`--- 删除 gist ${id} ---`)
  await navigateWait(`https://gist.github.com/${OWNER}/${id}`)
  await sleep(1500)
  const url = await evaluate('location.href').catch(() => '')
  if (url.includes('Page not found') || url.endsWith(`/${id}`) === false) {
    console.log('  不存在，跳过')
    return 'skipped'
  }
  await evaluate(`(() => {
    setTimeout(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => b.className.includes('Button--danger') && (b.textContent || '').includes('Delete'));
      if (btn) btn.click();
    }, 0);
    return true;
  })()`)
  await sleep(6000)
  const after = await evaluate('location.href').catch(() => '')
  if (!after.includes(`/${id}`)) {
    console.log('  ✅ 已删除（已离开 gist 页）')
    return 'deleted'
  }
  return `FAIL: 仍在 gist 页 (${after})`
}

const results = { repos: {}, gists: {} }
for (const repo of REPOS) results.repos[repo] = await deleteRepo(repo)
for (const gist of GISTS) results.gists[gist] = await deleteGist(gist)

console.log('\n===== 清理结果 =====')
console.log(JSON.stringify(results, null, 2))

try {
  await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`)
} catch { /* noop */ }
cdp.close()
