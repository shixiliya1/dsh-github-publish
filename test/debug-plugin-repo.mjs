// 调试：直接用插件的内部实现跑 repo 创建（绕过工具框架），用于复现会话 alert 问题。
// 用法：node debug-plugin-repo.mjs
import { internals } from '../lib/index.js'

// 1) 连接（不启动新浏览器，用现有 9222）
const conn = await internals.connectBrowser({ port: 9222, launch: false, timeoutMs: 20_000 })
console.log('connected:', JSON.stringify({ port: conn.port, githubUser: conn.githubUser, githubLoggedIn: conn.githubLoggedIn }))

const name = 'dsh-plugin-flow-debug-' + Date.now().toString(36).slice(-5)
try {
  const result = await internals.publishViaSession(conn, {
    mode: 'repo',
    name,
    description: 'plugin flow debug',
    visibility: 'private',
    autoInit: true,
  })
  console.log('RESULT:', JSON.stringify(result, null, 2))
} catch (error) {
  console.log('ERROR:', error.message)
  // 失败时 dump 页面状态
  try {
    const state = await internals.evaluate(conn.cdp, `(() => ({
      url: location.href,
      alerts: Array.from(document.querySelectorAll('[role="alert"]')).map((a) => a.textContent.trim().slice(0, 150)),
    }))()`)
    console.log('PAGE STATE:', JSON.stringify(state, null, 2))
  } catch {
    /* noop */
  }
}

internals.disconnectBrowser(conn)
console.log('DONE')
