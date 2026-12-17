# 念白标记的前缀检查

[SpokenToggle.lean](SpokenToggle.lean) 中的 `isSpokenToggle_equiv` 证明，对任意 UTF-16 码元列表和任意给定的注释切点，加入 `startsWith('++')` 提前返回前后，两个模型的布尔结果相同。

在仓库根目录用现有 Lean 4 工具链运行以下命令。文件只导入 `Std`。

```sh
lean formal/SpokenToggle.lean
```

本机 Lean 4.36.0 通过检查。文件末尾的 `#print axioms` 输出如下。

```text
'DraMark.SpokenToggle.isSpokenToggle_equiv' depends on axioms: [propext, Classical.choice, Quot.sound]
```

## 与 TypeScript 的对应

模型按 [blocks.ts](../src/v1/blocks.ts) 中的两个函数手工翻译。

- `Line` 用 `List UInt16` 表示 JS 字符串，允许孤立代理码元。`marker` 是两个 U+002B。
- `stripLineComment` 用 `none` 表示未找到注释，直接返回原行。`some i` 用 `take i` 对应 `slice(0, commentStart)`，再去尾。切点可以为零、超过行长或落在代理对中间。
- `trimRight` 对应 `.replace(/[ \t]+$/, '')`。反转列表后跳过连续的 U+0020 和 U+0009，再反转回来。U+00A0 会保留。
- `isSpokenToggleBefore` 对上述正文再去尾并与 `marker` 比较。`isSpokenToggleAfter` 先用 `List.isPrefixOf` 检查原行，失败就返回假，成功才执行旧判断。

## 为什么不会漏判

`List.take_prefix` 保证截断得到前缀。由 `List.dropWhile_suffix` 和反转可证去尾也得到前缀。沿这些操作传递前缀关系，若最终正文等于 `++`，原行必以它开头。旧判断为假时，新判断的两个分支都返回假。

[Rust regex #169](https://github.com/rust-lang/regex/issues/169) 的[回归用例](https://github.com/rust-lang/regex/blob/master/testdata/regression.toml)记录了前缀搜索跳过 `azb` 起点导致 `z*azb` 漏匹配的问题。[Go regexp 的 TestLiteralPrefix](https://github.com/golang/go/blob/master/src/regexp/all_test.go) 分别检查字面前缀和它是否代表完整匹配。DraMark 只检查行首，仍须保留完整判断。例如无注释的 `+++` 通过前缀检查，但两版均拒绝。见[仓库边界测试](../src/tests/v1-boundaries.test.ts)。

## 证明边界

原问题是给 `isSpokenToggle` 增加前缀检查后，正常返回的布尔值会不会改变。把注释识别的输出抽象为任意切点扩大了输入域。前缀命中时，两版执行相同的旧判断，因此用同一个切点。前缀未命中时，新版不读取切点，旧版对任意切点都必须返回假。若以后连注释识别也改写，共用切点会掩盖两条路径的差异，届时要分别建模或另证切点一致。

切点作为输入传给两版。证明不验证 `parseInline` 如何识别注释、转义和选择首个注释，也未机械验证 TypeScript 与 Lean 的对应关系。结论限于返回值，未涉及跳过解析的副作用、异常、性能或外层唱念状态和角色归属。
