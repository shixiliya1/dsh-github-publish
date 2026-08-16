// 真实发布测试：完整走插件自己的发布管线。
//
//   node test/publish-live.mjs [--gist-only]
//
// 流程：
//   1) connectBrowser 启动/连接浏览器（专用 profile，登录态跨会话保留）
//   2) 若未登录：每 3 秒检测一次登录状态，最多等待 LOGIN_WAIT_MS（默认 120s）
//      —— 请在弹出的浏览器窗口里登录 GitHub，脚本会自动继续
//   3) 创建 secret gist（dsh-publish-live-<ts>.md）
//   4) 创建 private repo（dsh-publish-live-<ts>，autoInit README）
//      （--gist-only 时跳过 repo）
//   5) 逐一验证产物可访问，打印结果；浏览器保持打开，便于人工查看
//
// 清理：测试产物可用 test/del-one.mjs <repoName> 删除仓库；
//       gist 在浏览器里打开其 URL 手动删除。
import { internals } from '../lib/index.js'

const GIST_ONLY = process.argv.includes('--gist-only')
const LOGIN_WAIT_MS = 120_000
const OWNER_HINT = '（发布后可在浏览器中确认归属账号）'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const stamp = Date.now().toString(36).slice(-6)
const GIST_NAME = `dsh-publish-live-${stamp}.md`
const REPO_NAME = `dsh-publish-live-${stamp}`

console.log('== 1/4 连接浏览器 ==')
const connection = await internals.connectBrowser({ launch: true, timeoutMs: 45_000 })
const state = { ...connection }
console.log(
  `连接: port=${connection.port} browser=${connection.browser} launched=${!!connection.child}`
)

if (!connection.githubLoggedIn) {
  console.log(
    `== 2/4 等待登录 ==\n浏览器已打开，github.com 当前未登录。\n请在浏览器中登录 GitHub（最多等 ${LOGIN_WAIT_MS / 1000}s，每 3s 检测一次）。`
  )
  const deadline = Date.now() + LOGIN_WAIT_MS
  let loggedIn = false
  while (Date.now() < deadline) {
    await sleep(3000)
    const login = await internals.detectGithubUser(connection.cdp).catch(() => null)
    if (login && login.githubLoggedIn) {
      loggedIn = true
      state.githubUser = login.githubUser
      state.githubLoggedIn = true
      console.log(`检测到登录: ${login.githubUser}`)
      break
    }
  }
  if (!loggedIn) {
    console.error('等待登录超时，中止测试。')
    internals.disconnectBrowser(connection)
    process.exit(1)
  }
} else {
  console.log(`已登录: ${connection.githubUser}`)
}

// gist
console.log('== 3/4 创建 secret gist ==')
const gistResult = await internals.publishViaSession(state, {
  mode: 'gist',
  description: 'dsh-github-publish live test (auto)',
  visibility: 'secret',
  files: [{ path: GIST_NAME, content: `# dsh-github-publish live test\n\ncreated at ${new Date().toISOString()}\n` }],
})
console.log('gist result:', JSON.stringify(gistResult))
if (!gistResult || gistResult.ok !== true || !gistResult.url) {
  console.error('gist 创建失败')
  process.exit(1)
}
console.log('gist URL:', gistResult.url)

if (!GIST_ONLY) {
  console.log('== 4/4 创建 private repo ==')
  const repoResult = await internals.publishViaSession(state, {
    mode: 'repo',
    name: REPO_NAME,
    description: 'dsh-github-publish live test (auto)',
    visibility: 'private',
    autoInit: true,
  })
  console.log('repo result:', JSON.stringify(repoResult))
  if (!repoResult || repoResult.ok !== true || !repoResult.url) {
    console.error('repo 创建失败')
    process.exit(1)
  }
  console.log('repo URL:', repoResult.url)
  console.log(`\n清理: node test/del-one.mjs ${REPO_NAME}`)
} else {
  console.log('\n(--gist-only: 跳过 repo)')
}

console.log('\nPUBLISH LIVE TEST DONE')
console.log(`gist: ${gistResult.url}${OWNER_HINT}`)
console.log('浏览器保持打开，可人工确认产物。确认后关闭浏览器窗口即可。')
