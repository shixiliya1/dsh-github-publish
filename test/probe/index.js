// 探针插件 v2：列出工具清单，并在 harness 内实际调用 github_browser_connect 的完整执行路径。
export const name = 'tool-list-probe'
export const inject = ['tools']

export function apply(ctx) {
  ctx.effect(() => {
    const timer = setTimeout(async () => {
      const names = []
      try {
        const view = ctx.tools.view(ctx)
        for (const name of view.visible.keys()) names.push(name)
      } catch (error) {
        names.push(`VIEW_ERROR: ${error.message}`)
      }
      console.log(`PROBE_TOOLS: ${JSON.stringify(names.sort())}`)

      const connect = ctx.tools.get('github_browser_connect', ctx)
      if (!connect) {
        console.log('PROBE_CONNECT: MISSING')
        return
      }
      const signal = new AbortController().signal
      try {
        const result = await connect.execute({ launch: true, timeoutMs: 40_000 }, { signal })
        console.log(`PROBE_CONNECT_RESULT: ${JSON.stringify(result)}`)
        const disconnect = ctx.tools.get('github_browser_disconnect', ctx)
        if (disconnect) {
          const dis = await disconnect.execute({}, { signal })
          console.log(`PROBE_DISCONNECT_RESULT: ${JSON.stringify(dis)}`)
        }
      } catch (error) {
        console.log(`PROBE_CONNECT_ERROR: ${error && error.message ? error.message : String(error)}`)
      }
    }, 4000)
    return () => clearTimeout(timer)
  })
}
