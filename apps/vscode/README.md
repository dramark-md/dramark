# DraMark RC1 · VS Code 扩展 MVP

角色提示写成 `@阿迟[轻声]`，动作写成 `{转身}`。`【】` 和 `｛｝` 按原文保留。当前扩展不自动转换输入法标点。

这是基于 DraMark Standard 1.0.0-rc.1 全新实现的本地 VS Code 扩展，独立于仓库中仍使用 0.4.1 模型的旧 `legacy/apps/vscode-extension`。扩展不包含预览、Webview、Decoration、导出、格式化、自动修复、重命名、LSP 或跨文件工程能力。

## 本地测试与安装

在仓库根目录先构建 RC1 解析器，再检查、测试和打包新扩展：

```sh
bun run build
bun run test:run src/tests/v1-
bun run test:run
bun run --cwd apps/vscode typecheck
bun run --cwd apps/vscode test:run
bun run --cwd apps/vscode build
bun run --cwd apps/vscode package:vsix
git diff --check
```

打包产物输出到 `apps/vscode/dist/dramark-rc1.vsix`。本地试用时可安装到隔离的用户数据目录，避免修改日常 VS Code 配置：

```sh
code --install-extension apps/vscode/dist/dramark-rc1.vsix \
  --extensions-dir /tmp/dramark-rc1-ext \
  --user-data-dir /tmp/dramark-rc1-user
code --extensions-dir /tmp/dramark-rc1-ext \
  --user-data-dir /tmp/dramark-rc1-user path/to/script.dramark
```

新扩展的标识为 `dramark.dramark-rc1`，与 Marketplace 旧版 `leoli.dramark` 共用语言 ID。试用前请在目标配置中禁用或卸载旧版。若已打开的窗口仍在角色上方显示 `Character · … lines · … translations`，在该窗口执行“开发人员: 重新加载窗口”（Developer: Reload Window）以卸载残留的旧版 CodeLens。无需关闭其他语言的 CodeLens。

## 界面语言

扩展跟随 VS Code 的显示语言，提供英文和简体中文，其他语言回退英文。设置说明、语义令牌说明、片段占位文字、大纲占位名、补全详情和 DraMark 诊断会随之切换。剧本里的 `meta.locale` 不控制界面，作者输入的姓名、曲名和台词原样保留。YAML 解析库返回的语法错误保留上游原文。

## 功能

在空行顶格输入 `$$` 或 `$$ 曲名`，紧接着按回车，扩展会补上独立的闭合行，光标留在中间。曲内念白 `++`、多行 Cue `^^` 和块注释 `%%` 也这样输入。撤销一次可以去掉补出的行，保留刚才的换行。

在自动闭合行的正上一行顶格写完整的同一界符，再按回车，扩展会保留手写行和换行，去掉自己补的那一行。只打一个字符仍可继续写行内内容。改过闭合行、光标离开块、切换编辑器或撤销重做后，扩展会保留两行。

修改已有曲名、在原有开符后加空行，或把光标移开再回来时，回车只换行。新块前后已有同类块时，各块保留自己的界符。写块注释时，首行只写 `%%`，把注释内容写到下一行。`%% 备注` 只注释当前行。

- **语言与语法**：语言 ID `dramark`，关联 `.dramark`、`.drm`、`.dra.md`、`.dra.markdown`；提供括号匹配、注释、角色/歌曲/念白/译配/Cue 片段。TextMate 语法优先复用内置 Markdown 与 YAML 高亮，Frontmatter 使用嵌入 YAML 作用域，`$$` 歌曲标记不会被数学规则吞掉。
- **阅读与高亮**。语言服务保留九类语义。VS Code 只为角色、提示、动作、Cue 和注释叠加语义高亮。场景、念白、唱词和参考文本沿用 Markdown 正文样式，TextMate 突出行内唱念和译配的界符。
- **问题面板**：合并 RC1 解析诊断、可选 Lint（`dramark.lint.enabled` 默认开启）、Frontmatter YAML 诊断和 Cast 插件诊断。解析、Lint、YAML 与 Cast 使用独立诊断集合，互不清空。
- **大纲与折叠**：大纲按 ATX 标题层级与实际歌曲边界组织，无标题歌曲使用本地化的占位名。折叠支持标题区段、歌曲、多行 Cue 与块注释，不越过文末或下一个同级标题。
- **补全**：在顶格 `@`、姓名前缀及多人声明下一姓名处补全正文已有署名与 Cast 名字，只替换当前姓名片段，保留其他署名、情绪、Cue 和注释；自动跳过无法安全转义的名字。扩展不注册语义 Hover，鼠标停在台词、署名或场景上时不弹出语义说明。语言服务保留发声者、唱念、歌曲和 Cast 查询。 输入 `@` 触发角色补全，其他位置可用“触发建议”主动查询。默认关闭正文快速建议。连续编辑时，诊断等到停笔约半秒再刷新。
- **Frontmatter 编辑**：在已识别的 YAML Frontmatter 范围内按层级补全 `meta` 及已启用的 Cast 键，过滤同一映射中已存在的键。普通 Markdown 分隔线不会触发 YAML 补全。
- **Cast 插件**：随包内置、默认开启，由 `dramark.cast.enabled` 控制。消费 `casting.characters[]` 的 `name`、`aliases`、`actor` 与 `casting.groups[]` 的 `name`、`members`；保留原始署名及未知字段，精确匹配大小写、内部空格和标点。重名/别名冲突在冲突定义处告警并列出候选，不静默选择。关闭后其补全贡献立即移除，诊断在防抖刷新后移除；基础解析、Lint、配对与正文署名补全不受影响。

## 设置

- `dramark.lint.enabled`（默认 `true`）：是否显示可选 Lint 诊断。
- `dramark.cast.enabled`（默认 `true`）：是否启用内置 Cast 人物表插件。

## 架构与可剥离性

- `src/libdramark/`：基于 `remark-dramark/v1` 公共 API，保留原文、块事件、诊断、Lint，构建行索引、Frontmatter YAML 树、署名区间、歌曲与标题索引。不依赖 VS Code 或 Cast。
- `src/plugins/cast/`：只读取文档模型中的 Frontmatter 树与署名索引，以普通 TS 数据贡献诊断、补全、身份映射、Hover 文本和 Frontmatter 键 Schema；不重扫全文、不修改解析结果、不导入 `vscode`。
- `src/service/`：平台无关的文档会话、快照缓存、诊断/补全/Hover/语义令牌/符号/折叠逻辑。每个 URI+版本复用一次解析和一次 Lint；关闭再打开同 URI 即使版本号相同也会建立新会话。服务核心通过注入的 `EditorPlugin` 列表合并插件贡献，不直接依赖 Cast。
- `src/extension/`：唯一导入 `vscode` 的运行时目录，负责生命周期、配置映射、诊断集合、Provider 注册与偏移到 `Position`/`Range` 的适配，并丢弃晚到的过期结果。

扩展不读取或提交私人剧本，不跟随 Frontmatter 中的外部引用，不执行文档中的代码，也不加载自定义 YAML 标签或无限展开别名。

## 已知限制

- 长稿中补闭符可能有延迟。如果先输入了其他文字，扩展保留手写内容，放弃这次自动补全。如果手动收尾时已经继续编辑，合并也可能取消。
- `$`、`+`、`^` 使用 VS Code 原生配对和选区包裹。顶格输入 `+` 再按空格可写列表，原有的 `++` 中间插入空格会保留两个加号。输入 `1+2` 或转义字符时仍可能多出闭符。
- 首期不实现预览、Webview、Decoration、导出、格式化、自动修复、重命名、LSP、动态插件加载或跨文件工程。
- `:::`、匿名发声、并行演唱、行内角色提及不在本版本范围内；`translation`、`tech` 等字段原样保留，其增强插件能力后置。
- TextMate 静态高亮无法跨行预判闭合分隔符，未闭合的 Frontmatter、块注释或多行 Cue 在高亮层面可能延伸到文末；激活扩展后的语义令牌与解析诊断以 RC1 解析结果为准。
- 大纲索引根级 ATX 标题；Setext 标题不会加入大纲层级。
- YAML 键补全面向常见块式映射与序列项映射；flow 风格映射的键补全暂不支持，但字段仍原样保留且不报警。
- Frontmatter Schema 注册协议尚未抽象为公共插件 ABI，当前仅以 Cast 验证可剥离边界。
