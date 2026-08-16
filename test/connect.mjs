// 端到端浏览器连接测试：走完整 CDP 流程（探测/启动浏览器 → 建标签页 → 导航 github.com → 检测登录）。
// 不需要 GitHub 登录也能验证连接管线；登录状态如实返回。
// 用法：node test/connect.mjs [port]
import { internals } from '../lib/index.js'

const portArg = process.argv[2] ? Number(process.argv[2]) : undefined

console.log('browser executable:', internals.findBrowserExecutable())
console.log('profile dir:', internals.browserProfileDir())

const connection = await internals.connectBrowser({
  port: portArg,
  launch: true,
  timeoutMs: 45_000,
})

console.log(
  JSON.stringify(
    {
      port: connection.port,
      browser: connection.browser,
      version: connection.version,
      githubUser: connection.githubUser,
      githubLoggedIn: connection.githubLoggedIn,
      launched: !!connection.child,
      profile: connection.profile,
    },
    null,
    2
  )
)

const result = internals.disconnectBrowser(connection)
console.log('disconnected:', JSON.stringify(result))
console.log('CONNECT TEST DONE')
