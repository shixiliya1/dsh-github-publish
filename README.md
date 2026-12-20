# dsh-github-publish

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

让 DeepSeek Harness 通过**浏览器会话**发布内容到 GitHub 的插件。

- `github_browser_connect`：通过 Chrome DevTools 协议（CDP）连接浏览器（自动探测 9222-9224，未发现时自动启动 Edge/Chrome 专用实例），确认 GitHub 登录状态
- `github_browser_disconnect`：断开连接；若浏览器由插件启动则一并关闭（登录状态保留在专用配置目录）
- `github_publish`：发布内容 —— `repo`（创建仓库）/ `gist`（创建 gist）/ `file`（向已有仓库提交/更新/删除文件）
  - `auth=session`：用已连接浏览器的 GitHub 登录会话（repo/gist 模式，无需任何令牌）
  - `auth=token`：用 GitHub 个人访问令牌（`token` 参数或 `GITHUB_TOKEN` 环境变量；file 模式必须用 token）

零外部依赖：CDP 客户端只用 Node 内置的 `WebSocket` / `fetch` / `child_process`。

## DSH 0.1.3 Alpha

本仓库的 `v0.2.0` 发布包面向官方 `dsh-v0.1.3-alpha.1` 源码构建。该 alpha 尚未发布到 npm，因此请先在官方源码 tag 目录完成 `pnpm install`，再安装预构建包：

```powershell
pnpm dsh plugin --profile web add https://github.com/shixiliya1/dsh-github-publish/releases/download/v0.2.0/dsh-github-publish-0.2.0.tgz
```

包内含标准 `cordis.patch.yml`，不再需要手动修改 profile 补丁层。源码安装可固定到 `github:shixiliya1/dsh-github-publish#v0.2.0`；由于 alpha 内部包不在 npm，优先使用上面的预构建发布包。

## 工作原理

1. **连接浏览器**：CDP 探测本地调试端口（9222-9224）；找不到就自动启动 Edge/Chrome，
   使用专用配置目录（`$DSH_HOME/browser-profiles/github`，登录状态跨会话保留），
   并带 `--remote-allow-origins=*` 与 `--remote-debugging-port`。重连时会关闭上一个插件标签页，
   并注销 github.com 的 service worker（后台轮询会轮换 `_gh_sess` cookie、随机触发会话横幅，注销后流程稳定）。
2. **确认登录**：在专用标签页打开 `https://github.com/`，读取
   `<meta name="user-login">`（新 UI）/ `a[data-login]`（旧 UI）判断登录用户。
3. **发布（session，UI 驱动）**：GitHub 2025 年起网页端改为 React 前端，旧表单契约
   （`POST /repositories`、gist JSON XHR）已失效。插件改为像真人一样操作页面：
   - `repo`：填 `#repository-name-input`（React 原生 setter + input/change 事件）、
     可见性下拉选 Private/Public、ToggleSwitch 开 README、点 Create repository，
     轮询跳转到新仓库页即成功；创建前先检查同名仓库（已存在直接快速失败），
     提交后未观察到跳转时用页面 fetch 兜底验证仓库是否已创建
   - `gist`：填 `#new_gist` 表单（描述、文件名、内容、public radio）后原生提交
   - 会话横幅（"You signed in with another tab"）出现时自动刷新重试（最多 3 次）；
     横幅持续时若浏览器由插件启动会自动重启浏览器重试一次
   - `file`（token）：REST API `PUT /repos/{owner}/{repo}/contents/{path}`（自动处理已有文件的 sha）
   - `repo` / `gist`（token）：REST API `POST /user/repos`、`/gists`

> 说明：GitHub 网页端没有稳定的文件提交接口，所以 `file` 模式走 REST API，必须用 token；
> repo/gist 走浏览器会话即可，适合不想管理令牌的场景。
> 安全提示：`token` 参数会写入会话记录，不要在对话里贴 token——优先用 `GITHUB_TOKEN` 环境变量。

## 安装

```powershell
# 1) 把插件复制到 DSH Desktop 的 web profile，并写入 profile 补丁层
powershell -ExecutionPolicy Bypass -File install.ps1

# 2) 让运行中的 GUI 生效：
#    新开一个会话即可看到工具；若没有，在 DSH Desktop 托盘菜单点「重启 Harness」。
```

安装脚本做两件事：

1. 复制 `lib/`、`package.json` 到
   `%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-github-publish`
   （与官方 `@deepseek-ai/*` 包共享 `profiles\node_modules` 的依赖解析，这也是所有社区插件的加载方式）
2. 在 `profiles\web\cordis.patch.yml` 追加（幂等）：

   ```yaml
   - insert:
       - id: github-publish
         name: file:///C:/Users/xili/AppData/Roaming/dsh-desktop/harness/profiles/web/node_modules/dsh-github-publish/lib/index.js?v=12
   ```

   > 加载形式说明：用 file:// URL + `?v=N` 查询参数是为了绕过 Node ESM 模块缓存
   > （裸包名加载后，改代码不会热重载；bump `?v=` 即可让 HMR 重新加载）。
   > 重启 harness 后同样生效，这是长期推荐的加载形式。

卸载：从 `cordis.patch.yml` 删除该 insert 条目，删除 `node_modules\dsh-github-publish` 目录。

## 使用（在 GUI 里直接说）

```
连接浏览器，发布到 GitHub
```

模型会自动依次调用 `github_browser_connect` → `github_publish`。也可以精确指定：

1. 调用 `github_browser_connect`（会弹出浏览器窗口）
2. 在浏览器里登录 GitHub（只需一次，之后登录状态保留）
3. 再次调用 `github_browser_connect` 确认「GitHub 已登录」
4. 调用 `github_publish`：

- 创建仓库（用浏览器会话）：
  `mode=repo, name=my-repo, description=..., visibility=public, autoInit=true`
- 创建 gist（用浏览器会话）：
  `mode=gist, files=[{path: notes.md, content: ...}], visibility=secret`
- 提交文件到已有仓库（用 token）：
  `mode=file, owner=xxx, repo=yyy, files=[{path: docs/a.md, content: ...}], message=...`
  或删除：`delete=true`
- 创建仓库（用 token）：`mode=repo, name=..., auth=token, token=ghp_...`

令牌在 https://github.com/settings/tokens 创建（仓库内容读写需要 `repo` 权限），
也可设置 `GITHUB_TOKEN` 环境变量。

## 验证

测试前置依赖已随仓库内置（`node_modules/` 已 vendor，约 1.9 MB）：clone 后无需 `npm install` 即可直接跑全部测试；`package-lock.json` 同步保留，需要重装时可 `npm ci` 精确复现。

```bash
# 冒烟：模块形态 + 3 个工具注册（用真实 defineTool 编译 schema）
node test/smoke.mjs

# CDP open/close 竞态：open 挂起时 close，open 应立即 reject
node test/cdp-close-race.mjs

# 端到端：完整 CDP 管线（会弹出浏览器窗口，随后自动关闭）
node test/connect.mjs [port]

# 真实发布测试（会弹出浏览器并等待你登录 GitHub）：
# 创建 secret gist + private repo，验证产物可访问后保留浏览器供人工确认
node test/publish-live.mjs [--gist-only]
```

> 注意：`test/subpath-query-test.mjs` 预期输出 FAIL（`ERR_PACKAGE_PATH_NOT_EXPORTED`）——
> 它验证的是带 query 的裸包名子路径导入，而本包 `exports` 未声明 `./lib/index.js` 子路径；
> 实际安装走 `file://` URL 加载，不受影响。该测试用于记录此边界，退出码仍为 0。

另附 `test/probe/`：一个零依赖探针插件，通过 `--patch` overlay 挂到任意 profile，
启动 4 秒后打印全局工具清单并在 harness 内真实调用 `github_browser_connect`：

```bash
dsh --patch test/probe/probe.yml --profile web --port 46001
# 输出: PROBE_TOOLS: [..., "github_browser_connect", "github_browser_disconnect", "github_publish"]
#       PROBE_CONNECT_RESULT: {"connected":true, ...}
```

## 已验证（本机实测）

- [x] 插件被真实 Loader 加载（与 dsh-specflow 等社区插件同机制）
- [x] 3 个工具注册成功，schema 校验通过
- [x] `github_browser_connect` 完整管线：启动 Edge → CDP 连接 → 导航 github.com → 登录检测 → 注销 github.com service worker
- [x] **真实发布（浏览器会话，用户 shixiliya1）**：
  - gist（secret）×2 ✓（测试产物已清理）
  - repo（private + README）×1 ✓（测试产物已清理）
  - 修复后连测：repo ×2（dsh-fix-verify、dsh-fix-stability-2）+ gist ×1，全部成功（测试产物已清理）
- [x] 已存在仓库名 → 前置检查快速失败（不提交表单）
- [x] CDP open/close 竞态：close 后 open 立即 reject（334ms，不挂 20s 超时）
- [ ] file 模式（token）：需要 GITHUB_TOKEN，尚未实测

## 已知边界

- 连接用户自行启动的浏览器时，该浏览器必须以 `--remote-debugging-port=9222` 启动且未加
  `--remote-allow-origins` 限制（M111+ 的 Chrome 会拒绝非浏览器 Origin 的 WebSocket；插件自动启动的实例不受影响）
- `file` 模式必须用 token（网页端无稳定提交接口）
- session 模式的 gist 一次只支持一个文件；多文件请用 `auth=token`
- session 模式的 repo 暂不支持指定组织（owner 是 React 下拉菜单）；请用 `auth=token`
- 浏览器里同时开多个 GitHub 标签页可能触发会话横幅（自动重试已内置；横幅持续时重启浏览器即可）

## 许可证

[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)。

贡献即表示你同意以本仓库的 [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE) 许可你的贡献；参与讨论请遵守 [Code of Conduct](CODE_OF_CONDUCT.md)。

## 发布

```bash
npm pack   # 生成 dsh-github-publish-0.2.0.tgz（含 lib/）
git tag -a v0.2.0 -m "v0.2.0"
git push origin v0.2.0
gh release create v0.2.0 .\dsh-github-publish-0.2.0.tgz --verify-tag --title "dsh-github-publish v0.2.0" --generate-notes
```
