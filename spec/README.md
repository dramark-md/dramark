# DraMark 规范与设计资料

## 规范与实现

- [Standard 1.0.0-rc.1](v1.0.0.md) 是冻结的候选语言规范，也是 RC1 的语义依据。
- [一致性用例](conformance-v1.json) 记录需要验证的语义，[解析器开发约定](parser-v1-development.md) 说明 `remark-dramark/v1` 的接口、数据契约与验收方式。
- [迁移指南](migration-1.0.md) 说明从 0.4.1 升级到 RC1 的语义差异与注意事项。
- [交接记录](handoff.md) 记录 2026-12-15 的基线、风险与下一阶段讨论结论。

## 下一阶段

- [VS Code MVP 实施规格](vscode-mvp.md) 包含模块边界、原创验收剧本、打包要求和 OpenCode 执行任务。它不改变 RC1 语言规范。

## 讨论与临时材料

- [RC1 并行演唱设计备忘](parallel-plugin-notes.md) 是非规范设计资料，讨论 RC1 之外的并行演唱扩展，尚未实施。
- [LLM 转写教程](../docs/guide/llm-syntax-guide-v1.md) 是临时材料，用于把排版剧本转成 RC1 源码，暂不作为长期定稿。

## 历史与背景

- [0.4.1 规范](spec.md) 供旧版工具和迁移对照。
- [重新设计记录](rethink.md) 保留讨论背景及历史提案，当前语义以 RC1 规范为准。
- [历史实施计划](archive/) 保存旧版编辑器、解析器和跨端架构计划，使用前需重新核实。

[LICENSE](LICENSE) 保留规范目录的许可证。
