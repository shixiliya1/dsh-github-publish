// 测试：Node 是否支持裸包名子路径带 query（dsh-github-publish/lib/index.js?v=12）
try {
  const m = await import('dsh-github-publish/lib/index.js?v=12')
  console.log('OK:', m.name)
} catch (e) {
  console.log('FAIL:', e.code, e.message.split('\n')[0])
}
