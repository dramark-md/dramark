# DraMark syntax assets

The paragraph rule follows the built-in VS Code Markdown grammar (`extensions/markdown-basics/syntaxes/markdown.tmLanguage.json`, MIT), with a DraMark exception for a root-level `---` separator. The language configuration and snippets are original to DraMark RC1.

External includes rely on grammars shipped with Visual Studio Code (Visual Studio Code is distributed under the MIT License):

- `text.html.markdown` (`markdown-basics`) repository rules for headings, separators, lists, blockquotes, fenced/raw code, links, HTML, tables and inline Markdown (`#inline`).
- `text.html.markdown#heading-setext` and `text.html.derivative` for underlined headings and inline HTML.
- `source.yaml` (`yaml`) for YAML frontmatter between the opening and closing `---` lines.

The grammar intentionally references these grammars only by scope and repository rule name. DraMark block and inline rules are matched before the Markdown includes; in particular, `$$` song markers and inline DraMark markers are not part of `text.html.markdown` and do not rely on Markdown math rules. The Markdown math injection only targets `text.html.markdown`, which is not the root scope of `source.dramark`.
