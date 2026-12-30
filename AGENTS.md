# 项目协作约定

- 用户要求：每次完成修改并通过相关验证后，自动提交并推送到 GitHub，无需再次询问。提交仅包含本次任务的修改，保留用户已有的其他改动；不要强制推送。
- 使用现有检出目录，不要自行创建 Git worktree。
- 项目默认使用浏览器 IndexedDB；已移除仓库内置 Cloudflare Workers/D1/R2 后端，仅保留内置 Official（`https://yua.im`）与用户自定义的 `/api/canvas-sync` 后端同步。未连接云端时保留本地模式。
- 修改后运行 `npm run build`（自动包含 `npm run check:chrome` 卡片壳层样式契约检查）。涉及交互或存储的修改运行 `npm test`；涉及 Pages 的修改验证 `/yua-canvas/` 子路径下的生产构建和资源加载；新增组件类型须在 `tests/card-chrome-integrity.spec.ts` 注册对应样本并通过契约测试。

- 用户要求：work 已合并回 main；后续修改直接在 main 提交并推送，无需再次询问。
- 快捷键约定：当提到快捷键且用户说明是 Cmd 相关快捷键（如 Cmd+S、Cmd+K 等）时，默认为在 macOS 系统中使用 Cmd（metaKey），在 Windows（及非 macOS）系统中使用 Ctrl（ctrlKey）；代码实现与快捷键文案/提示均须遵守该跨平台规则。
- 架构与改动原则：所有修改必须先对原有实现进行确认，必要时主动提出方案与质疑，而不总是盲目按用户想法实现不合理的逻辑；禁止堆砌大量补丁代码，优先通过统一、收口的架构重构实现一致表现。
