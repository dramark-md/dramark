# DraMark 设计笔记

接手工作先看[当前交接](handoff.md)。查某条语法今天怎么解析，请看 [RC1 规范与用例](../spec/README.md)。这里记录取舍、试写和待验证的想法。

## 按主题查

| 想查什么 | 记录 |
| --- | --- |
| 新语法的取舍、可教性、[开发先查先例](topics/principles.md#开发先查先例)和[形式化的范围](topics/principles.md#形式化到哪一步) | [设计原则与试用](topics/principles.md) |
| 高亮和 Hover、配对补全、输入法、即时渲染 | [编辑与阅读](topics/editor.md) |
| 长稿回车延迟、快照复用、宿主实测与后续研究 | [VS Code 扩展层性能实验](topics/pairing-performance.md#扩展层实验) |
| 默认演唱、标题兼曲名、曲中和曲间对白 | [音乐剧试写](topics/musical.md) |
| 缩进署名、主次声部、动作说明和行内插唱 | [多声部与角色恢复](topics/polyphony.md) |
| `:::` 优先级、第三个冒号、空行分句、缺少插件时的行为 | [容器与 duet](topics/duet.md) |
| Everything is a Plugin、方言、局部覆盖 Lint | [插件与兼容性](topics/plugins.md) |
| 一稿多用、译配、[Cue 编号或标题](topics/production.md#多行-cue-的编号或标题)、排版、跨版本定位和乐谱 | [排练与制作](topics/production.md) |

## RC2 议题

[RC1 语义已冻结](topics/principles.md#试用与修订)。下列议题供讨论，均未定案。试写与反例保留在各自的主题页。

- [各级标题的译配](topics/production.md#各级标题的译配)与[多行 Cue 的编号或标题](topics/production.md#多行-cue-的编号或标题)。
- [音乐剧的默认唱念与标题兼曲名](topics/musical.md)和[缩进署名与译配续行](topics/polyphony.md#缩进试写)。
- [通用容器边界和优先级](topics/duet.md#容器优先级)。具体的对唱分句继续作为插件实验。

## 按时间查

[2026 年 12 月](timeline/2026-12.md) · [18 日译配与性能](timeline/2026-12.md#2026-12-18) · [17 日试写与输入](timeline/2026-12.md#2026-12-17) · [16 日阅读与插件](timeline/2026-12.md#2026-12-16) · [15 日首轮基线](timeline/2026-12.md#2026-12-15)

## 记录方法

- 结论只在主题页维护。写清已验证行为、试写方向和待决问题，保留能区分方案的最短例子。改变方向时更新原段落。
- 重要取舍发生变化时，在当月时间线按日记一条变化及原因，链接到主题或正式文档。普通润色不用记。新增主题或月份时更新本页。
- 交接只留会影响下一步的事项。落地后把规则、用法和验收分别交给[规范](../spec/README.md)、[扩展说明](../apps/vscode/README.md)及[开发文档](../docs/development/parser.md)，删去过期计划。

笔记沿用[文档许可 CC BY 4.0](../docs/LICENSE)。
