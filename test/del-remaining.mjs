// 完成剩余仓库删除：检查状态，未删的重新走删除流程（sudo 已生效）。
// 用法：node del-remaining.mjs
import { internals } from '../lib/index.js'

const port = 9222
const OWNER = 'shixiliya1'
const REPOS = ['dsh-publish-test-repo','dsh-flow-debug-k0ru2','dsh-plugin-flow-debug-k63br','dsh-timeline-debug-k4t6e','dsh-publish-acceptance','dsh-fix-verify','dsh-fix-stability-2']
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const results = {}

async function repoExists(cdp, name) {
  try {
    const resp = await internals.evaluate(cdp, `(async () => {
      const r = await fetch('https://github.com/${OWNER}/${name}', { credentials: 'include', redirect: 'follow' });
      const t = await r.text();
      return { status: r.status, notFound: t.includes('Page not found') };
    })()`)
    return !(resp.notFound || (resp.status !== 200 && resp.status !== 404))
  } catch {
    return null
  }
}

async function deleteOne(repo) {
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
  const cdp = new internals.CdpConnection(target.webSocketDebuggerUrl)
  await cdp.open()
  const evaluate = (expression) => internals.evaluate(cdp, expression)
  await cdp.send('Page.enable').catch(() => {})
  cdp.on('Page.javascriptDialogOpening', () => cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}))

  try {
    const exists = await repoExists(cdp, repo)
    if (exists === false) {
      results[repo] = '已删除'
      return
    }
    await cdp.send('Page.navigate', { url: `https://github.com/${OWNER}/${repo}/settings` })
    for (let i = 0; i < 40; i++) {
      const state = await evaluate('document.readyState').catch(() => 'loading')
      if (state === 'complete' || state === 'interactive') break
      await sleep(500)
    }
    await sleep(1200)
    await evaluate(`(() => { const b = document.querySelector('#dialog-show-repo-delete-menu-dialog'); if (b) b.click(); return !!b; })()`)
    await sleep(1200)
    for (let s = 0; s < 2; s++) {
      await evaluate(`(() => {
        const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
        const btn = dlg && dlg.querySelector('#repo-delete-proceed-button');
        if (btn && !btn.disabled) btn.click();
        return true;
      })()`)
      await sleep(1200)
    }
    await evaluate(`(() => {
      const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
      const input = dlg && dlg.querySelector('#verification_field');
      if (input) input.focus();
      return !!input;
    })()`)
    await sleep(400)
    await cdp.send('Input.insertText', { text: `${OWNER}/${repo}` })
    let enabled = false
    for (let i = 0; i < 20; i++) {
      enabled = await evaluate(`(() => {
        const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
        const btn = dlg && dlg.querySelector('#repo-delete-proceed-button');
        return btn ? !btn.disabled : false;
      })()`)
      if (enabled) break
      await sleep(400)
    }
    if (!enabled) {
      results[repo] = 'FAIL: 按钮未启用'
      return
    }
    await evaluate(`(() => {
      const dlg = Array.from(document.querySelectorAll('dialog')).find((d) => d.open && d.id === 'repo-delete-menu-dialog');
      dlg.querySelector('#repo-delete-proceed-button').click();
      return true;
    })()`)
    // 轮询：若再次进入 sudo 页则报告；否则等待删除完成
    for (let i = 0; i < 30; i++) {
      await sleep(2000)
      const url = await evaluate('location.href').catch(() => '')
      if (url.includes('/settings/delete')) {
        const title = await evaluate('document.title').catch(() => '')
        if (title.includes('Confirm access')) {
          results[repo] = '仍需要 sudo 确认'
          return
        }
      }
      const gone = await repoExists(cdp, repo)
      if (gone === false) {
        results[repo] = '✅ 已删除'
        return
      }
    }
    results[repo] = '超时未删'
  } catch (e) {
    results[repo] = `ERROR: ${e.message}`
  } finally {
    cdp.close()
  }
}

for (const repo of REPOS) {
  console.log(`处理 ${repo} ...`)
  await deleteOne(repo)
}
console.log('===== 结果 =====')
console.log(JSON.stringify(results, null, 2))
