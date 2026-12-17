# AGENTS.md

DraMark is a CommonMark dialect for writing, rehearsing, and staging scripts.

## Sources of truth

- This file is the shared repository guide for coding agents.
- The long-term goal is an executable specification. The public parser and Lint APIs make behavior observable. Conformance tests define the intended observable behavior independently of the implementation. Write expected results from the intended semantics and use actual parser output to check them.
- During RC1, use the [frozen RC1 language draft](spec/v1.0.0.md) to resolve behavior the tests do not yet assert. The [84 conformance vectors](spec/conformance-v1.json) still contain prose expectations. Their executable checks live in [the conformance suite](src/tests/v1-conformance.test.ts), with additional boundary and Lint tests alongside it. Treat discrepancies as bugs or unresolved design questions. Record intentional changes in conformance tests and update the affected user guidance.
- Start with the [documentation index](spec/README.md) and [handoff](draft/handoff.md). The [design index](draft/README.md) links topics and a monthly timeline.

## Keeping design notes current

- As decisions settle or change during a discussion, update the relevant page in `draft/topics/` in place. Link important changes and their rationale from the dated entry in `draft/timeline/`. Update the [index](draft/README.md) when adding topics or months. Keep [handoff](draft/handoff.md) short, with current priorities, the reasons behind decisions, and open questions that affect the next step. Link to details and distinguish proposals from agreed directions and verified behavior.
- Check implementation claims against the public entry points, tests, or source. Retire completed tasks and superseded advice when updating a topic. Preserve useful counterexamples and keep historical material clearly labeled. Leave transcripts, temporary paths, private scripts, and volatile test counts out of the handoff.

## Implementation

Before designing a mechanism, do both of the following.

- **Reuse existing code.** Look for the capability in this repository and the host's public APIs. Reuse or extend it where it fits.
- **Learn from the open-source community.** Ask “What classic problem might this be a variation of?” Search for that problem across projects, even when the repository already has an implementation. Read relevant issues, fixes, and regression tests to understand failure modes and trade-offs. Apply what transfers and use a concrete example to explain where DraMark needs different behavior.

- `remark-dramark/v1` is the RC1 entry point. See [the development guide](docs/development/parser.md). `src/v1/index.ts` exposes `parseDraMark(source)` and optional `lintDraMark(result)`. Block parsing lives in `blocks.ts`, inline parsing in `inline.ts`, and shared types in `types.ts`. Preserve source text and UTF-16 offsets. Lint must leave the parse result unchanged.
- The [RC1 VS Code extension](apps/vscode/README.md) uses `remark-dramark/v1`. The default Remark entry, legacy parser, and old `legacy/apps/vscode-extension` still use the 0.4.1 model. Use the legacy implementation and fixtures to understand migration differences, and verify which entry point a consumer actually uses.
- RC1 semantics are frozen. Fix implementation deviations against RC1 and strengthen its tests. Record newly discovered language issues, ambiguities, and proposals in the [RC2 discussion index](draft/README.md#rc2-议题) and the relevant topic. Keep RC2 proposals out of RC1 semantics and conformance expectations.

## Testing priorities

- **Conformance** — Assert observable meaning, including who speaks each line and whether it is sung or spoken. Strengthen partial assertions before adding more input variants.
- **Regression** — Keep a minimal reproducer for each confirmed bug. Add parameterized cases when they exercise distinct rules or failure modes. Avoid exhaustive combinations and tests tied to individual implementation branches.
- **Invariants** — Share checks for source preservation, valid UTF-16 ranges, and Lint immutability across fixtures.
- **Integration** — Use complete scripts to check interactions across scenes and features. Use publishable fixtures for committed tests.

Test each behavior at the layer responsible for it. Cover syntax in the parser, document semantics in libdramark, editing behavior in the language service, and platform integration in the VS Code extension. Avoid repeating the parser suite downstream. Keep legacy tests while their behavior is supported. Retire implementation-specific tests alongside the corresponding legacy code.

## Development

Run `bun run build` for strict TypeScript compilation, `bun run test:run src/tests/v1-` for RC1 tests, and `bun run test:run` for the full suite. Use the full suite when changing shared code or public entry points.

Use strict TypeScript and ESM with `.js` extensions for local imports. Use type-only imports, explicit types on exports, two-space indentation, single quotes, semicolons, and trailing commas in multiline constructs. Follow nearby code. Avoid type suppression and empty catch blocks. Add code comments only when requested. Get approval before introducing a new dependency.

Keep the legacy implementation, its tests, applications, and historical documentation under `legacy/`. Keep the legacy Remark plugin on its micromark entry path. In the legacy parser, merge parser options through `defaultOptions()` and preserve existing error and recovery behavior. Keep role declarations on standalone lines.

Do not add `Co-author: Claude` to commit messages.
