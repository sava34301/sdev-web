# SDEV Environment Variables Reference (`docs/08-operations/environment-variables.md`)

<!-- AUTO-GENERATED: Source of truth .env.example, src/lang/agent/brain.ts, supabase/functions/_shared/ai.ts, cli/env.ts -->

This document describes all environment variables used across the SDEV Web Studio, Desktop App, CLI, and Supabase Edge Functions.

---

## 1. Client / Frontend (Vite)

These variables configure the browser IDE, authentication, hardware builder, and cloud storage connection to Supabase.

| Variable | Required | Description | Default / Example |
|---|---|---|---|
| `VITE_SUPABASE_URL` | **Yes** | Fully qualified URL of the Supabase project backend | `https://xyzcompany.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **Yes** | Client publishable/anon API key | `eyJhbGciOi...` |
| `VITE_SUPABASE_PROJECT_ID` | Optional | Supabase project identifier for telemetry and deep-links | `xyzcompany` |
| `VITE_SDEV_AGENT_LOCAL_URL` | Optional | Override default local AI server URL in browser IDE | `http://localhost:11434/v1` |
| `VITE_SDEV_AGENT_LOCAL_MODEL` | Optional | Override default local AI model name in browser IDE | `qwen2.5-coder:1.5b` |
| `VITE_ARDUINO_BUILD_URL` | Optional | Custom Arduino C++ build server URL used by the Hardware panel | `http://localhost:8765` |

---

## 2. Local AI Brain, CLI & Desktop (`src/lang/agent/brain.ts`, `cli/env.ts`)

These variables steer the code understanding agent, CLI local store, and Electron builds on the user's computer without consuming cloud credits.

| Variable | Required | Description | Default / Example |
|---|---|---|---|
| `SDEV_HOME` | No | Directory where the CLI stores `store.json`, `session.json`, and cached libraries | `~/.sdev` |
| `SDEV_SEED_WASM` | No | Explicit path to `sdev-seed.wasm` for the CLI | `bin/sdev-seed.wasm` |
| `SDEV_RUNTIME_S` | No | Explicit path to `runtime.s` for native ELF builds (set automatically by VS Code ext) | `bin/runtime.s` |
| `SDEV_RELEASES_URL` | No | Custom `releases.json` URL checked by `sdev update` | `https://web.sdev.codes/releases.json` |
| `SDEV_NO_UPDATE_CHECK` | No | Set to `1` to disable daily CLI update checks | `0` |
| `SDEV_PASSWORD` | No | Non-interactive password for `sdev auth login` | `—` |
| `SDEV_AGENT_LOCAL_URL` | No | Base URL of an OpenAI-compatible local model server (LM Studio, Ollama, llama.cpp) | `http://127.0.0.1:1234/v1` or `http://127.0.0.1:11434` |
| `SDEV_AGENT_LOCAL_MODEL` | No | Specific model name loaded in the local server | `qwen2.5-coder:7b` |
| `SDEV_AGENT_ONLINE` | No | Set to `1` to enable fallback to the website's cloud AI function | `0` |
| `SDEV_DESKTOP_DEV` | No | Set to `1` when running the Electron desktop app in local development | `1` |
| `SDEV_ELECTRON` | No | Set to `1` during `vite build` so asset paths use `./` for Electron `file://` loading | `1` |
| `SDEV_SITE` | No | Override target URL loaded by the Electron desktop shell | `https://web.sdev.codes` |

---

## 3. Server-Side AI Gateway (`supabase/functions/_shared/ai.ts`)

Per architecture rules, server-side AI calls route through `_shared/ai.ts` using any OpenAI-compatible provider.

| Variable | Required | Description | Default / Example |
|---|---|---|---|
| `SDEV_AI_API_KEY` | Optional | Bearer API key for your custom AI provider (OpenAI, DeepSeek, OpenRouter, Groq) | `sk-...` |
| `SDEV_AI_PROVIDER` | Optional | Select named provider key: `openai`, `openrouter`, `google`; custom providers use `SDEV_AI_API_KEY` + base URL | Auto-detect a configured named key |
| `OPENAI_API_KEY`, `OPENROUTER_API_KEY`, `GOOGLE_API_KEY` | Optional | Private provider key aliases; only read by the functions runtime | No key by default |
| `SDEV_AI_MODEL_CHAT` | Optional | Override the assistant independently | Hosted: `google/gemini-3-flash-preview` |
| `SDEV_AI_MODEL_AGENT` | Optional | Override online code understanding independently | Hosted: `openai/gpt-5.4-mini` |
| `SDEV_AI_AGENT_API` | Optional | Own-provider understander API: `chat` or `responses`; hosted understanding uses Responses | `chat` for own providers |
| `SDEV_AI_BASE_URL` | Optional | Custom base URL for the chat completions endpoint | `https://api.openai.com/v1` |
| `SDEV_AI_MODEL` | Optional | Shared fallback for all AI helpers; applies to own providers and hosted models | `gpt-4o-mini` for own providers |
| `SDEV_AI_MODEL_FAST` | Optional | Fast-tier model for lightweight tasks | `gpt-4o-mini` |
| `SDEV_AI_MODEL_STRONG` | Optional | High-reasoning model for complex conversions | `gpt-4o` |
| `SDEV_AI_REASONING` | Optional | Reasoning effort flag (`low`, `medium`, `high`) | `low` |
| `SDEV_AI_DISABLE_LEGACY` | Optional | Set to `1` to strictly forbid fallback to legacy hosted gateway | `0` |

### Private .env setup for local or self-hosted functions

AI keys are **server-only**. Never use `VITE_OPENAI_API_KEY`, `VITE_SDEV_AI_API_KEY`, or any other browser-prefixed private key. Do not commit your real `.env` or put it in `public/`.

For a local checkout, copy the AI section from `.env.example` into your private `.env`, enter your key locally, and start the functions runtime with:

```sh
supabase functions serve --env-file .env
```

For a self-hosted functions runtime, pass the same file as its private environment file (for example, the runtime service's `env_file` in Compose). Restart the functions runtime after changing values. Starting Vite alone does **not** load private keys into deployed functions. On **Lovable Cloud**, use **Project Settings → Secrets** for these same variable names; the managed root `.env` is not the secret store.

Example configuration (enter the real key privately, not in chat):

```dotenv
SDEV_AI_PROVIDER=openai
OPENAI_API_KEY=
SDEV_AI_MODEL_CHAT=gpt-4o-mini
SDEV_AI_MODEL_AGENT=gpt-4o-mini
SDEV_AI_AGENT_API=chat
SDEV_AI_DISABLE_LEGACY=1
```

Use exact model IDs supported by your own provider. OpenAI-compatible chat providers are supported; native Anthropic Messages is not an OpenAI-compatible endpoint. For OpenRouter or Google, select the provider and its corresponding named key; choose its supported model IDs explicitly. A custom `SDEV_AI_API_KEY` wins over named keys. When multiple named keys exist, select `SDEV_AI_PROVIDER` explicitly.

Model precedence: **task override → tier override → shared model → default**. Chat and understanding use the fast tier; `SDEV_AI_MODEL_STRONG` does not silently upgrade them. Other helpers retain their existing tier selections. With no own key, hosted chat remains Gemini 3 Flash Preview, and hosted understanding uses GPT-5.4 Mini rather than Astra. Local rules and the browser brain still run first; website understanding remains opt-in.

Hosted chat overrides currently supported by the typed integration: `google/gemini-3-flash-preview`, `google/gemini-3.1-flash-lite`, `google/gemini-3.8-flash`, `openai/gpt-5.4-mini`. Hosted understanding: `openai/gpt-5.4-mini` or explicitly selected `openai/gpt-6-astra`. Unsupported hosted IDs are reported, not silently replaced. These limits do not restrict your own provider's model IDs.

Own-provider understanding uses streamed Chat Completions by default, so a provider need not implement OpenAI Responses. Set `SDEV_AI_AGENT_API=responses` only for a model supporting Responses and strict JSON schema. No automatic retry or switch to the hosted provider happens after an own-provider failure.

---

## 4. Hardware Firmware Cloud Compiler

### Self-hosted Google sign-in

The separate `sdev.codes` / `www.sdev.codes` deployment uses direct Google OAuth only when built with `VITE_SUPABASE_URL=https://api.sdev.codes` and your existing public anon key. Rebuild and redeploy that frontend after pulling changes: Vite reads these public settings at build time. Google client credentials stay exclusively in the GoTrue server environment.

The return is the public `/auth?next=…` page on the same origin, and navigation to the destination waits for an authenticated session. Ensure your already-configured GoTrue redirect allowlist accepts that public return page. Lovable-hosted domains, `web.sdev.codes` and previews retain managed Google OAuth unchanged. A self-hosted page still built against Lovable Cloud does not switch to the private server merely because of its hostname.

The sign-in page now refuses the managed Google broker on `sdev.codes` when this API configuration is missing, instead of navigating to a nonexistent `/~oauth` page. Verify the deployed bundle uses the self-hosted public API settings, not just your local `.env`. A Cloudflare `1033` response from `api.sdev.codes` means its tunnel has no available connection; restore that tunnel before testing Google authorization. Publishing the Lovable-hosted site does not rebuild the separate self-hosted copy.

Used by `supabase/functions/compile-firmware` to compile Arduino C++ sketches to AVR/RP2040 binaries.

| Variable | Required | Description | Example |
|---|---|---|---|
| `ARDUINO_BUILD_URL` | Optional | HTTPS endpoint of an `arduino-cli` build daemon | `https://builder.sdev.dev/compile` |
| `ARDUINO_BUILD_KEY` | Optional | Secret authorization token for the builder | `secret-auth-key` |
