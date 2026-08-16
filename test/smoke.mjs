// 冒烟测试：验证插件模块形态（命名导出、无 default export）与工具注册。
// 用真实 dsh-tools 的 defineTool 编译参数/输出 schema，但不走真实 register 校验。
// 真实校验由 harness 加载时执行（见 README 的验证步骤）。
import * as plugin from '../lib/index.js'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

// 1) 模块形态
assert(plugin.name === 'github-publish', `name 应为 github-publish，实际 ${plugin.name}`)
assert(Array.isArray(plugin.inject) && plugin.inject.includes('tools'), 'inject 应包含 tools')
assert(typeof plugin.apply === 'function', 'apply 应为函数')
assert(plugin.default === undefined, '不允许 default export（会让 Loader 丢弃命名导出）')

// 2) 工具注册（用真实 defineTool 编译，捕获 schema 编译错误）
const registered = []
const disposers = []
const ctx = {
  tools: {
    register(definition) {
      registered.push(definition)
      return () => {}
    },
  },
  effect(fn) {
    const dispose = fn()
    disposers.push(dispose)
    return () => {}
  },
}

plugin.apply(ctx)
assert(registered.length === 3, `应注册 3 个工具，实际 ${registered.length}`)

for (const tool of registered) {
  assert(typeof tool.name === 'string' && tool.name, `工具缺少 name: ${JSON.stringify(tool)}`)
  assert(typeof tool.description === 'string' && tool.description, `工具 ${tool.name} 缺少 description`)
  assert(tool.parameters && typeof tool.parameters === 'object', `工具 ${tool.name} 缺少 parameters`)
  assert(tool.parameters.type === 'object' && tool.parameters.properties, `工具 ${tool.name} 的 parameters 应为编译后的对象 schema`)
  assert(tool.output && tool.output.schema && typeof tool.output.render === 'function', `工具 ${tool.name} 缺少 output {schema, render}`)
  assert(typeof tool.execute === 'function', `工具 ${tool.name} 缺少 execute`)
  for (const [key, spec] of Object.entries(tool.parameters.properties)) {
    assert(spec.required !== false, `参数 ${tool.name}.${key} 不得写 required: false`)
    assert(spec.type, `参数 ${tool.name}.${key} 缺少 type`)
  }
  console.log(`OK 工具: ${tool.name}`)
}

// 3) 卸载清理可逆性
assert(disposers.length === 1, '应注册 1 个清理 effect')
disposers[0]()
console.log('OK 清理 effect 可调用')

console.log('SMOKE OK')
