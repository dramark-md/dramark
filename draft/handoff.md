# 当前交接

**长稿回车补闭符的等待缩短了约八成。** [行内解析优化与宿主复测](topics/pairing-performance.md#行内解析优化与宿主复测)中，5,004 行公开候选稿单次解析从 372 ms 降至 74 ms。隔离宿主连续输入后，约五千行和六千五百行稿件的补闭符等待中位数分别从 637、793 ms 降至 104、140 ms。下一键先到仍会丢弃过期补全。

1. [公开样稿实验](topics/pairing-performance.md#扩展层实验)已复现。停顿后可复用起笔前快照，连续输入可能没有快照。诊断和折叠都可能在片段写回前解析中间稿。下一步验证如何安全推迟这些请求，尤其是写回失败后恢复分析。实验只在临时副本中做过。先读[开发先例](topics/principles.md#开发先查先例)。
2. 保留[旧稿保护](topics/editor.md#回车配对的反例)和[闭符来源](topics/editor.md#闭符来源)。按[宿主回归步骤](../docs/development/vscode.md#回车配对验收)复测下一键抢先输入、撤销重做及手动收尾。自动化使用隔离宿主，私稿只在本地验证。真实中文输入法和最低支持版本仍待验证。

## 进展与待办

- [x] **正确性工程**　[首次差分验收](topics/pairing-performance.md#两份优化的差分验收)发现的跨节点误唱与行首 U+FEFF 错字已修复。后续优化以修复后的实现为基线，差异仍按 [RC1](../spec/README.md)判断。[`++` 的 Lean 实验](../formal/README.md#证明边界)只证明了手译模型的返回值等价，仍须核对模型与生产路径的对应。
- [x] **译配正确性**　[三处译配偏差](topics/pairing-performance.md#复用审查与译配反例)已修复，保留附件锚点、参考续行与真正的代码保护区。
- [x] **行内性能**　[两阶段优化](topics/pairing-performance.md#行内解析优化与宿主复测)通过[差分验收](../docs/development/parser.md#优化差分验收)。继续优化前先重测热点与请求频率。增量解析和 WASM 暂缓。
- [ ] **语言设计**　从[意外组合](topics/principles.md#谁能预见组合的结果)中提炼规则，安排一组人自由创作、另一组人独立试读。对照作者意图、读者理解和解析结果，记录角色归属、唱念和 Cue 边界上的分歧及意外但有用的写法。

**RC1 语言语义已冻结。** [标题译配](topics/production.md#各级标题的译配)等新问题归入 [RC2 讨论](README.md#rc2-议题)。智能标点暂缓。后续再用一场[唱念混合的戏](topics/musical.md)完整试写，验证[缩进署名](topics/polyphony.md#缩进试写)与 [duet 分句](topics/duet.md)。

[主题与时间索引](README.md) · [语言基线](../spec/README.md) · [解析器验收](../docs/development/parser.md) · [编辑器验收](../docs/development/vscode.md)
