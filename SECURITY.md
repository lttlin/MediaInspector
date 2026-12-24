# Security and privacy

MediaInspector requires no API keys to run locally. Keep secrets outside the project directory. Anything placed in browser code, public assets or a client build may be visible to others.

Vite is configured to skip `.env` files and to expose no prefixed environment variables to the client. The production build publishes only the static files listed in `vite.config.ts` from `public/`. Keep local files out of this folder, including during development.

Use the included sample or a synthetic file. Reports and media may contain identifying file names, device details, timestamps or location data. Inspect the report and screenshot before sharing either.

## Reporting a problem

For sensitive findings, use **Security → Report a vulnerability** if available. Otherwise, ask the maintainer for a private channel without posting details. Use synthetic samples and redact access tokens, personal paths and account details from logs. If a real credential was exposed, revoke it at the provider and replace it promptly.

## 安全与隐私

MediaInspector 在本地运行无需 API 密钥。请把密钥保存在项目目录以外。浏览器代码、公开素材和前端构建文件中的信息可能对他人可见。

Vite 跳过 `.env` 文件，也不向前端暴露带前缀的环境变量。生产构建只从 `public/` 发布 `vite.config.ts` 中列出的静态文件。开发时也请勿把本机私有文件放入该目录。

请用内置样例或合成文件复现。报告和媒体文件可能含有文件名、设备信息、时间或位置，分享报告或截图前请先检查。

如发现敏感问题，请优先使用 GitHub 的私密漏洞报告功能。若该功能未开启，请先联系维护者获取私密沟通渠道，不要公开细节。请使用虚构样例，并从日志中移除访问令牌、个人路径和账号信息。若真实凭据曾经公开，请及时在服务商处撤销并更换。
