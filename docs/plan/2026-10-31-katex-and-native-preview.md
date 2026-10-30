# 下一步方案：KaTeX 0.18.7（B 方案）+ 原生 Markdown 预览入口

- 日期：2026-10-31
- 状态：已实现（2026-10-31，KaTeX 0.18.7 + 原生预览；实现结果见文末）
- 背景：评审 GitHub PR #1（`feat: 便签渲染支持标准 LaTeX 与 dsh-ui 卡片`）后确定的产品与实现方向。
- 评审证据（临时目录，可能被清理）：`.review/PR1-评审报告.md`、`.review/findings-security.md`、`.review/findings-vendor.md`；本文件已内联关键数据，不依赖这些临时文件。

## 已定决策

1. **只做 KaTeX 支持，不做 dsh-ui / GenUI 集成。** 自行实现 dsh-ui 规范（约 50 种节点）超出"便签"的职责范围，且 dsh-genui 不对外提供可复用的渲染 API。
2. **KaTeX 使用 B 方案**：内联官方 `katex@0.18.7` 的 JS；自带同版 CSS 规则但**去掉全部 `@font-face`**，字体复用 DSH 宿主页面已加载的 KaTeX 字体。
3. **新增功能**：便签详情页提供「在原生 Markdown 预览中打开」，交给 DSH 右侧文档预览渲染。
4. **不** require 任何 Harness 客户端包（如 `@deepseek-ai/dsh-client-ui-primitives`）：DSH 内置插件开发指引明确禁止（`dsh-agent-preset/skills/cordis-plugin-development/references/practices.md`、`verification.md`）。

---

## 方案 1：KaTeX 0.18.7，B 方案

### 1.1 为什么可行（宿主事实，已核验）

宿主 DSH 0.2.1-rc.3 的 `app.asar`：

- 宿主 KaTeX **JS 版本 = 0.18.7**（`dsh-web-frontend/dist/assets/vendor-*.js` 内 `a5="0.18.7"`）。
- 宿主 KaTeX **CSS 版本 = 0.18.7**（`.katex .katex-version:after{content:"0.18.7"}`），与官方 `katex@0.18.7` 的 `dist/katex.min.css` 逐规则等价：
  - 选择器 **229 / 229 完全一致**；
  - 72 处声明差异只是压缩格式/精度/前缀写法（如 `font:1.21em/1.2` vs `font:normal 1.21em`+`line-height`，`margin:.277778em` vs `.2777777778em`），无行为差别。
- 宿主页面**全局加载**了 20 个 KaTeX `@font-face`（19 个 `.woff2` 文件 + `KaTeX_Size3` 以 data URI 内嵌），与官方 `katex@0.18.7` 的 20 个 woff2 **逐字节相同**（sha256 全部一致）。
- 因此插件删除自己的 `@font-face` 后，KaTeX HTML 仍能按字体家族名（`KaTeX_Main` 等）取到宿主字体。

### 1.2 实测体积（同一份 PR client.js 替换 0.18.7 后）

| 方案 | 字节 | gzip -9 |
|---|---|---|
| 当前 PR（0.16.47 + CSS + 字体） | 796,022 B | 376,282 B |
| A：0.18.7 JS，零内联 KaTeX CSS | 428,213 B | 110,632 B |
| **B：0.18.7 JS + 自带 CSS（去字体）** | **447,931 B** | **113,775 B** |

- A 比 B 只多省约 3 KB gzip，但完全依赖宿主 CSS 版本；**选 B**（自带同版 CSS，JS/CSS 自洽，只依赖宿主字体家族名）。
- 0.18.7 的 `katex.min.js` 272,715 B，与 0.16.47（272,537 B）几乎等大，换版本不增体积。
- 变体 A/B 在 `node --test` 下均 **37/37 通过**（含公式渲染断言）。

### 1.3 实现步骤

1. **取料并校验**（官方 npm 包）：
   ```bash
   npm pack katex@0.18.7 --pack-destination /tmp/katex
   # 已核验值（写入 lock 文件，实现时重算比对）：
   # tarball sha256 9a80a3fba2367e99bf67b52bfff52e9534c8c7f198e4eaa12699e4f1df9a0bda
   # dist/katex.min.js  sha256 10a91b479cd927446ceb60409fb0d72b5d0d05eaf446c9e52fafd64058c84540 (272,715 B)
   # dist/katex.min.css sha256 50d9c78e03da144a021001b7de679133355179bcb06fd11e9e309223056a03dd (24,788 B)
   # 去掉 @font-face 后的 CSS sha256 ec65f1dcb3e741f9339281b63e45494b4779cff1d2db4a11e711574b90cac43f (19,705 B)
   ```
2. **替换内联 JS**：在 `client.js` 中找到唯一一行以 `!function(e,t){"object"==typeof exports` 开头的 UMD（当前 PR 里就是 0.16.47 的整行，272,537 字符），整行替换为 0.18.7 的 `katex.min.js` 内容。保留外层 IIFE 垫片（`const module = { exports: {} }` 那几行）不变。
3. **替换 CSS**：`const __KATEX_CSS = "…"` 的值换成 0.18.7 的 `katex.min.css` 去掉全部 `@font-face{…}` 后的文本（19,705 字符），用 `JSON.stringify` 生成合法 JS 字符串字面量。
4. **保留** `__MATH_CSS`（本地微调：`.dsn-md .katex{font-size:1.05em}`、`.dsn-md .katex-display`、`.dsn-math-block` 滚动、`.dsn-math-error`）。
5. **更新 `THIRD_PARTY_NOTICES.md`**：KaTeX 0.18.7、MIT（文本沿用官方 LICENSE，已核验 0.16.47 版逐字节一致；0.18.7 需再对一次）；说明「字体由 DSH 宿主提供，未随本插件分发」。
   - **不再分发字体 → OFL 1.1 声明问题消失**，不需再附 OFL 全文。
6. **新增 `vendor/katex.lock.json`**（版本 + 上述 sha256 + 生成时间），供后续升级/审计；可选加 `scripts/vendor-katex.mjs` 自动生成（从 registry 下载并校验 integrity，产出两步替换）。
7. **测试补强**（`test/client.test.mjs`）：
   - 断言 `client.js` 内联 CSS 不含 `data:font`、`@font-face`（防止字体回潜）；
   - 保留现有数学断言（`class="katex"`、`katex-display`、代码/货币不误判）；
   - 补上 PR 评审里的数学侧回归：未闭合 `$$` 不吞后续标题/列表/代码块；`$$` 紧贴文字行仍按块级渲染；`$5-$10`、`$HOME/$PATH` 不误判；链接 URL 里不出现 KaTeX HTML（占位符漏进 href 的修复）。
8. **README / README.en.md**：版本号、体积数字（新增 gzip 口径）、字体来自宿主与退化说明（宿主无 KaTeX 字体时公式回落到衬线字形，仍可见）。

### 1.4 验收标准

- `node --test` 全绿（现有 37 条 + 新增回归）。
- `client.js` 内无 `data:font/woff2`、无 `@font-face`；gzip ≤ 120 KB。
- 真机验证：详情页、浮窗、编辑预览三处；深浅色主题；与聊天窗口公式外观一致；聊天窗口公式样式不被插件影响。
- `npm pack --dry-run`：包内文件正确、声明文件在包内。

### 1.5 风险与回退

- **宿主 KaTeX 版本变化**：DSH 后续把 KaTeX 升到 0.19+ 时，B 方案的自带 CSS 仍与自带 JS 自洽；仅依赖的字体家族名（稳定）可能变化 → 退化到衬线字体，不崩。
- **宿主移除 KaTeX**（可能性低，聊天需要）：公式仍渲染，字形退化。
- 视觉验证无法用单测覆盖，必须人工过一次。
- 回退：保留 0.16.47 + 全内联（当前 PR 状态）作为兜底分支。

---

## 方案 2：便签「在原生 Markdown 预览中打开」

### 2.1 目标

在便签详情页（及可选的列表操作）加一个按钮：调用 DSH 右侧原生文档预览打开该便签的 `.md` 文件。收益：

- 公式（宿主 KaTeX 0.18.7）、GFM 表格、代码高亮、YAML frontmatter 字段全部由宿主渲染；
- 文件改动后原生预览自动刷新；
- 插件不需要自己维护更多渲染代码。

限制（要写进 UI 提示/README）：

- **dsh-ui 围栏在原生预览里不会渲染**，会显示为普通代码块（dsh-genui 只接管对话 DOM，明确排除侧栏/插件面板）；
- 打开后离开便签面板的交互（插回输入框、浮窗、收藏等）。

### 2.2 关键事实（已核验）

- 客户端**已经拿到便签文件的绝对路径**：`lib/store.js` 的 `toSummary` 返回 `path`，`client.js` 已在用（详情页显示路径、插入文件文本）。
- 文件资源地址格式：`dsh-resource://file/session/<sessionId>/<path>`，路径可相对工作区根或绝对；**逐段百分号编码**，`:` 保持字面量；`\` 归一为 `/`，开头的 `./` 去掉。
- 打开方式：`ctx.get('sidebarRight')?.openResource(address)`（不传 `kind` 时由注册表按 pattern/canOpen 认领；文本预览类型 `kind='text'`、`fallback` 档，匹配完整文件地址，`.md` 由宿主 Markdown 渲染器渲染）。
- `openResource` 对无人认领的地址/未注册 kind 会 **throw**（接线错误），按钮实现要 try/catch 并提示。
- 文本预览的 `params` 支持 `{ line?: number }`（可选，跳到指定行；本功能可先不传）。

### 2.3 实现步骤（只改客户端）

1. 在 `client.js` 加纯函数 `fileAddressForNote(note)`：
   ```js
   function encodeSegment(s) { return encodeURIComponent(s).replace(/%3A/gi, ':') }
   function fileAddressForNote(note) {
     const path = String(note.path).replace(/\\/g, '/').replace(/^(?:\.\/)+/, '')
     return 'dsh-resource://file/session/' + encodeSegment(note.sessionId) + '/' + path.split('/').map(encodeSegment).join('/')
   }
   ```
   （与 DSH `@deepseek-ai/dsh-util-workspace-path` 的 `sessionFileAddress` 规则一致；不要 import 该包，按规范手写。）
2. 详情页操作栏新增按钮「在原生预览中打开」（中英文案加到 client.js 内的 `zh`/`en` 字典），仅在 `note.path` 存在且 `sidebarRight.openResource` 可用时显示。
3. 点击处理：
   ```js
   try { ctx.get('sidebarRight')?.openResource(fileAddressForNote(note)) }
   catch (error) { notify(t('status.openNativePreviewFailed'), true) }
   ```
4. 全局便签（文件在 `~/.dsh/sticky-notes/`，工作区外）先实测：能打开则照常；失败（Host 拒绝工作区外读取）则隐藏按钮或提示「仅工作区便签支持」。
5. 测试：`fileAddressForNote` 的纯函数单测（Windows 盘符、中文、空格、`#`、`?`、相对/绝对路径）；不 mock 宿主。
6. README/docs 说明限制（dsh-ui 不渲染、原生预览的样子、全局便签限制若有）。

### 2.4 验收标准

- 工作区便签点按钮能在右侧打开原生预览，公式/表格/高亮正常，标题为文件名。
- 全局便签行为符合实测结论（可打开或给出明确提示）。
- 按钮在 `sidebarRight` 不可用（旧宿主/异常）时不出现或给出提示。
- 单测覆盖地址编码的边界。

---

## 不做 / 超出范围

- dsh-ui / GenUI 渲染（自研或集成 dsh-genui）：不实现。理由见评审报告第六节：dsh-genui 无渲染 API、只接管对话 DOM 且排除侧栏；自研约 50 种节点超出便签职责。
- 复用宿主 `MarkdownText` / `@deepseek-ai/dsh-client-ui-primitives`：违反 DSH 插件开发指引（明确禁止 require Harness Client 包）。
- 把便签面板改造成原生预览的完整替代：不做，保持现有交互。

## 参考

- PR #1：<https://github.com/tryqylz/dsh-jingjing-sticky-notes/pull/1>（作者 CHENJIAMIAN）
- 评审报告：`.review/PR1-评审报告.md`（临时）；安全审计 `.review/findings-security.md`；第三方核验 `.review/findings-vendor.md`。
- 宿主事实复核方法（本机 DSH 0.2.1-rc.3）：
  - 解 asar：取 `dsh/node_modules/@deepseek-ai/dsh-web-frontend/dist/assets/vendor-*.js|css`；
  - 官方 KaTeX 包：`npm pack katex@0.18.7`（sha256 见 1.3）；
  - 地址规则：`packages/util/workspace-path/src/file-address.ts`（`sessionFileAddress`）；
  - openResource 语义：`packages/client/ui-sidebar-right/README.zh.md`。

---

## 实现结果（2026-10-31）

两个方案都已落地，版本 1.8.0。

| 项 | 结果 |
|---|---|
| 内联 KaTeX | 0.18.7 `dist/katex.min.js`（272,715 B，sha256 `10a91b47…`）逐字节一致 |
| 内联 CSS | 官方 `katex.min.css` 去掉 20 条 `@font-face`（19,705 B，sha256 `ec65f1dc…`），`client.js` 内无字体数据 |
| `client.js` | 143,322 → 450,752 B；`gzip -9` 30,507 → 113,886 B |
| 可复现资产 | `scripts/vendor-katex.mjs`（默认改写 + `--check` 离线校验）、`vendor/katex.lock.json`（随 npm 包分发）、`THIRD_PARTY_NOTICES.md` |
| 原生预览 | `fileAddressForNote` + 详情页/浮窗「原生预览」按钮，`openResource` 失败有提示 |
| 测试 | `node --test` 53/53 通过（客户端 8 条新公式/预览断言 + vendor 8 条哈希/脚本断言） |
| npm 包 | `npm pack --dry-run` 15 个文件，含 `THIRD_PARTY_NOTICES.md` 与 lock |

与方案的差异及原因：

1. **未实现 dsh-ui / GenUI 渲染**，按「不做」一节执行；`dsh-ui` 围栏在便签面板和原生预览里都是普通代码块。
2. **新增单条公式 4096 字符上限**（评审 F4/F5 的 DoS 风险），超限回退成代码样式。
3. **非法 TeX 显示 KaTeX 红色原文**（`throwOnError: false`），内容保留可复制；只有 KaTeX 未加载、超长或渲染抛错才回退 `<code class="dsn-math-error">`。
4. **数学识别改为手写扫描器**：不用正则 lookbehind（顺带解决评审 F11 的 Safari <16.4 解析问题），也避免 `\[` 未闭合时的二次方回溯（F4）。
5. **顺手修掉评审里的同批问题**：链接目标里的公式/代码不再进入 `href`（F2）；未闭合 `$$`/`\[` 不再吞掉后续标题、列表、代码块，`\[` 前缀保持 `\[`（F3）；`$$` 紧跟段落文字仍按块级、块内空行压平、`<annotation>` 不被 `<br>` 污染（F7）；正文控制字符被清掉，占位符不会错乱（F6）。
6. **原生预览对全局便签**同样提供按钮：地址用来源会话加绝对路径，来源会话缺失时回退当前会话；宿主读不到时由预览面板报错，插件侧提示打开失败。

仍未完成（需要在真机 GUI 里人工过一遍）：详情页 / 浮窗 / 编辑预览三处的视觉验收、深浅色主题、与聊天窗口公式外观是否一致、聊天窗口样式是否被插件影响。
