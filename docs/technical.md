# 技术细节

[English](technical.en.md) | 中文

[README](../README.md) 只保留简介、安装、预览与使用；本文档收录存储布局、文件格式、配置项、开发方式、兼容性与已知边界。

## 卡片操作区示意

```
┌─────────────────────────┊──────────────┐
│ 便签标题                 ┊  ☆    ⧉    ↓   │
│ 一行摘要                  ┊  ⊕    🗑        │
│ [工作区] 14:20          ┊                │
└─────────────────────────┴──────────────┘
   ☆ 收藏（同组内置顶）
   ⧉ 浮窗打开（可拖动 / 缩放）
   ↓ 插入到输入框
   ⊕ 切换全局 / 工作区
   🗑 移到回收站（二次确认）
```

## 存储

便签分两处存放，各自带一个回收站：

| 类型 | 位置 | 说明 |
|---|---|---|
| 工作区便签（`scope: session`） | `<会话工作目录>/.dsh-notes/` | 整个工作区共享，可随项目备份、纳入版本管理 |
| 全局便签（`scope: global`） | `~/.dsh/sticky-notes/notes/` | 所有项目共享 |
| 工作区回收站 | `<会话工作目录>/.dsh-notes/.trash/` | 本工作区删除的便签，只有本工作区可见 |
| 全局回收站 | `~/.dsh/sticky-notes/notes/.trash/` | 全局删除的便签，所有项目可见 |

> 1.7.0 起包名改为 `dsh-jingjing-sticky-notes`；上表的存储目录和插件内部 id 保持不变，已有便签不受影响。

会话工作目录取自会话头（`SessionHeader.cwd`，即创建会话时的工作区路径）。

- **工作区视图**：当前工作区目录下**所有会话**的便签（不再按 `sessionId` 过滤），外加旧版本落在全局目录、但按来源会话能定位到本工作区的便签；
- **会话视图**：再按 `sessionId` 过滤到当前会话；
- **全局视图**：只显示 `scope: global` 的便签；
- 「设为全局 / 工作区」会把文件在两个目录之间移动；归档标记来自 DSH 工作区注册表的 `archivedSessionIds`（已归档会话 ID 集合），这个环境读不到时不显示标记、也不提供批量清理。

```
D:\Projects\某个项目\.dsh-notes\             # 工作区便签（目录名可配置）
├── 2026-10-21-问题列表-7f3a9c1d2e4b.md
└── .trash\                                 # 本工作区回收站
    └── 2026-10-20-旧便签-4c2e1a9b8d7f.md

C:\Users\<你>\.dsh\sticky-notes\notes\        # 全局便签
├── 2026-10-21-通用约定-9a1c2b3d4e5f.md
└── .trash\                                 # 全局回收站
```

### 文件格式

```markdown
---
id: "7f3a9c1d2e4b"
title: "问题列表"
scope: session
favorite: false
sessionId: "session-...."
sessionTitle: null
createdAt: 1761000000000
updatedAt: 1761000000000
trashedAt: 1761000009999
---

正文（原样保存的 Markdown）
```

- `scope`：`session`（工作区可见）| `global`（全局可见）；
- `favorite`：`true` 时在同一分组内排最前，旧文件没有该键时按 `false` 处理；
- `sessionId`：来源会话，用于分组与「已归档」标记；即使改为 `global` 也会保留；
- `trashedAt`：只在回收站里的文件上出现，表示移入回收站的时间；恢复时自动移除；
- 手改 frontmatter 后，下次刷新列表即生效；损坏的文件会被跳过，不影响其它便签；
- 旧版本把工作区便签也存在全局目录里，这些便签照常显示（当前会话可见，能定位工作区时并入工作区视图），改动或切换可见性时会自动落到项目目录；
- 建议把 `.dsh-notes/` 加进项目的 `.gitignore`（想随项目提交就别加；回收站也在里面）。

### 配置

在 profile 的 `cordis.patch.yml` 里覆盖这一行（patch 会整体替换 `config`，所以键要写全）：

```yaml
- id: sticky-notes
  config:
    directory: ''                    # 全局便签目录；留空 = $DSH_HOME/sticky-notes/notes
    projectDirectory: '.dsh-notes'   # 工作区便签目录（scope: session），相对会话工作目录
    maxNotes: 2000
```

| 键 | 默认值 | 说明 |
|---|---|---|
| `directory` | `''` | 全局便签目录；留空用 `$DSH_HOME/sticky-notes/notes` |
| `projectDirectory` | `.dsh-notes` | 工作区便签目录（`scope: session`），相对会话工作目录；只接受相对路径 |
| `maxNotes` | `2000` | 便签数量上限（写入时检查） |

`projectDirectory` 若写成绝对路径或包含 `..`，会回落到默认的 `.dsh-notes`。

## 公式渲染

正文里的标准 LaTeX 用 KaTeX 0.18.7 排版，版本与 DSH 宿主页面加载的一致。KaTeX 的 JS（官方 `dist/katex.min.js`）内联在 `client.js` 里；CSS 用同版官方 `katex.min.css` 去掉全部 `@font-face` 后的版本，字体不随插件分发，直接复用宿主页面已加载的同版 KaTeX 字体（20 个 `@font-face`，字体家族名不变）。宿主没有这些字体时，公式回退成衬线字形，仍然可见，也不会报错。脚本和样式都是静态内联，运行时零依赖、零网络请求。

内联体积（2026-10-31 实测，`client.js`）：未压缩 143,322 → 450,752 字节（+307,430，约 +300 KiB）；`gzip -9` 30,507 → 113,886 字节（+83,379，约 +81 KiB）。其中内联 KaTeX JS 272,715 字节、去字体 CSS 19,705 字节；哈希与字节数记在 `vendor/katex.lock.json`。

升级与校验：`node scripts/vendor-katex.mjs` 从 npm registry 重新取包、校验 sha256 并改写 `client.js` 的两处内联；`node scripts/vendor-katex.mjs --check` 不联网、不写盘，只比对 `client.js` 内的 JS/CSS 与 `vendor/katex.lock.json` 是否一致。升级 KaTeX 版本时，先改 `scripts/vendor-katex.mjs` 顶部的 `PACKAGE` 指纹常量（版本、字节数、sha256），再跑默认模式：它会重新校验、改写 `client.js` 并生成新的 lock；只改 lock 不改脚本会被 `--check` 拒绝。`vendor/katex.lock.json` 随 npm 包分发，安装后也能核对内联资产。

### 渲染管线

1. **围栏代码块优先**：以三个反引号或 `~~~` 开头的围栏代码块整块按原文转义输出，块内的 `$` 不参与公式识别；
2. **块级结构逐行识别**：标题、分隔线、块级公式、表格、引用、列表、段落依次判断；块级公式要求起始符 `$$` / `\[` 在行首，闭合符可以在同一行行尾或后面的行，找不到闭合符就按普通段落处理，不会吞掉后面的标题、列表或代码块；
3. **行内处理**：链接目标（`](url)`）和行内代码先提取成占位 token，再识别 `$…$`、`\(…\)`，以及文字中间同一行的 `$$…$$`（按 display 排版）；这样公式不会进入 `href`，链接地址里的 `$` 也不会被当成公式；
4. **占位与转义**：公式原文先换成占位 token，再做 HTML 转义，最后回填 KaTeX 生成的 HTML。这样 TeX 里的 `&`、`<` 不会被转义破坏，KaTeX 的 HTML 也不会混进链接地址；占位符最后才还原，顺序是链接 → 行内代码 → 公式。

### 识别规则

| 写法 | 规则 |
|---|---|
| `$…$` | 开 `$` 后不能是空白；必须在本行内闭合；闭 `$` 前的字符不能是空白，闭 `$` 后不能紧跟字母、数字或 `_` |
| `\(…\)` | 一对反斜杠括号，中间内容交给 KaTeX |
| `$$…$$` | 行首为 `$$` 时按块级收集，闭合符可在同一行行尾或后面的行，闭合后的剩余文字按段落渲染；文字中间的 `$$…$$` 也按 display 排版；块内连续空行会被压成一个换行 |
| `\[…\]` | 同上，行首是 `\[` |
| `\$` | 反斜杠转义，输出字面量 `$` |

因此 `$5-$10`（闭 `$` 后是数字）、`$HOME/$PATH`（闭 `$` 后是字母）、`$a=$b` 都不会被当成公式；`$x$，` 这种后面是标点或中文的写法会正常排版。非法 TeX 交给 KaTeX 以红色原文显示（`throwOnError: false`，内容和复制能力都保留）；KaTeX 未加载、单条公式超过 4096 字符或渲染意外抛错时，该处按代码样式显示（`<code class="dsn-math-error">`），整篇笔记继续渲染。KaTeX 以 `trust: false` 运行，`\href` / `\html` 这类命令不会生效。

### 选区收藏

从对话里「存为便签」重建 Markdown 时，渲染后的公式会读回 `<annotation encoding="application/x-tex">` 里的 TeX 原文：块级还原成 `$$…$$`，行内还原成 `$…$`，不会把 KaTeX 的 HTML 结构当成正文复制进去。

对话正文里的「存为便签」通过宿主原生 `conversation.chat.selection-actions` 插槽渲染在「引用」右侧，由宿主统一负责选区的出现时机、定位和关闭，不再另画浮层。只有当本插件的原生动作确实挂载在官方工具条中、且选区位于 `[data-chat-flow]` 时，旧的 `shell.overlay` 浮动按钮才在对话区让位；流式回复、跨消息或多个来源的选区、宿主未开放原生工具条的会话等场景仍显示浮动按钮。旧浮层会等鼠标/Shift 选区手势结束、原生动作挂载后再决定是否显示，原生工具条出现时立即收起，避免先闪现旧按钮。原生工具条一旦为该选区提供过入口，之后被 Esc、右键、失焦或点击其他位置关闭时，只清理选区状态，不再为同一 Range 恢复旧浮动按钮；只有原生从未为该选区挂载过入口时才使用回退。侧栏文件预览等非对话区域，以及没有该插槽的旧版 DSH，也继续使用浮动按钮回退。

## 原生预览

详情页操作条和浮窗工具栏都有「原生预览」按钮：把这条便签对应的 `.md` 文件交给 DSH 右侧栏的原生文档预览。按钮提示里写明 dsh-ui 围栏会显示为代码块。渲染完全由宿主负责（公式、图片、GFM 表格、代码高亮、YAML frontmatter 字段），插件不参与；打开后的预览是只读的，插回输入框、浮窗对照、收藏等操作仍留在便签面板里。

地址按宿主 `sessionFileAddress` 的规则手写（不引入 Harness 客户端包）：

```text
dsh-resource://file/session/<sessionId>/<path>
```

- `sessionId` 和 `path` 的每一段都做百分号编码，`:` 保持字面量；
- 路径里的 `\` 归一为 `/`，开头的 `./` 去掉；
- 相对路径按工作区根解析，绝对路径原样使用；
- 没有文件路径（`note.path`）或宿主不提供 `openResource` 时按钮不显示；来源会话（`note.sessionId`）缺失时回退到当前会话 ID；
- 工作区便签和全局便签都提供按钮。全局便签的文件在工作区之外；宿主文件读取不做工作区包含检查（目录列举和监听才会检查），能否打开仍取决于宿主。

点击时调用 `ctx.get('sidebarRight')?.openResource(address)`，不传 `kind`：宿主按注册表的 pattern / `canOpen` 认领地址，`.md` 落到文本预览（`kind: 'text'`，`fallback` 档），由宿主的 Markdown 渲染器渲染。`openResource` 对无人认领的地址会抛错，调用处有 try/catch：失败时插件给「打开原生预览失败」提示，不影响其它界面；打开后宿主的读取错误由预览面板自己报告。

限制：

- dsh-ui / GenUI 围栏在原生预览里是普通代码块，不会被渲染；本插件也只做 KaTeX；
- 预览只读，便签的编辑和插回操作仍在便签面板；
- 宿主不提供 `sidebarRight.openResource` 时按钮不显示。

## 开发

源码仓库：<https://github.com/tryqylz/dsh-jingjing-sticky-notes>

本地开发时把仓库 clone 下来，以 `link:` 方式装进 profile，修改这里的文件即修改运行中的插件：

```sh
git clone https://github.com/tryqylz/dsh-jingjing-sticky-notes.git
dsh plugin --profile desktop add link:D:/path/to/dsh-jingjing-sticky-notes
```

| 文件 | 作用 |
|---|---|
| `index.js` | Host 半：便签服务（13 个 Typert Remote 接口）、项目目录解析、会话日志抓取、回收站与归档清理 |
| `client.js` | Client 半：右侧栏便签页（工作区分组 / 回收站）、便签浮窗标签页、收藏入口、Markdown 渲染（含 KaTeX 公式）与选区重建、原生预览入口、插回输入框、样式与文案 |
| `scripts/vendor-katex.mjs` | KaTeX 内联脚本：默认从 npm registry 取 `katex@0.18.7`、校验 sha256 后改写 `client.js` 的两处内联；`--check` 只做校验、不联网不写盘 |
| `vendor/katex.lock.json` | KaTeX 版本、tarball / JS / CSS 的 sha256 与字节数，供升级与审计比对 |
| `lib/store.js` | Markdown 便签存储：frontmatter 解析/序列化、排序、目录与回收站读写 |
| `lib/schemas.js` | 手写的零依赖请求校验（不引入 zod，避免拖垮 Host 启动） |
| `lib/typert.host.js` | Host 侧 Typert 接口清单 |
| `cordis.patch.yml` | bundle 声明：插件行与默认配置 |
| `locale/*.json` | 插件元数据的中英文标题 / 描述 |
| `THIRD_PARTY_NOTICES.md` | 第三方声明：KaTeX 0.18.7（MIT）；字体由 DSH 宿主提供，未随本插件分发 |
| `test/*.mjs` | 单元测试、Host/Client 契约测试与客户端冒烟测试 |

- **Host 半**（`index.js`、`lib/*.js`、`cordis.patch.yml`、`package.json`）改动后需要**完全重启客户端**；
- **Client 半**（`client.js`）改动后刷新页面即可；窗口内刷新不触发插件重载时，重开会话页；
- 无构建步骤：Client 半是纯 JavaScript，由 Host 原样提供给页面；
- 跑测试：`node --test`（或 `pnpm test`），只依赖 Node 内置的 `node:test`，不需要安装依赖。

## 兼容性

- 面向 DeepSeek Harness `>=0.2.1-rc.2 <0.4.0`（桌面端 / Web 端），0.2.x 与 0.3.x 均支持，当前验证环境 `0.3.0-rc.3`；
- DSH 0.3 移除了 `@deepseek-ai/dsh-session/surface` 子路径导出，Host 从 `@deepseek-ai/dsh-session` 包根入口导入 `deriveEventMessage` 与 `isAppendSurfaceEvent`；
- Host 侧只使用 Node 内置模块与宿主提供的 peer 依赖（`@deepseek-ai/cordis`、`dsh-session`、`dsh-typert-protocol`）；
- Client 侧只依赖宿主注入的 `react`，不额外打包；KaTeX 的 JS 与去字体 CSS 内联在 `client.js` 里，公式排版不联网；
- 公式字体来自宿主页面，宿主没有加载 KaTeX 字体时回退成衬线字形，仍然可见；
- 原生预览依赖宿主的 `sidebarRight.openResource` 与文本预览注册，旧宿主不提供时按钮隐藏。

## 已知边界

- 便签浮窗是 DSH 的应用内浮层（floating pane），不是操作系统窗口：不能拖出 DSH 主窗口、不能用 Alt-Tab 切换、不能放到第二块屏幕；
- 浮窗按会话保存：切换会话或打开设置等全局页面时隐藏，切回原会话后恢复；
- 浮窗内只读，不写便签文件；同一条便签在列表/详情里编辑后，浮窗会自动重新读取并更新，也可以点浮窗工具栏的刷新按钮手动重读；
- 「关闭全部浮窗」只关闭当前会话的便签浮窗，不会关闭便签页（管理列表）本身；
- 浮窗由 DSH 右侧栏的停靠布局（dockkit）提供；宿主版本不提供 `openResource` / `float` 能力时，浮窗按钮自动隐藏，现有列表和详情不受影响；
- **工作区视图**会显示同一工作区所有会话的便签（这是相对旧版「会话间互不可见」的可见性变化）；只想看当前会话时切「会话」视图；
- 「已归档」标记与工作区顶部的「移入回收站」批量操作只作用于工作区视图；全局视图不参与批量清理，全局便签按普通便签单独删除；
- 归档状态由 DSH 工作区注册表提供，环境读不到时（例如没有工作区功能的宿主）不显示归档标记，批量清理会报错；
- 归档可以随时取消，但便签移到回收站后只有在清空前才能恢复；「清空」会真实 `unlink`（删除文件），不可找回；
- 工作区回收站只在该工作区可见（跟着项目目录走）；全局回收站所有工作区可见；
- 会话工作目录不可写（只读挂载、权限不足）时，写便签会报错；工作目录缺失或查不到会话头时，会话便签回落到全局目录，不会丢失；
- 会话日志读取依赖宿主的 `sessionPersistence`；极新的、尚未落盘的会话可能暂时读不到回复原文，先发一条消息再收藏即可；
- 「收藏整段对话」把用户与助手的可见文字拼成一篇，跳过思考、工具调用与工具输出；
- 「存为便签」的 Markdown 是从渲染后的 DOM **重建**的：标题、列表、代码块、表格等结构会保留，但原文的标记写法（`*` 与 `_`、引用式链接、脚注、原始 HTML）会被归一化或退化；选区首尾的半块会补上所在标题 / 列表 / 引用 / 代码块的标记。要精确原文请用回复下方的收藏按钮；
- 便签内容本身不会随界面语言翻译——已存下的文件保持原样；
- 只渲染 KaTeX 公式；dsh-ui / GenUI 围栏不渲染，在便签面板和原生预览里都是普通代码块；
- 非法 TeX 以红色原文显示，内容保留；单条公式超过 4096 字符、KaTeX 未加载或渲染意外抛错时，该处按代码样式显示，整篇笔记照常渲染；
- 宿主页面没有加载 KaTeX 字体时，公式回退成衬线字形；
- 原生预览是只读的宿主视图；插回输入框、浮窗对照、收藏等操作仍在便签面板；
- 全局便签的文件在工作区之外，能否打开取决于宿主的读取权限；宿主读不到时由预览面板自己报错，插件提示打开失败。
