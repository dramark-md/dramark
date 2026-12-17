# 当前交接

**下一步只优化 VS Code 扩展的长稿写作体验。** 从 `apps/vscode` 的回车补闭符开始。[隔离宿主复测](topics/pairing-performance.md#修正与复测)中，约六千五百行的稿件新开歌曲要等约 2.3 秒。作者继续打字后，迟到的补全会被丢弃。普通换行和空块手动收尾有各自的路径，分开测。

1. 先读[扩展层实验](topics/pairing-performance.md#扩展层实验)和[开发先例](topics/principles.md#开发先查先例)。沿[文档更新](../apps/vscode/src/extension/extension.ts) → [快照失效](../apps/vscode/src/service/session.ts) → [输入追踪](../apps/vscode/src/extension/pairing.ts) → [配对判断](../apps/vscode/src/service/pairing.ts)核对实际调用次数与耗时。先复现，再试复用起笔前已有的快照，测命中率和端到端收益。
2. 保留[旧稿保护](topics/editor.md#回车配对的反例)和[闭符来源](topics/editor.md#闭符来源)。按[宿主回归步骤](../docs/development/vscode.md#回车配对验收)复测下一键抢先输入、撤销重做及手动收尾。自动化使用隔离宿主，私稿只在本地验证。真实中文输入法和最低支持版本仍待验证。
3. **本轮不动解析器、Lint 或语言规则。** 允许从扩展调用处计时。增量解析、WASM 暂缓。若扩展优化后仍受单次解析耗时限制，报告实测结果再讨论范围。

**RC1 语言语义已冻结。** [标题译配](topics/production.md#各级标题的译配)等新问题归入 [RC2 讨论](README.md#rc2-议题)。智能标点暂缓。后续再用一场[唱念混合的戏](topics/musical.md)完整试写，验证[缩进署名](topics/polyphony.md#缩进试写)与 [duet 分句](topics/duet.md)。

[主题与时间索引](README.md) · [语言基线](../spec/README.md) · [解析器验收](../docs/development/parser.md) · [编辑器验收](../docs/development/vscode.md)
