# RC1 解析器开发约定

[冻结规范](v1.0.0.md)决定语义，[用例](conformance-v1.json)是独立输入，不能通过 ID 或样例文本特判。旧实现只供对照。交付独立 ESM 入口 `remark-dramark/v1`，不依赖旧版解析选项、编辑器或外部配置。

## 并行边界

- 集成负责人维护 `src/v1/types.ts`、`index.ts`、包入口与开发文档。共享契约见 [types.ts](../src/v1/types.ts)。需要调整契约时先报告。
- 块解析负责人维护 `src/v1/blocks.ts` 及 `block-*.ts`。导出 `parseBlocks(source: string, diagnostics: Diagnostic[]): Block[]`。负责物理行、Frontmatter、结构指令、角色、段落与 Markdown 块边界、译配、块围栏、状态与恢复。保留原始行终止符。用 inline 接口解析正文、参考和 Cue 内部。
- 行内负责人维护 `src/v1/inline.ts` 及 `inline-*.ts`。导出 `parseInline(text: string, offset: number, context?: 'body' | 'reference' | 'cue'): Inline[]`，默认 body。输入是连续源码切片，包含原始缩进。负责转义、Markdown 行内格式与保护区、动作、模式、Cue 和注释。cue 上下文禁用剧本语法但允许注释。另导出 `parseCue(raw: string, offset: number, diagnostics?: Diagnostic[]): Inline[]` 处理多行 Cue 内部。解析阶段不执行 Lint。
- 验收负责人只维护 `src/tests/v1-*.test.ts`。读取 JSON 原始输入，为每项编写具体语义断言，按 ID 关联，不用快照代替预期。向各负责人反馈失败样例，不能改规范、放宽断言或跳过失败。测试辅助函数也放在测试文件内。

## 数据契约

偏移均为原始 JS 字符串 UTF-16 索引，左闭右开，含 BOM。块为源序事件，按内容发生时的角色、曲目、默认模式、译配单元标记。发声块事件的 `mode` 是演员台词的默认表演方式，也是 `REDUNDANT_MODE` Lint 的判定基准，不能只看文字是否位于 `$$` 中。结构行也保留。每个正文物理行一个事件，共用 paragraph 标识同段。reference、primary 以 pair 标识关联，单元起始参考行即使无译文也保留。附加节点不切断语义。歌曲与译配 ID 可用起始偏移，比较时不要依赖具体编号。普通 text 的 value 为还原后的可见内容，复合节点使用 children，Cue 的 value 必须是精确原文。解析结果保留 source，供无损取回原始片段。可选 Markdown 块树用于保存 Markdown 结构，坐标相对所附块的 Markdown 输入。

## 验收

按 AGENTS.md 使用严格 TypeScript、ESM 和现有依赖。不得修改冻结稿、旧代码、其他负责人的文件、依赖或 Git 历史。按模块运行 Vitest 和 tsc，最终集成运行完整测试、构建和包入口冒烟测试。未覆盖行为和失败明确记录，测试通过不等于完整兼容 CommonMark。Lint 验收需覆盖 `REDUNDANT_MODE`：调用 `lintDraMark(result)` 时默认启用，普通同模式行内段各报一条 Warning，范围含开闭标记。若候选范围与 `NESTED_MODE` 或 `ARITHMETIC_PLUS` Hint 重叠，只保留原 Hint，不叠加警告（曲内 `$1+2+3$` 仅 `ARITHMETIC_PLUS`），且解析结果不变。应用提示、插件 API、渲染与迁移工具另行处理。

## 本地使用

在仓库根目录执行 `bun run build` 后，用 Node ESM 加载子路径。此入口直接接收完整源码，不要求接入 unified。

```js
import { parseDraMark, lintDraMark } from 'remark-dramark/v1';

const result = parseDraMark('$$ 返场\n@甲\n= Stay\n别^追光^走。\n$$');
const line = result.blocks.find(block => block.type === 'primary');
console.log(line.speakers, line.mode, line.children);
console.log(result.diagnostics);
console.log(lintDraMark(result));
```

读取行内内容时遍历 `children`，按类型区分文字、动作和提示。`value` 在正文行上保留源文本，直接朗读它会把标记也读出来。块事件中的隐式结束位置可以是零宽区间。仅在角色声明事件上读取署名提示。不要将场景、参考文本、结构行或 Cue 当作演员台词。

可选的 `lintDraMark(result)` 默认启用动作括号、嵌套说唱、算式和 `REDUNDANT_MODE` 检查，返回带 UTF-16 源码区间的诊断，不修改解析结果。`REDUNDANT_MODE` 为 Warning，按所在发声块的 `mode` 判定，范围覆盖开闭标记。若候选范围与 `NESTED_MODE` 或 `ARITHMETIC_PLUS` Hint 重叠，则只保留原 Hint，不叠加冗余 Warning。

用 `bun run test:run src/tests/v1-` 检查 RC1 用例和跨块回归，用 `bun run test:run` 检查全仓库。JSON 中的自然语言预期由测试逐步转换为断言，测试通过只证明已断言的行为。旧版示例可用作读取和位置检查，未经迁移不能直接验证新版演出语义。
