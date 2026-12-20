# Contributing to dsh-github-publish

Contributions to code, documentation, translations, and reproducible bug reports are welcome.

## Before you start

- Use Node.js 22 or newer.
- Search existing issues and pull requests before opening a duplicate.
- Report vulnerabilities according to [SECURITY.md](SECURITY.md), not in a public issue.
- Never include GitHub tokens, API keys, browser profiles, or session data in issues, PRs, or commits.
- Test resources created on GitHub during development (repos, gists) must be cleaned up or clearly marked as test artifacts.

## Local setup

```bash
git clone https://github.com/shixiliya1/dsh-github-publish.git
cd dsh-github-publish
# 测试前置依赖已随仓库内置（node_modules 已 vendor），clone 后无需安装即可跑测试
```

To reinstall dependencies from the lockfile instead: `npm ci`.

## Making a change

1. Fork the repository and create a focused branch from `main`.
2. Keep each change limited to one purpose.
3. Preserve the security boundary: tokens stay out of logs and tool outputs, browser profiles are never committed, and CDP connections stay local.
4. Add or update tests under `test/` for changed behavior.
5. Use clear commit messages; short prefixes such as `feat:`, `fix:`, and `docs:` are preferred.

## Checks

```bash
# 冒烟：模块形态 + 3 个工具注册（不需要浏览器）
node test/smoke.mjs

# CDP open/close 竞态（不需要浏览器）
node test/cdp-close-race.mjs

# 端到端连接（会弹出浏览器窗口，随后自动关闭）
node test/connect.mjs

# 真实发布测试（会弹出浏览器并等待登录，创建 secret gist + private repo）
node test/publish-live.mjs [--gist-only]
```

Run the browser-dependent tests before submitting changes to CDP handling, form automation, or session logic. Clean up any real gists/repos created during testing.

## Pull requests

Explain what changed, why it changed, how it was verified, and any GitHub page-structure assumptions the change relies on (GitHub's web UI changes frequently; note the page state you tested against). Include screenshots for UI-visible behavior and note any documentation still required.

By contributing, you agree that your contribution is licensed under the repository's [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE). Follow the [Code of Conduct](CODE_OF_CONDUCT.md).
