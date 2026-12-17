# 戏码 DraMark

DraMark 是面向剧本创作、排练和演出的 CommonMark 方言。[Standard 1.0.0-rc.1 草稿](spec/v1.0.0.md)的语言语义已冻结。试用反馈中的语言问题记入 [RC2 议题](draft/README.md#rc2-议题)。

```dramark
# 码头
@阿岚[轻声]
{望向江面}还等吗？

$$ 起航
@阿岚 @水手
离岸啦！^LX 1^
$$
```

用 `@` 声明角色，花括号写动作。歌曲中默认演唱，同一行的多个署名共同唱一份词。更多用法见[规范索引](spec/README.md)、[转写教程](docs/guide/llm-syntax-guide-v1.md)和[验收剧本](apps/vscode/src/tests/fixtures/acceptance.dramark)。

## 试用 RC1

在仓库根目录运行 `bun install --frozen-lockfile`。用 `bun run build:vscode:vsix` 构建[纯文本 VS Code 扩展](apps/vscode/README.md)，安装包位于 `apps/vscode/dist/dramark-rc1.vsix`。阅读已可用，写作体验待实测。

运行 `bun run build:v1` 后，从 `remark-dramark/v1` 导入 `parseDraMark` 和 `lintDraMark`。接口和测试约定见[开发指南](docs/development/parser.md)。

[设计笔记](draft/README.md)按主题和时间整理试写记录、方案取舍及[当前交接](draft/handoff.md)。编辑器回归见[验收流程](docs/development/vscode.md)。

## 构建和测试

- `bun run build` 构建 RC1 及兼容入口。
- `bun run test:run` 运行 RC1 和旧版回归测试。仅验证 RC1 时追加 `src/tests/v1-`。
- 构建 RC1 后，运行 `bun run --cwd apps/vscode typecheck` 和 `bun run --cwd apps/vscode test:run` 验证编辑器。

[0.4.1 实现、示例和文档站](legacy/README.md)集中保存在 `legacy/`。默认 `remark-dramark` 和 `remark-dramark/core` 仍提供旧版接口。旧稿请参照[迁移指南](spec/migration-1.0.md)。`bun run build:docs` 构建原有文档站。

## 许可

核心和旧版共享引擎使用 [Apache-2.0](LICENSE)，[RC1 扩展](apps/vscode/LICENSE)和[旧扩展](legacy/apps/vscode-extension/LICENSE)使用 MIT，[文档](docs/LICENSE)、[设计笔记](draft/README.md)和[规范](spec/LICENSE)使用 CC BY 4.0。详见 [NOTICE](NOTICE)。
