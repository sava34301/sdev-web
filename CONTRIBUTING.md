# Contributing to sdev

Thanks for helping! You don't need compiler experience. Translations, examples and docs are just as valuable as compiler work.

## Try it first

The fastest way to understand sdev is to use it: open the [Web IDE](https://web.sdev.codes/ide) and run a few examples.

## Run it locally

```bash
npm install
npm run dev          # Web IDE on http://localhost:8080
node bin/sdev.mjs --help
```

## Before you open a pull request

```bash
npm test                 # self-hosted test harness
npm run test:examples    # every bundled example still runs
npm run lint
```

If you change a language builtin, add it to **both** runtimes: the JS builtins (`src/lang/builtins/`) and the Python interpreter (`public/sdev-interpreter.py`). Then run `npm run test:python-parity`.

## Good places to start

- **Spoken-language keywords:** `lang/dialect/presets.sdev` and `src/lang/tools/translator.ts`. Add or improve the keywords for a language you speak.
- **Examples:** small beginner programs in `examples/`.
- **Docs:** `docs/`. Fix anything that confused you when you started.
- Issues labelled [`good first issue`](https://github.com/sava34301/sdev-web/labels/good%20first%20issue).

## How to submit

1. Fork the repo and create a branch.
2. Keep each pull request to one change, and say what you tested.
3. Open the PR against `main`.

## Talk to us

Ask questions in [GitHub Discussions](https://github.com/sava34301/sdev-web/discussions). By contributing, you agree that your work is licensed under the project's [GPL-3.0 license](./LICENSE).
