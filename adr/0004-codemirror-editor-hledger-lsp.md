> 🤖 Drafted by AI from [tasks/task1/ai/02-task1-input.md](/tasks/task1/ai/02-task1-input.md), [tasks/task1/ai/03-stack-answers.md](/tasks/task1/ai/03-stack-answers.md) and [tasks/task1/ai/04-sync-and-prices-answers.md](/tasks/task1/ai/04-sync-and-prices-answers.md); reviewed by the author.

# 0004. CodeMirror 6 editor connected to hledger-lsp

- Status: accepted
- Date: 2026-12-06
- Assignment: task1

## Context

The dashboard includes a journal editor. It needs language-server support
(completion, diagnostics, formatting) but must stay "minimal enough with no bloat".
The author uses vim keybindings and wants custom colour schemes. The author already
uses `hledger-lsp` by ptimoney (npm package) and is happy with it.

## Decision Drivers

- LSP features from the language server the author already trusts.
- Vim mode and theming.
- Bundle size: the editor is loaded only on the editor page, but should still be small.

## Considered Options

### Option A: CodeMirror 6 + `hledger-lsp` over a WebSocket

- Pro: modular; the core is around 150 KB, and features (keymaps, completion, lint
  gutter) are separate extensions.
- Pro: mature vim mode (`@replit/codemirror-vim`); themes via `EditorView.theme()` and
  `HighlightStyle`.
- Pro: LSP client extension exists (`@marimo-team/codemirror-languageserver`); the
  server runs on the backend next to the journal files it needs to read.
- Con: needs a small WebSocket-to-stdio relay on the backend.
- Con: a syntax-highlighting grammar for hledger may need writing (or semantic tokens
  from the server).

### Option B: Monaco (the VS Code editor component)

- Pro: LSP integration and features close to VS Code.
- Con: several MB of JavaScript and web workers; vim mode is a third-party add-on.

### Option C: Plain `<textarea>` with server-side validation

- Pro: zero dependencies.
- Con: no completion, no inline diagnostics, no vim mode.

### Option D: `juev/hledger-lsp` compiled to WebAssembly, in the browser

- Pro: no backend relay.
- Con: experimental, slower, and cannot run hledger; the author prefers ptimoney's server.

## Decision

Chosen: **Option A**. It meets all three drivers. The relay is a few dozen lines.

## Consequences

- Positive: diagnostics in the editor match what the author sees locally in Neovim.
- Negative: one `hledger-lsp` process per open editor tab; the server limits it to
  one session since there is a single user.
- Follow-up: the editor and its LSP client load lazily, only on the editor route.
