# 聊天模式 · Chat Mode

给 [DeepSeek Harness](https://github.com/deepseek-ai) 增加一个「聊天模式」Agent 预设：**默认不挂载任何工具**，模型只能回文字；同时用一个小插件把宿主全局注册或 Agent 作用域动态注册的工具都隐藏掉（包括内置 CUA 的 `cua_run_code`）。系统提示词只保留一段极短文本，尽量降低 token 消耗。

billion-context 的上下文压缩工具是否放行，以及聊天模式使用的系统提示词，都在**设置 → 聊天模式**里配置：短对话关掉工具更省 token，长对话打开压缩更划算。

> 当前版本 **2.0.1** 适配 DeepSeek Harness **0.3.0-rc.2**（`engines.dsh: ^0.3.0-rc.2`）。它使用 0.3 的预设作用域工具根（`tools.setRoot()`），不兼容 0.2.x；旧版请使用 [v1.3.1](https://github.com/hemuandy/dsh-chat-mode/releases/tag/v1.3.1)。

## 它做了什么

预设 `chat` 内部只挂载两行；另外有一个**包根入口** `@local/dsh-chat-mode`（空插件 `index.js`）。它不注册任何能力，只用于让 DSH 的客户端扫描器发现本包的 `client.js`——扫描器只认精确的包根 Loader 行，子路径行（`/settings`、`/no-tools`、`/prompt`）不会触发客户端加载。设置页本身是另一个全局插件行。

1. `@local/dsh-chat-mode/no-tools`：在预设作用域内用 `ctx.tools.setRoot()` 安装一个只读过滤用的工具根。DSH 0.3 的 `tools.restrict()` 只屏蔽继承来的工具，管不到 Agent 自己在作用域里注册/包含的工具，所以 2.0.1 改为过滤工具的最终可见列表。**允许名单**只包含 billion-context 的工具，因此宿主全局工具（shell、文件读写、IM、Blender 等）、内置 CUA 的 `cua_run_code` 以及以后新注册的工具都不会出现。
   - 开关**关闭**（默认）：所有工具都隐藏，包括 billion-context 和 CUA。
   - 开关**打开**：只放行当前已经存在的 billion-context 压缩/上下文工具：
     - `acp_*`（如 `acp_status`、`acp_cache`、`acp_read_original_image`）
     - `compress`、`decompress`、`search_context`

   如果机器上没装 billion-context，这些名字根本不存在，因此即使开关打开也仍然是纯聊天模式。
2. `@local/dsh-chat-mode/prompt`：通过 `ctx.systemPrompt.section()` 注册一个 `complete: true` 的提示词段落。它读取设置页保存的文本，因此这段文本就是完整系统提示词，压掉默认身份、工具说明、技能目录等段落；同时调用 `suppressRuntimeContext()` 关闭可选的运行时上下文快照。

提示词是动态读取的：保存后**下一轮对话**生效，不需要重启。工具根在每次查询时读取当前开关，晚到的工具也经过同一个过滤；保存开关时会发出 `tools/change`，客户端工具目录随即刷新，所以切换开关是即时生效的。

## 设置页

打开 **设置 → 聊天模式**（侧边栏新增的一页），可以：

- **启用 billion-context 工具**：关闭时 chat 模式不加载压缩/上下文工具，短对话更省 token；开启后长对话可用压缩节省上下文。
- **系统提示词**：编辑聊天模式唯一的系统提示词，保存后下一轮生效；可一键恢复默认提示词。

两个字段都是 volatile 配置，保存时通过 revision fencing 写入 profile 中 `chat-mode-settings` 行的 Config，重启后仍保留。

## 安装

```bash
git clone https://github.com/hemuandy/dsh-chat-mode.git
```

在 DeepSeek Harness 插件管理器里选择这个本地目录安装（或调用 `plugin_manager install_bundle`，目标为绝对路径）。本地目录会以 `link:` 依赖接入，**安装后需要重启一次 DeepSeek Harness**，预设、设置行和侧边栏入口才会加载。之后**先选择「聊天模式」，再新建会话**；模式切换只对下一个新会话生效，不会改写已经打开的会话。

插件目录里会有 `node_modules/`（由 `@deepseek-ai/schemastery` 提供 Config，`@deepseek-ai/cosmokit` 提供 volatile 支持）。本地克隆请先在插件目录执行 `pnpm install`；从 GitHub 安装时包管理器会处理 `dependencies`。

## 从 1.x 升级到 2.0

1. 先更新 DeepSeek Harness 到 0.3.0-rc.2 或更新的兼容版本。
2. 更新插件并重启；设置页里的开关与提示词仍保存在原来的 `chat-mode-settings` 配置行中，会继续沿用。
3. 在 0.3.0-rc.2 上，`schemas()` 已被删除；2.0.0 改用新工具接口，2.0.1 又改为预设作用域工具根，所以「关闭时零工具、打开时只放行 billion-context」的既有行为不变，同时补上了对 `cua_run_code` 等 Agent 作用域工具的屏蔽。

## 从 0.2.x 升级

- 2.0.x 不再调用 0.2.x 的 `ctx.tools.schemas()` 与 `restrict({ deny })`；请勿把 2.0.x 装到 0.2.x 上（`engines.dsh` 会提示不兼容）。

## 验证

1. 模式列表出现「聊天模式」。
2. **设置 → 聊天模式** 出现独立页面，含工具开关和系统提示词输入框。
3. 开关关闭时，新会话没有文件读写、shell、网络、CUA 等工具；开关打开且装了 billion-context 时，只多出压缩类工具。
4. 系统提示词只保留设置页里的文本（外加宿主强制注入的最小上下文，例如工作目录）。

## 注意

- 该预设改变的是 Agent 的插件组成与工具可见性，**不是安全沙箱**；它管的是「模型有没有工具」，不限制 Harness 本身的文件权限。
- 已有会话保留创建时的插件组成；切换到聊天模式请新建会话。
- 开关默认关闭：短对话不必为压缩工具和压缩指令付出 token；对话变长后再打开压缩更划算。
- 允许名单是代码里的常量（`lib/no-tools.js` 的 `ALLOWED_EXACT` / `acp_*` 前缀）。要放行别的工具，修改后重启即可。

## 开发

```bash
node --test --test-isolation=none
```

测试覆盖 DSH 版本下限、默认关闭、打开、即时切换、晚注册工具、无工具、billion-context 缺失、Config 的 volatile 元数据，以及提示词段落的动态读取。

`test-agent-tool.js` 是端到端测试用的假工具源：它在 `agent/created` 里向 `agent.ctx.tools` 注册一个 `cua_run_code`，用来复现 CUA 的同作用域注册方式。它不会由 `cordis.patch.yml` 自动挂载，只有测试启动补丁显式加入时才会运行。

## License

MIT
