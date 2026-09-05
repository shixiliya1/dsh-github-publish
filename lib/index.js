// dsh-github-publish —— 让 DeepSeek Harness 通过「浏览器会话」发布内容到 GitHub。
//
// 工具：
//   github_browser_connect    通过 Chrome DevTools 协议连接浏览器（可自动启动 Edge/Chrome），
//                             确认 GitHub 登录状态。后续以该浏览器的登录会话发布。
//   github_browser_disconnect 断开连接；若浏览器由本插件启动则一并关闭。
//   github_publish            发布内容：repo（创建仓库）/ gist（创建 gist）/ file（向已有仓库提交文件）。
//                             auth=session 用浏览器会话（repo/gist），auth=token 用个人访问令牌（推荐 file 模式）。
//
// 零外部依赖：CDP 客户端只用 Node 内置 WebSocket / fetch / child_process。
import { defineTool } from '@deepseek-ai/dsh-tools'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const name = 'github-publish'
export const inject = ['tools']

const USER_AGENT = 'dsh-github-publish/0.2.0'
const SCAN_PORTS = [9222, 9223, 9224]
const LAUNCH_PORTS = [9222, 9223, 9224, 9225]
const DEFAULT_CONNECT_TIMEOUT_MS = 30_000
const PAGE_READY_TIMEOUT_MS = 25_000
const CDP_COMMAND_TIMEOUT_MS = 20_000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// ---------------------------------------------------------------- CDP 客户端

class CdpConnection {
  constructor(wsUrl) {
    this.wsUrl = wsUrl
    this.ws = null
    this.nextId = 1
    this.pending = new Map()
    this._openFail = null
    this._eventListeners = new Map()
  }

  /** 订阅 CDP 事件（如 Page.javascriptDialogOpening）。返回取消订阅函数。 */
  on(method, listener) {
    let list = this._eventListeners.get(method)
    if (!list) {
      list = new Set()
      this._eventListeners.set(method, list)
    }
    list.add(listener)
    return () => list.delete(listener)
  }

  open(timeoutMs = CDP_COMMAND_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
      let settled = false
      const fail = (err) => {
        this._openFail = null
        if (!settled) {
          settled = true
          reject(err)
        }
      }
      // 供 close() 在连接建立前取消 open（避免 open 挂到超时才 reject）
      this._openFail = fail
      let ws
      try {
        ws = new WebSocket(this.wsUrl)
      } catch (error) {
        fail(new Error(`创建 WebSocket 失败: ${error.message}`))
        return
      }
      this.ws = ws
      const timer = setTimeout(() => fail(new Error(`CDP 连接超时: ${this.wsUrl}`)), timeoutMs)
      ws.addEventListener('open', () => {
        this._openFail = null
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve()
      })
      ws.addEventListener('error', () => {
        fail(new Error(`CDP WebSocket 连接失败: ${this.wsUrl}`))
      })
      ws.addEventListener('close', () => {
        fail(new Error('CDP 连接已关闭'))
        for (const entry of this.pending.values()) entry.reject(new Error('CDP 连接已关闭'))
        this.pending.clear()
      })
      ws.addEventListener('message', (event) => {
        let msg
        try {
          msg = JSON.parse(String(event.data))
        } catch {
          return
        }
        if (msg.id === undefined) {
          // 事件：分发给订阅者（Page.javascriptDialogOpening 等）
          if (msg.method) {
            const list = this._eventListeners.get(msg.method)
            if (list) for (const listener of list) {
              try {
                listener(msg.params ?? {})
              } catch {
                /* 订阅者异常不阻断消息处理 */
              }
            }
          }
          return
        }
        const entry = this.pending.get(msg.id)
        if (!entry) return
        this.pending.delete(msg.id)
        if (msg.error) entry.reject(new Error(`CDP ${msg.error.message ?? 'error'}`))
        else entry.resolve(msg.result)
      })
    })
  }

  close() {
    // 连接尚未建立时主动取消 open，避免其挂到超时
    if (this._openFail) {
      this._openFail(new Error('CDP 连接已关闭'))
      this._openFail = null
    }
    try {
      this.ws?.close()
    } catch {
      /* noop */
    }
    this.ws = null
  }

  send(method, params = {}, timeoutMs = CDP_COMMAND_TIMEOUT_MS) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP 未连接'))
    }
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP 命令超时: ${method}`))
      }, timeoutMs)
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        reject: (error) => {
          clearTimeout(timer)
          reject(error)
        },
      })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
}

// ---------------------------------------------------------------- 浏览器发现/启动

function findBrowserExecutable() {
  const candidates = [
    process.env.MSEDGE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Google\\Chrome\\Application\\chrome.exe') : null,
  ].filter(Boolean)
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

function browserProfileDir() {
  const home =
    process.env.DSH_HOME && process.env.DSH_HOME.trim() ? process.env.DSH_HOME : join(homedir(), '.dsh')
  return join(home, 'browser-profiles', 'github')
}

async function fetchJson(url, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: controller.signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

async function probePort(port, timeoutMs = 3000) {
  try {
    const info = await fetchJson(`http://127.0.0.1:${port}/json/version`, timeoutMs)
    if (!info || !info.webSocketDebuggerUrl) return null
    return {
      browser: info.Browser ?? 'unknown',
      version: info['Protocol-Version'] ?? '',
    }
  } catch {
    return null
  }
}

async function createPageTarget(port, url = 'about:blank') {
  const targetUrl = `http://127.0.0.1:${port}/json/new?${url}`
  let res = await fetch(targetUrl, { method: 'PUT' })
  if (!res.ok && res.status === 405) res = await fetch(targetUrl)
  if (!res.ok) throw new Error(`创建浏览器标签页失败 (HTTP ${res.status})`)
  const target = await res.json()
  if (!target.webSocketDebuggerUrl) throw new Error('创建浏览器标签页失败：响应缺少 webSocketDebuggerUrl')
  return { id: target.id, wsUrl: target.webSocketDebuggerUrl }
}

function launchBrowser(port) {
  const exe = findBrowserExecutable()
  if (!exe) {
    throw new Error(
      '未找到 Edge/Chrome 可执行文件。请安装 Microsoft Edge 或 Google Chrome，' +
        '或设置环境变量 MSEDGE_PATH / CHROME_PATH 指向浏览器可执行文件。'
    )
  }
  const profile = browserProfileDir()
  mkdirSync(profile, { recursive: true })
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-allow-origins=*',
    'about:blank',
  ]
  const child = spawn(exe, args, { stdio: 'ignore' })
  return { child, profile }
}

// ---------------------------------------------------------------- 页面内执行

async function evaluate(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  if (res.exceptionDetails) {
    const detail =
      res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'unknown'
    throw new Error(`页面执行失败: ${String(detail).slice(0, 500)}`)
  }
  return res.result?.value
}

function pageFetchExpression(url, options) {
  return `(async () => {
    try {
      const r = await fetch(${JSON.stringify(url)}, ${JSON.stringify({ credentials: 'include', ...options })});
      const text = await r.text();
      return { status: r.status, ok: r.ok, url: r.url, text };
    } catch (e) {
      return { error: String(e && e.message ? e.message : e) };
    }
  })()`
}

async function navigateAndWait(cdp, url) {
  await cdp.send('Page.navigate', { url })
  const deadline = Date.now() + PAGE_READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    const state = await evaluate(cdp, 'document.readyState').catch(() => 'loading')
    if (state === 'complete' || state === 'interactive') return
    await sleep(300)
  }
  throw new Error(`页面加载超时: ${url}`)
}

async function ensureOrigin(cdp, hostname) {
  const current = await evaluate(cdp, 'location.hostname').catch(() => '')
  if (current === hostname) return
  await navigateAndWait(cdp, `https://${hostname}/`)
}

const DETECT_USER_EXPR = `(() => {
  const meta = document.querySelector('meta[name="user-login"]');
  const fromMeta = meta ? (meta.getAttribute('content') || '').trim() : '';
  const a = document.querySelector('a[data-login]');
  const fromAnchor = a ? a.getAttribute('data-login') : null;
  return {
    loggedIn: !!fromMeta || !!fromAnchor,
    user: fromMeta || fromAnchor || null,
  };
})()`

async function detectGithubUser(cdp) {
  const result = await evaluate(cdp, DETECT_USER_EXPR).catch(() => ({
    loggedIn: false,
    user: null,
  }))
  return { githubLoggedIn: !!result.loggedIn, githubUser: result.user ?? null }
}

/** 注销当前页面源（github.com）的所有 service worker，消除后台会话轮询。 */
async function unregisterServiceWorkers(cdp) {
  await evaluate(
    cdp,
    `(async () => {
      if (!('serviceWorker' in navigator)) return 0;
      const registrations = await navigator.serviceWorker.getRegistrations();
      let removed = 0;
      for (const reg of registrations) {
        try { await reg.unregister(); removed++; } catch {}
      }
      return removed;
    })()`
  )
}

// ---------------------------------------------------------------- 连接/断开

async function connectBrowser({ port, launch = true, timeoutMs = DEFAULT_CONNECT_TIMEOUT_MS } = {}) {
  let info = null
  let usedPort = null

  const candidates = port !== undefined && port !== null ? [port] : SCAN_PORTS
  for (const candidate of candidates) {
    info = await probePort(candidate)
    if (info) {
      usedPort = candidate
      break
    }
  }

  let child = null
  let profile = null
  if (!info && launch) {
    for (const candidate of LAUNCH_PORTS) {
      if (await probePort(candidate, 1500)) continue
      usedPort = candidate
      const launched = launchBrowser(candidate)
      child = launched.child
      profile = launched.profile
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        info = await probePort(candidate)
        if (info) break
        if (child.exitCode !== null) {
          throw new Error(`浏览器进程启动失败 (exit code ${child.exitCode})`)
        }
        await sleep(500)
      }
      if (info) break
      try {
        child.kill()
      } catch {
        /* noop */
      }
      child = null
    }
  }

  if (!info) {
    throw new Error(
      port !== undefined && port !== null
        ? `无法连接 127.0.0.1:${port} 的浏览器调试端口。请用 --remote-debugging-port=${port} 启动浏览器，或让插件自动启动（launch=true）。`
        : '未发现已开启调试端口的浏览器，且自动启动失败。请手动用 --remote-debugging-port=9222 启动浏览器，或让插件自动启动（launch=true）。'
    )
  }

  const target = await createPageTarget(usedPort, 'about:blank')
  const cdp = new CdpConnection(target.wsUrl)
  await cdp.open(timeoutMs)
  await navigateAndWait(cdp, 'https://github.com/')
  let login = await detectGithubUser(cdp)
  if (!login.githubLoggedIn) {
    // 首次检测失败可能是页面未就绪（例如连上了正在退出的浏览器），刷新重试一次
    await navigateAndWait(cdp, 'https://github.com/').catch(() => {})
    login = await detectGithubUser(cdp)
  }
  // 注销 github.com 的 service worker：后台轮询会轮换 _gh_sess cookie，
  // 随机触发其他标签页的会话横幅（"You signed in with another tab"），
  // 打断 UI 驱动的表单提交。插件不需要离线能力，注销后流程稳定。
  await unregisterServiceWorkers(cdp).catch(() => {})

  return {
    cdp,
    port: usedPort,
    browser: info.browser,
    version: info.version,
    targetId: target.id,
    child,
    profile,
    githubUser: login.githubUser,
    githubLoggedIn: login.githubLoggedIn,
  }
}

function disconnectBrowser(state) {
  const hadConnection = !!state.cdp
  const killedLaunchedBrowser = !!(state.cdp && state.child)
  state.cdp?.close()
  if (state.child) {
    try {
      state.child.kill()
    } catch {
      /* noop */
    }
  }
  state.cdp = null
  state.child = null
  state.port = null
  state.browser = null
  state.version = null
  state.targetId = null
  state.profile = null
  state.githubUser = null
  state.githubLoggedIn = false
  return { hadConnection, killedLaunchedBrowser }
}

/** 等待调试端口完全释放（杀掉的浏览器进程退出需要时间），超时返回 false。 */
async function waitPortFree(port, timeoutMs = 6000) {
  if (!port) return true
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const alive = await probePort(port, 800)
    if (!alive) return true
    await sleep(300)
  }
  return false
}

// ---------------------------------------------------------------- 网页会话发布（UI 驱动）

/**
 * React 兼容的输入值设置：用原生 value setter + input/change 事件，
 * 让 React 受控组件（如新版新建仓库页）感知输入。
 */
function setInputExpression(selector, value) {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : el.tagName === 'SELECT'
        ? window.HTMLSelectElement.prototype
        : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`
}

/** 轮询等待页面 location 匹配 pattern，返回最终 location。 */
async function waitForLocation(cdp, pattern, timeoutMs = 20_000, pollMs = 500) {
  const deadline = Date.now() + timeoutMs
  let last = ''
  while (Date.now() < deadline) {
    await sleep(pollMs)
    last = await evaluate(cdp, 'location.href').catch(() => '')
    if (pattern.test(last)) return last
  }
  return last
}

/** 读取页面上的错误提示（聚合所有 Primer alert / flash-error / form-error）。 */
const READ_PAGE_ERROR_EXPR = `(() => {
  const parts = [];
  for (const el of document.querySelectorAll('[role="alert"]')) {
    const t = (el.textContent || '').trim();
    if (t) parts.push(t.slice(0, 300));
  }
  const flash = document.querySelector('.flash-error, .flash-warn');
  if (flash && flash.textContent.trim()) parts.push(flash.textContent.trim().slice(0, 300));
  const formErr = document.querySelector('.form-error');
  if (formErr && formErr.textContent.trim()) parts.push(formErr.textContent.trim().slice(0, 300));
  return parts.length > 0 ? parts.join(' | ') : null;
})()`

/** 会话横幅检测表达式（GitHub 要求 Reload to refresh your session）。 */
const STALE_SESSION_EXPR = `document.body.innerText.includes('You signed in with another tab') || document.body.innerText.includes('Reload to refresh your session')`

/** 页面出现会话过期提示时刷新一次（GitHub 会要求 Reload to refresh your session）。 */
async function reloadIfSessionStale(cdp, targetUrl = 'https://github.com/new') {
  const stale = await evaluate(cdp, STALE_SESSION_EXPR).catch(() => false)
  if (stale) {
    await navigateAndWait(cdp, targetUrl)
    await sleep(800)
    return true
  }
  return false
}

/**
 * 在页面上下文中检查仓库是否存在（用于创建前快速失败、提交后兜底验证）。
 * 登录态失效或页面异常时返回 null（无法判定），避免误报"已存在"。
 */
async function repoExists(cdp, owner, name) {
  if (!owner || !name) return null
  try {
    const resp = await evaluate(
      cdp,
      pageFetchExpression(`https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, {
        redirect: 'follow',
      })
    )
    if (resp.error) return null
    if (resp.status !== 200) return false
    if (/Page not found|Sign in to GitHub/i.test(resp.text.slice(0, 2000))) return false
    return true
  } catch {
    return null
  }
}

/** 关闭一个浏览器标签页（CDP /json/close），尽力而为。 */
async function closeTarget(port, targetId) {
  if (!port || !targetId) return
  try {
    await fetch(`http://127.0.0.1:${port}/json/close/${targetId}`, { method: 'GET' })
  } catch {
    /* noop */
  }
}

/** 等待页面元素出现。 */
async function waitForSelector(cdp, selector, timeoutMs = 15_000, pollMs = 400) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const found = await evaluate(cdp, `!!document.querySelector(${JSON.stringify(selector)})`).catch(() => false)
    if (found) return true
    await sleep(pollMs)
  }
  return false
}

/** 在打开的菜单中按文本前缀点击选项（Primer ActionList 项文本含描述，需前缀匹配）。 */
async function pickMenuChoice(cdp, label, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const picked = await evaluate(cdp, `(() => {
      for (const sel of ['[role="menuitemradio"]', '[role="option"]', '[role="menuitem"]']) {
        for (const it of document.querySelectorAll(sel)) {
          const text = (it.textContent || '').trim().toLowerCase();
          if (text.startsWith(${JSON.stringify(label)})) { it.click(); return true; }
        }
      }
      return false;
    })()`).catch(() => false)
    if (picked) return true
    await sleep(400)
  }
  return false
}

/** 通过真实 UI 创建仓库（新版 React 页面）。owner 用于前置"已存在"检查与提交后兜底验证。 */
async function createRepoViaUi(cdp, args, owner = null) {
  const name = (args.name ?? '').trim()
  if (!name) throw new Error('repo 模式需要 name 参数（仓库名）')
  if (args.org) {
    throw new Error(
      'session 模式下暂不支持在组织下创建仓库（owner 选择器是 React 下拉菜单），请改用 auth=token'
    )
  }
  // 前置检查：同名仓库已存在时快速失败，避免表单提交后才报"已存在"
  if (owner) {
    const exists = await repoExists(cdp, owner, name)
    if (exists === true) {
      throw new Error(`仓库已存在，无需创建: https://github.com/${owner}/${name}`)
    }
  }
  const pattern = /^https:\/\/github\.com\/([^/]+)\/([^/?#]+)/
  const REPO_URL = 'https://github.com/new'
  let lastPageError = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    await navigateAndWait(cdp, REPO_URL)
    await reloadIfSessionStale(cdp, REPO_URL)
    if (!(await waitForSelector(cdp, '#repository-name-input'))) {
      throw new Error('新建仓库页面未就绪（#repository-name-input 不存在）——请确认浏览器已登录 GitHub')
    }

    const filledName = await evaluate(cdp, setInputExpression('#repository-name-input', name))
    if (!filledName) throw new Error('未能填写仓库名称输入框')
    if (args.description) {
      await evaluate(cdp, setInputExpression('input[name="Description"]', args.description))
    }
    if (args.visibility === 'private') {
      const opened = await evaluate(cdp, `(() => {
        const b = document.querySelector('#visibility-anchor-button');
        if (!b) return false;
        b.click();
        return true;
      })()`)
      const picked = await pickMenuChoice(cdp, 'private')
      if (!opened || !picked) throw new Error('选择 Private 可见性失败（下拉菜单未打开或未找到菜单项）')
      await sleep(500)
    }
    if (args.autoInit) {
      const toggled = await evaluate(cdp, `(() => {
        const t = document.querySelector('button[class*="ToggleSwitch"]');
        if (!t) return false;
        t.click();
        return true;
      })()`)
      if (!toggled) throw new Error('未找到 README 开关（ToggleSwitch）')
      let pressed = false
      for (let i = 0; i < 10; i++) {
        pressed = await evaluate(cdp, `(() => {
          const t = document.querySelector('button[class*="ToggleSwitch"]');
          return t ? t.getAttribute('aria-pressed') === 'true' : false;
        })()`).catch(() => false)
        if (pressed) break
        await sleep(300)
      }
      if (!pressed) throw new Error('README 开关切换失败（aria-pressed 未变为 true）')
      await sleep(300)
    }
    const submitted = await evaluate(cdp, `(() => {
      const btns = Array.from(document.querySelectorAll('button[type="submit"]'));
      const btn = btns.find((b) => (b.textContent || '').includes('Create repository'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`)
    if (!submitted) throw new Error('未找到 Create repository 提交按钮')

    const url = await waitForLocation(cdp, pattern)
    const match = url.match(pattern)
    if (match) {
      return {
        ok: true,
        mode: 'repo',
        owner: match[1],
        repo: match[2],
        url,
        usedAuth: 'session',
        message: `仓库已创建: ${url}`,
      }
    }
    // 未跳转：读取页面错误；若只是会话横幅（React 提交被横幅重渲染打断），刷新重试
    lastPageError = await evaluate(cdp, READ_PAGE_ERROR_EXPR).catch(() => null)
    const staleNow = await evaluate(cdp, STALE_SESSION_EXPR).catch(() => false)
    if (staleNow) {
      await sleep(1200)
      continue
    }
    // 兜底验证：提交可能实际已成功（仅重定向未被观察到），确认仓库存在即视为成功
    if (owner) {
      const exists = await repoExists(cdp, owner, name)
      if (exists === true) {
        const url = `https://github.com/${owner}/${name}`
        return {
          ok: true,
          mode: 'repo',
          owner,
          repo: name,
          url,
          usedAuth: 'session',
          message: `仓库已创建（跳转未观察到，已验证存在）: ${url}`,
        }
      }
    }
    break
  }
  const finalError = lastPageError ?? '提交后未跳转到新仓库页（请查看浏览器窗口中的页面提示）'
  if (isSessionBannerError({ message: finalError })) {
    throw new Error(
      `创建仓库失败: ${finalError}（会话横幅持续出现：若浏览器不是插件启动的，请调用 github_browser_disconnect 后再 github_browser_connect 以重启浏览器）`
    )
  }
  throw new Error(`创建仓库失败: ${finalError}`)
}

/** 通过真实 UI 创建 gist（经典 HTML 表单，单文件）。 */
async function createGistViaUi(cdp, args) {
  const files = args.files ?? []
  if (files.length === 0) throw new Error('gist 模式需要至少一个文件（files: [{path, content}]）')
  if (files.length > 1) {
    throw new Error(
      'session 模式的 gist 一次只支持一个文件（网页表单只有一行文件输入）；多文件请改用 auth=token'
    )
  }
  await navigateAndWait(cdp, 'https://gist.github.com/')
  await reloadIfSessionStale(cdp, 'https://gist.github.com/')
  if (!(await waitForSelector(cdp, '#new_gist'))) {
    throw new Error('新建 gist 页面未就绪（#new_gist 表单不存在）——请确认浏览器已登录 GitHub')
  }

  await evaluate(cdp, setInputExpression('input[name="gist[description]"]', args.description ?? ''))
  await evaluate(cdp, setInputExpression('input[name="gist[contents][][name]"]', files[0].path))
  await evaluate(cdp, setInputExpression('textarea[name="gist[contents][][value]"]', files[0].content))
  await evaluate(cdp, `(() => {
    const r = document.querySelector('input[name="gist[public]"][value="${args.visibility === 'secret' ? '0' : '1'}"]');
    if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); return true; }
    return false;
  })()`)
  const submitted = await evaluate(cdp, `(() => {
    const btns = Array.from(document.querySelectorAll('#new_gist button[type="submit"]'));
    if (btns.length === 0) return false;
    btns[0].click();
    return true;
  })()`)
  if (!submitted) throw new Error('未找到 gist 提交按钮')

  const pattern = /^https:\/\/gist\.github\.com\/([^/]+)\/([^/?#]+)/
  const url = await waitForLocation(cdp, pattern)
  const match = url.match(pattern)
  if (match) {
    return {
      ok: true,
      mode: 'gist',
      id: match[2],
      url,
      usedAuth: 'session',
      message: `gist 已创建: ${url}`,
    }
  }
  const pageError = await evaluate(cdp, READ_PAGE_ERROR_EXPR).catch(() => null)
  throw new Error(
    `创建 gist 失败: ${pageError ?? '提交后未跳转到 gist 页面（请查看浏览器窗口中的页面提示）'}`
  )
}

/** 判断错误是否为 GitHub 会话横幅（"You signed in with another tab"）。 */
function isSessionBannerError(error) {
  const text = error && error.message ? error.message : String(error)
  return text.includes('You signed in with another tab') || text.includes('Reload to refresh your session')
}

/** 重启插件自有的浏览器进程（专用配置目录保留登录态），并把新连接写回 state。 */
async function relaunchOwnedBrowser(state) {
  const port = state.port
  disconnectBrowser(state)
  // 等待旧进程释放调试端口，避免连回正在退出的浏览器
  await waitPortFree(port)
  try {
    const result = await connectBrowser({ port, launch: true, timeoutMs: DEFAULT_CONNECT_TIMEOUT_MS })
    Object.assign(state, {
      cdp: result.cdp,
      port: result.port,
      browser: result.browser,
      version: result.version,
      targetId: result.targetId,
      child: result.child,
      profile: result.profile,
      githubUser: result.githubUser,
      githubLoggedIn: result.githubLoggedIn,
    })
    return true
  } catch {
    return false
  }
}

async function publishViaSession(state, args) {
  if (!state.cdp) {
    throw new Error(
      '未连接浏览器。请先调用 github_browser_connect（会打开/连接浏览器并确认 GitHub 登录），再以 auth=session 发布。'
    )
  }
  const cdp = state.cdp
  const mode = args.mode

  if (mode === 'file') {
    throw new Error(
      'file 模式需要 token 认证：GitHub 网页端没有稳定的文件提交接口。' +
        '请改用 github_publish 的 auth=token，并提供 token 参数或设置 GITHUB_TOKEN 环境变量（https://github.com/settings/tokens）。'
    )
  }

  if (mode === 'repo') {
    try {
      return await createRepoViaUi(cdp, args, state.githubUser)
    } catch (error) {
      // 会话横幅在多次重试后仍持续 = 浏览器进程内会话状态卡死：
      // 重启插件自有的浏览器（登录态在专用配置目录，保留）后重试一次
      if (isSessionBannerError(error) && state.child) {
        if (await relaunchOwnedBrowser(state)) {
          return await createRepoViaUi(state.cdp, args, state.githubUser)
        }
      }
      throw error
    }
  }
  if (mode === 'gist') return createGistViaUi(cdp, args)

  throw new Error(`不支持的发布模式: ${mode}`)
}

function stripHtml(text) {
  return String(text).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

// ---------------------------------------------------------------- token 发布（REST API）

async function githubApi(token, path, init = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': USER_AGENT,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  })
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    /* 非 JSON */
  }
  if (!res.ok) {
    const message = data?.message ?? stripHtml(text).slice(0, 300) ?? `HTTP ${res.status}`
    throw new Error(`GitHub API ${res.status}: ${message}`)
  }
  return { status: res.status, data }
}

function encodeRepoPath(filePath) {
  return String(filePath)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

async function publishViaToken(args) {
  const token = (args.token ?? process.env.GITHUB_TOKEN ?? '').trim()
  if (!token) {
    throw new Error(
      '缺少 GitHub token：请传入 token 参数，或设置 GITHUB_TOKEN 环境变量。' +
        '令牌在 https://github.com/settings/tokens 创建（仓库内容读写需要 repo 权限）。'
    )
  }
  const mode = args.mode

  if (mode === 'repo') {
    const name = (args.name ?? '').trim()
    if (!name) throw new Error('repo 模式需要 name 参数（仓库名）')
    const org = (args.org ?? '').trim()
    const body = {
      name,
      description: args.description || undefined,
      private: args.visibility === 'private',
      auto_init: !!args.autoInit,
    }
    const { data } = await githubApi(token, org ? `/orgs/${encodeURIComponent(org)}/repos` : '/user/repos', {
      method: 'POST',
      body: JSON.stringify(body),
    })
    return {
      ok: true,
      mode: 'repo',
      owner: data.owner?.login ?? org,
      repo: data.name,
      url: data.html_url,
      usedAuth: 'token',
      message: `仓库已创建: ${data.html_url}`,
    }
  }

  if (mode === 'gist') {
    const files = {}
    for (const file of args.files ?? []) {
      files[file.path] = { content: file.content }
    }
    if (Object.keys(files).length === 0) throw new Error('gist 模式需要至少一个文件（files: [{path, content}]）')
    const body = {
      description: args.description || undefined,
      public: args.visibility !== 'secret',
      files,
    }
    const { data } = await githubApi(token, '/gists', { method: 'POST', body: JSON.stringify(body) })
    return {
      ok: true,
      mode: 'gist',
      id: data.id,
      url: data.html_url,
      usedAuth: 'token',
      message: `gist 已创建: ${data.html_url}`,
    }
  }

  if (mode === 'file') {
    const owner = (args.owner ?? '').trim()
    const repo = (args.repo ?? '').trim()
    if (!owner || !repo) throw new Error('file 模式需要 owner 和 repo 参数')
    const files = args.files ?? []
    if (files.length !== 1) {
      throw new Error('file 模式每次提交一个文件：files 需恰好包含一项 {path, content}')
    }
    const filePath = files[0].path
    const contentsUrl = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodeRepoPath(filePath)}`
    const branchQuery = args.branch ? `?ref=${encodeURIComponent(args.branch)}` : ''

    if (args.delete) {
      const current = await githubApi(token, `${contentsUrl}${branchQuery}`)
      const body = { message: args.message ?? `Delete ${filePath}`, sha: current.data.sha }
      if (args.branch) body.branch = args.branch
      const { data } = await githubApi(token, contentsUrl, { method: 'DELETE', body: JSON.stringify(body) })
      return {
        ok: true,
        mode: 'file',
        action: 'delete',
        owner,
        repo,
        path: filePath,
        url: data.commit?.html_url,
        usedAuth: 'token',
        message: `已删除 ${owner}/${repo}: ${filePath}`,
      }
    }

    const content = Buffer.from(String(files[0].content), 'utf8').toString('base64')
    const body = { message: args.message ?? `Update ${filePath}`, content }
    if (args.branch) body.branch = args.branch
    let result
    try {
      result = await githubApi(token, contentsUrl, { method: 'PUT', body: JSON.stringify(body) })
    } catch (error) {
      // 更新已有文件需要 sha；GitHub 会以 422 拒绝缺少 sha 的 PUT
      if (!/GitHub API 422/.test(error.message)) throw error
      const current = await githubApi(token, `${contentsUrl}${branchQuery}`)
      body.sha = current.data.sha
      result = await githubApi(token, contentsUrl, { method: 'PUT', body: JSON.stringify(body) })
    }
    return {
      ok: true,
      mode: 'file',
      action: 'write',
      owner,
      repo,
      path: filePath,
      url: result.data.commit?.html_url,
      usedAuth: 'token',
      message: `已提交 ${owner}/${repo}: ${filePath}`,
    }
  }

  throw new Error(`不支持的发布模式: ${mode}`)
}

// ---------------------------------------------------------------- 渲染

function formatConnect(value) {
  if (!value.connected) return value.details ?? '未连接'
  const lines = [`已连接浏览器（${value.browser ?? 'unknown'}，调试端口 ${value.port}）`]
  if (value.githubLoggedIn) lines.push(`GitHub 已登录：${value.githubUser}`)
  else lines.push('GitHub 未登录：请在浏览器窗口中登录 GitHub，然后再次调用 github_browser_connect')
  if (value.launched) lines.push(`浏览器由插件启动，专用配置目录：${value.profileDir}（登录状态会保留）`)
  return lines.join('\n')
}

function formatPublish(value) {
  const lines = []
  if (value.url) lines.push(`URL: ${value.url}`)
  if (value.message) lines.push(value.message)
  lines.push(`模式: ${value.mode}，认证: ${value.usedAuth}`)
  return lines.join('\n')
}

// ---------------------------------------------------------------- 插件入口

export function apply(ctx) {
  const state = {
    cdp: null,
    port: null,
    browser: null,
    version: null,
    targetId: null,
    child: null,
    profile: null,
    githubUser: null,
    githubLoggedIn: false,
  }

  ctx.effect(() => () => {
    state.cdp?.close()
    if (state.child) {
      try {
        state.child.kill()
      } catch {
        /* noop */
      }
    }
  })

  ctx.tools.register(
    defineTool({
      name: 'github_browser_connect',
      description:
        '连接一个浏览器（Chrome DevTools 协议），用于后续以已登录的 GitHub 会话发布内容。' +
        '未发现调试端口时会自动启动 Edge/Chrome（专用配置目录，登录状态保留）。' +
        '连接后返回浏览器信息与 GitHub 登录状态；若未登录，请在打开的浏览器窗口里手动登录 GitHub 后再次调用本工具确认。',
      parameters: {
        port: { type: 'integer', description: '可选：浏览器调试端口（默认自动探测 9222-9224；探测不到且 launch 为 true 时自动启动）' },
        launch: { type: 'boolean', description: '可选：未发现调试端口时是否自动启动浏览器（默认 true）' },
        timeoutMs: { type: 'integer', description: '可选：连接超时毫秒数（默认 30000）' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            connected: { type: 'boolean', required: true },
            browser: { type: 'string' },
            port: { type: 'integer', required: true },
            githubUser: { type: 'string' },
            githubLoggedIn: { type: 'boolean', required: true },
            launched: { type: 'boolean', required: true },
            profileDir: { type: 'string' },
          },
        },
        render: (_args, value) => [{ type: 'text', text: formatConnect(value) }],
      },
      timeoutMs: 60_000,
      async execute(args) {
        // 关闭上一个插件标签页（减少 GitHub 会话横幅干扰），再重新连接
        if (state.targetId) await closeTarget(state.port, state.targetId)
        const oldPort = state.port
        disconnectBrowser(state)
        // 等待旧进程释放调试端口，避免连回正在退出的浏览器
        await waitPortFree(oldPort)
        const result = await connectBrowser({
          port: args.port,
          launch: args.launch !== false,
          timeoutMs: args.timeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS,
        })
        Object.assign(state, {
          cdp: result.cdp,
          port: result.port,
          browser: result.browser,
          version: result.version,
          targetId: result.targetId,
          child: result.child,
          profile: result.profile,
          githubUser: result.githubUser,
          githubLoggedIn: result.githubLoggedIn,
        })
        return {
          connected: true,
          browser: result.browser,
          port: result.port,
          ...(result.githubUser ? { githubUser: result.githubUser } : {}),
          githubLoggedIn: result.githubLoggedIn,
          launched: !!result.child,
          ...(result.profile ? { profileDir: result.profile } : {}),
        }
      },
    })
  )

  ctx.tools.register(
    defineTool({
      name: 'github_browser_disconnect',
      description:
        '断开浏览器连接。若浏览器由本插件启动（github_browser_connect 返回 launched=true），会一并关闭该浏览器进程；' +
        '登录状态保存在专用配置目录，下次连接仍在。',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            disconnected: { type: 'boolean', required: true },
            hadConnection: { type: 'boolean', required: true },
            killedLaunchedBrowser: { type: 'boolean', required: true },
          },
        },
        render: (_args, value) => [
          {
            type: 'text',
            text: value.hadConnection
              ? value.killedLaunchedBrowser
                ? '已断开连接并关闭插件启动的浏览器'
                : '已断开连接（浏览器由外部启动，未关闭）'
              : '当前没有活动连接',
          },
        ],
      },
      timeoutMs: 10_000,
      execute() {
        const result = disconnectBrowser(state)
        return { disconnected: true, ...result }
      },
    })
  )

  ctx.tools.register(
    defineTool({
      name: 'github_publish',
      description:
        '把内容发布到 GitHub。mode：repo（创建仓库）、gist（创建 gist）、file（向已有仓库提交/更新/删除文件）。' +
        'auth=session 使用已连接浏览器的 GitHub 登录会话（先调用 github_browser_connect；适用于 repo/gist）。' +
        'auth=token 使用个人访问令牌（token 参数或 GITHUB_TOKEN 环境变量；file 模式必须用 token）。' +
        'repo 模式：name 必填，visibility=public|private（默认 public），org 指定组织，autoInit 同时创建 README。' +
        'gist 模式：files=[{path, content}]，visibility=public|secret（默认 public）。' +
        'file 模式：owner/repo 必填，files 恰好一项 {path, content}，message 为提交信息，branch 可选，delete=true 删除文件。',
      parameters: {
        mode: { type: 'string', required: true, description: '发布模式：repo | gist | file' },
        auth: { type: 'string', description: '认证方式：session（浏览器会话；repo/gist 默认）| token（file 默认）' },
        name: { type: 'string', description: 'repo 模式：仓库名（必填）' },
        description: { type: 'string', description: '描述（repo/gist）' },
        visibility: { type: 'string', description: 'repo: public|private（默认 public）；gist: public|secret（默认 public）' },
        org: { type: 'string', description: 'repo 模式：在指定组织下创建仓库（仅 auth=token 支持；session 模式会拒绝 org）' },
        autoInit: { type: 'boolean', description: 'repo 模式：同时创建 README.md' },
        owner: { type: 'string', description: 'file 模式：仓库属主（用户名或组织）' },
        repo: { type: 'string', description: 'file 模式：仓库名' },
        branch: { type: 'string', description: 'file 模式：目标分支（默认仓库默认分支）' },
        files: {
          type: 'array',
          description: '文件列表，每项 {path, content}。gist 模式可多项；file 模式恰好一项',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              path: { type: 'string', required: true },
              content: { type: 'string', required: true },
            },
          },
        },
        message: { type: 'string', description: 'file 模式：提交信息' },
        delete: { type: 'boolean', description: 'file 模式：删除该文件而非写入' },
        token: {
          type: 'string',
          description:
            '可选：GitHub 个人访问令牌。注意：工具参数会写入会话记录，请不要在对话里贴 token——优先设置 GITHUB_TOKEN 环境变量（不落盘）',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ok: { type: 'boolean', required: true },
            mode: { type: 'string', required: true },
            usedAuth: { type: 'string', required: true },
            message: { type: 'string', required: true },
            url: { type: 'string' },
            id: { type: 'string' },
            owner: { type: 'string' },
            repo: { type: 'string' },
            path: { type: 'string' },
            action: { type: 'string' },
          },
        },
        render: (_args, value) => [{ type: 'text', text: formatPublish(value) }],
      },
      timeoutMs: 120_000,
      async execute(args) {
        const auth = args.auth ?? (args.mode === 'file' ? 'token' : 'session')
        if (auth === 'token') return publishViaToken(args)
        if (auth === 'session') return publishViaSession(state, args)
        throw new Error(`不支持的认证方式: ${auth}`)
      },
    })
  )
}

// 供测试/复用使用的内部接口（Loader 只读取 name/inject/apply，多余导出不影响加载）
export const internals = {
  CdpConnection,
  connectBrowser,
  disconnectBrowser,
  detectGithubUser,
  evaluate,
  findBrowserExecutable,
  browserProfileDir,
  pageFetchExpression,
  publishViaSession,
  publishViaToken,
}
