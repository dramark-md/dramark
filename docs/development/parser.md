# RC1 解析器开发约定

[RC1 草稿](../../spec/v1.0.0.md)是已冻结的语义基线。偏离明确规则的实现缺陷按 RC1 修复，规则本身的疑问记入 [RC2 议题](../../draft/README.md#rc2-议题)。`remark-dramark/v1` 是独立 ESM 入口，不读取旧版选项、编辑器设置或外部配置。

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

## 数据契约

- [公共入口](../../src/v1/index.ts)返回的[解析结果](../../src/v1/types.ts)保留完整 `source`。原始字符串按 UTF-16 码元编号，包含 BOM，区间左闭右开。行内节点范围覆盖界符，`text.value` 经过转义还原，不能按显示文字长度反推位置。Cue 的 `value` 保留界符内原文。所附 Markdown 树使用对应局部输入的坐标。
- [块解析](../../src/v1/blocks.ts)负责物理行、原始行尾、Markdown 块、结构边界、译配和恢复。保留事件顺序，隐式结束可能与下一事件同址。每个正文物理行产生一个块，`paragraph` 关联同段，`pair` 关联 `reference` 和 `primary`。没有译文也保留参考行。`song`、`pair` 和 `paragraph` 只用于当前快照。
- [行内解析](../../src/v1/inline.ts)接收含原始缩进的连续源码和偏移，处理转义、Markdown 保护区、动作、唱念、Cue 和注释。`parseInline` 区分 `body`、`reference` 和 `cue`，`parseCue` 处理多行提示内的注释。解析阶段不运行 Lint。

## 诊断与本地化

可选的 `lintDraMark(result)` 默认启用动作括号、嵌套说唱、算式和 `REDUNDANT_MODE` 检查，返回带 UTF-16 源码区间的诊断，不修改解析结果。`REDUNDANT_MODE` 为 Warning，按所在发声块的 `mode` 判定，范围覆盖开闭标记。若候选范围与 `NESTED_MODE` 或 `ARITHMETIC_PLUS` Hint 重叠，则只保留原 Hint，不叠加冗余 Warning。

[诊断文案](../../src/v1/messages.ts)按诊断码和必要的上下文组织。解析与 Lint 的 `message` 保持简体中文。界面可从 `remark-dramark/v1` 导入 `formatDiagnosticMessage(issue, locale)`，用 `resolveMessageLocale(locale)` 统一选择简体中文或英文，未支持的语言回退英文。Cue 内未闭合的块注释带 `context: 'cue'`，沿用正文的诊断码。切换语言无需重新解析或匹配消息字面量。

## 验收

[一致性输入](../../spec/conformance-v1.json)按 ID 关联[独立语义断言](../../src/tests/v1-conformance.test.ts)。预期依据剧本含义编写，避免复制实际输出或按样例特判。保留输入原貌。按[分层测试约定](../../AGENTS.md#testing-priorities)检查源码回切、Lint 不变性和跨块归属。修改公开入口时还要构建并运行上面的 ESM 示例。

用 `bun run test:run src/tests/v1-` 检查 RC1 用例和跨块回归，用 `bun run test:run` 检查全仓库。JSON 中的自然语言预期由测试逐步转换为断言，测试通过只证明已断言的行为。旧版示例可用作读取和位置检查，未经迁移不能直接验证新版演出语义。

## 优化差分验收

先在候选副本运行 `bun run build:v1`，再回到基线仓库根目录。下面的命令会重新构建当前工作区，并把它的 `dist/v1/index.js` 作为基线。候选入口须指向另一次构建。也可用 `--baseline` 指定已保留的基线入口，位置参数仍是候选入口。

```sh
bun run diff:v1 ../candidate/dist/v1/index.js --seed 42 --runs 4000
bun run diff:v1 ../candidate/dist/v1/index.js --case fence-2028
bun run diff:v1 ../candidate/dist/v1/index.js --seed 42 --runs 4000 --case generated-83
```

- [输入](../../src/tests/diff/corpus.ts)包括一致性向量、扩展验收稿、旧版样稿、已知反例、改变嵌套和闭符位置的边界组合，以及可重放的片段组合。默认种子为 42，追加 2,000 份生成稿。`--runs 0` 只跑固定部分。重放时使用同版生成器、相同种子及足以覆盖目标编号的次数。
- [比较](../../src/tests/diff/compare.ts)逐份检查两端完整 ParseResult 和 Lint 返回值，保留 Markdown 树、段落和译配编号、源码区间与诊断。还检查源码保留、块顺序、范围合法性与 Lint 不修改结果。任一端抛错或违反检查也会失败。这个标准比跨实现的语义一致性更严格。发现差异时命令返回非零。
- 每份输入按首个差异归组。每组首例先按行，再按 Unicode 码点[尝试删除片段](../../src/tests/diff/reduce.ts)，保留 CRLF，最多尝试 300 次。缩减要求差异字段及台词块数量的变化方向等特征一致。分组可能合并不同根因，缩减不保证全局最短，须结合原例和 RC1 预期判断。新增回归断言从剧本应有的含义出发。
- 本地稿用 `--input path/to/script.dramark`，可重复传入。此时只比较指定文件，按参数顺序从 `file-0` 编号。工具跳过缩减，不输出稿件正文和差异值。请勿提交私稿或含私稿的日志。
