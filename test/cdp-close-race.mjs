// CDP open/close 竞态测试：open 挂起（握手未完成）时 close，open 应立即 reject 而非挂到超时。
import net from 'node:net'
import { internals } from '../lib/index.js'

const server = net.createServer(() => {
  // 接受 TCP 连接但不响应 HTTP Upgrade —— 让 WebSocket 握手一直挂起
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

const cdp = new internals.CdpConnection(`ws://127.0.0.1:${port}/x`)
const start = Date.now()
cdp.open().then(
  () => console.log('UNEXPECTED: open resolved'),
  (e) => console.log(`open rejected in ${Date.now() - start}ms: ${e.message}`)
)
await new Promise((r) => setTimeout(r, 300))
cdp.close()
await new Promise((r) => setTimeout(r, 400))
server.close()
console.log('RACE TEST DONE')
