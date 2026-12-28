# Aether IDE

**Aether IDE** is an Antigravity-inspired agentic AI coding workspace powered by the official **Google Gemini Interactions API** (`gemini-helium`, `gemini-4-neon`, `gemini-4-carbon`, and `gemini-3.5-flash-lite`).

## Features

- **Autonomous Gemini Coding Agent**: Streams collapsible thinking summaries (`thinking_summaries: "auto"`), executes multi-step workspace tools (`list_files`, `read_file`, `write_file`, `patch_file`, `delete_file`, `search_files`), and optionally grounds answers with Google Search.
- **Multi-File Explorer & Syntax-Highlighted Editor**: Create, import, edit, and organize HTML, CSS, JavaScript, JSON, SVG, and Markdown files with multi-tab support and line numbers.
- **Instant Live Preview & Console Diagnostics**: Bundles your virtual workspace into a sandboxed live preview with Desktop/Tablet/Mobile viewports, live console capture, and one-click **Fix with Aether** error debugging.
- **Starter Templates & Project Export**: Switch between multiple persisted workspaces, start from handcrafted templates, and export your project as a `.zip` archive, standalone `.html` bundle, or `.json` backup.

## Adding Your Gemini API Key

You can connect your Gemini API key in either of two ways:

1. **In-App Settings (Quickest)**: Click **Add Gemini Key** in the top bar and paste your key from [Google AI Studio](https://aistudio.google.com/apikey). It is stored locally in your browser and passed securely to `/api/gemini`.
2. **Vercel Environment Variable (Team / Production)**: Add `GEMINI_API_KEY` in your Vercel Project Settings → Environment Variables and redeploy. Aether IDE automatically detects server-side credentials via `/api/status`.

## Run Locally

Requires Node.js 20+ (zero external npm dependencies):

```bash
npm run dev
```

Open `http://127.0.0.1:3000`.
