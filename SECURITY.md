# Security Policy

## Supported versions

Security fixes are applied to the latest release and the current `main` branch. Older builds may not receive fixes.

## Reporting a vulnerability

Do not disclose vulnerability details in a public issue, discussion, pull request, or log attachment.

Use GitHub's private vulnerability reporting option from the repository's **Security** tab when available. Otherwise, contact the maintainer through the contact method on their GitHub profile and request a private channel before sending technical details.

Include the affected version or commit, operating system and Node.js version, impact, prerequisites, minimal reproduction steps, and relevant logs. Remove tokens, API keys, browser profile paths, usernames, session contents, and other personal data first. Allow time to confirm the report and coordinate a fix before public disclosure.

## Security-sensitive areas

- Token handling: the `token` argument to `github_publish` is written to the conversation record; prefer `GITHUB_TOKEN` environment variables. Tokens must never be logged, rendered in tool output, or echoed in error messages.
- Browser profile: the dedicated browser profile directory (`$DSH_HOME/browser-profiles/github`) contains GitHub login state. It must never be committed, zipped into a release artifact, or shared.
- CDP connections: the plugin connects only to localhost debug ports (9222-9225). Connecting to a browser launched with `--remote-allow-origins` restrictions or an unknown local port is out of scope and should be rejected by the plugin.
- Page automation: form values (repo names, gist content, commit messages) are injected into the GitHub web UI via DOM APIs. Values are not treated as code, but keep them as plain text and never pass untrusted input that relies on execution semantics.
- Published content: `github_publish` creates real external resources (repos, gists). Automation and test flows must use clearly identifiable test names and clean up after themselves.
- Demonstrating that a user-provided repo or file name appears in a GitHub URL is not, by itself, a vulnerability.
