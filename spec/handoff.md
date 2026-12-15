# DraMark 交接 · 2026-12-15

**状态锁定。** 语言冻结在 RC1，`remark-dramark/v1` 的解析器与可选 Lint 已有首版。下一阶段首个完整 MVP 是全新的 VS Code 扩展。本文记录 2026-12-15 的基线、风险与讨论结论。路线、插件和扩展边界仍是尚未实施的设计建议，不修改[冻结规范](v1.0.0.md)。

## 现状基线

- 分支为 `rethink`，规范基线为 `226f422`，解析器初版为 `85b8347`，含冗余唱念 Lint 的实现基线为 `31ea9c4`。接手前先看 `git status -sb` 与 `git log -3 --oneline`，保留已有工作区改动。
- RC1 入口为 `remark-dramark/v1`，导出 `parseDraMark(source)` 与可选的 `lintDraMark(result)`。Lint 默认包含 `REDUNDANT_MODE` 等检查。接口见[开发约定](parser-v1-development.md)、[类型契约](../src/v1/types.ts) 与[入口](../src/v1/index.ts)。
- 语义以[冻结规范](v1.0.0.md)和 [84 条一致性用例](conformance-v1.json)为准。[设计笔记](rethink.md)只作历史背景。旧版 [0.4.1](spec.md)、默认包入口和 `apps/vscode-extension` 仅作迁移与实现对照，不能把旧入口结果当作 RC1 结果。
- 在仓库根目录复现：

```sh
bun run build
bun run test:run src/tests/v1-
bun run test:run
bun run build:docs
```

- 2026-12-15 基线为严格构建和文档构建通过，完整测试 11 个文件、317 项通过，RC1 测试 5 个文件、180 项通过，其中 `v1-redundant-mode.test.ts` 44 项。84 条一致性输入均有测试。对 84 条输入及 [10 份旧示例](../examples) 已复查源码保留、UTF-16 位置范围和 Lint 不修改解析结果。
- 一致性 JSON 的 `expected` 仍含自然语言，部分测试只断言关键节点和诊断。全量 CommonMark 兼容性、真实稿件上的迁移语义与实时编辑性能仍未验证。旧示例体量有限，不能替代完整剧本，尤其要检查曲中 `$...$` 的念白语义和附加节点剥离，见[迁移指南](migration-1.0.md)。真实剧本只做本地验证，不提交样本。

## 下一阶段讨论结论

执行入口见 [VS Code MVP 实施规格](vscode-mvp.md)。其中附有可直接派发的 OpenCode 任务和验收样例。

以下内容属于 2026-12-15 的讨论结论，尚未实施，也不改变 RC1 规范。

- 首个完整 MVP 是全新的 VS Code 扩展，直接基于 RC1。旧 `apps/vscode-extension` 不沿用，旧版、默认入口和旧扩展不修改。首期不做预览、Webview 和 Decoration。Markdown 能力优先复用，Frontmatter 要支持。
- 底层设计建议沿 `v1 → libdramark（最小文档/元数据层）→ 平台无关 LS → VS Code` 演进，各层共享版本快照。LSP 暂缓。该路线与各层接口仍是设计建议，尚未实施。
- 应用层参考 0.4.1 的经验，以 `meta` 作为 Frontmatter 基础。`casting`、`translation`、`tech` 分属可剥离插件，允许贡献诊断、补全、Hover 与语义信息。插件可用别名合并人物视图，不改原始署名，译配则保留 RC1 原生语义。Frontmatter Schema 的注册方式待定，建议先用 `Cast` 验证上述边界。
- `:::` 在 RC1 中按普通源码处理，核心不解释。插件可以自行实验，但需提醒作者它可能被发声。等多个独立插件成熟后，再考虑是否标准化。
- 匿名发声不做。现有 [LLM 转写教程](../docs/guide/llm-syntax-guide-v1.md) 属临时材料，不作为长期定稿。原创小音乐剧作为后续候选，不纳入当前 MVP。
- 并行演唱的候选思路、反例与风险见[并行插件设计备忘](parallel-plugin-notes.md)。该文为非规范资料，不改变 RC1，也不定义插件接口。

## 语义与实施边界

- 冻结期只处理矛盾、未定义行为和真实剧本暴露的严重表达缺陷。不要为实现方便修改规范或削弱测试。新功能另记提案，不借 MVP 扩展 RC1。
- 无插件时仍须还原基础剧本。Cue 是锚点，译配原生有效，Frontmatter 不开关语法。解析、Lint 与编辑器解释相互独立，D29 界符内侧空白只在编辑器按需解释。
- 当前仓库没有 RC1 官方渲染器。旧编辑器与旧 Web/扩展假设不能作为 RC1 语义证据。
- RC1 与 CommonMark 都无法裁决的边缘组合仍是未决项，可先记录反例并保留源码，暂不扩充规范。

协作规则见 [AGENTS.md](../AGENTS.md)，资料索引见[规范索引](README.md)。
