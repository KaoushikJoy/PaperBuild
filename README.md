# PaperBuild

**An open-source, local-first web LaTeX IDE with VS Code–style inline AI diffs, selectable PDF preview + SyncTeX, in-browser Git, Google Drive sync, and optional Supabase cloud persistence.**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6.svg)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF.svg)](https://vitejs.dev/)

---

## Overview

PaperBuild brings a modern code-editor workflow to academic and technical LaTeX writing. Projects live in a fast browser-based Virtual File System (IndexedDB) so editing works offline and instantaneously, while optional integrations let you back up and collaborate via **Google Drive**, sync projects and accounts with **Supabase**, manage history with **in-browser Git**, compile with **TeX Live (Docker)** or a **zero-setup built-in TypeScript LaTeX-to-PDF engine**, and edit with a **multi-provider AI assistant** that renders inline diffs directly inside Monaco Editor.

---

## Key Features

### Editor & Workspace
- **Monaco LaTeX & BibTeX Editor**: Syntax highlighting, multi-tab editing, keyboard shortcuts (`Ctrl/Cmd + B` to compile), and diagnostic squiggles synced with build errors/warnings.
- **Dedicated Projects Hub**: Browse, search, filter by TeX engine (`pdflatex`, `xelatex`, `lualatex`), create, delete, and import/export `.zip` archives across all your projects.
- **File Explorer & Asset Management**: Create, rename, and delete files or upload figures and `.bib` assets directly into the project Virtual File System.
- **Problems & Build Log Drawer**: Inspect parsed diagnostics (errors, warnings, line numbers, excerpts) and jump straight to offending lines, or view raw compiler output.

### AI Writing & Refactoring Assistant
- **Floating Liquid-Glass Command Bar**: Docked at the bottom of the editor with an expandable conversation history drawer, upward mode/provider menus, and a **Stop** button to abort streaming requests at any time.
- **VS Code–Style Inline Diffs**: Proposed AI edits highlight added/removed lines in the editor with per-hunk **Accept Change** / **Reject Change** CodeLens actions, a sticky file-level accept/reject/navigate bar, and a side-by-side diff preview modal.
- **Three Execution Modes**:
  - **Review**: AI proposes changes as reviewable patches before modifying files.
  - **Auto-Accept**: Applies AI edits automatically while keeping diff review flow responsive.
  - **Autopilot**: Lets the assistant edit, compile, inspect logs, and iterate until the document builds cleanly.
- **Multi-Provider Support**:
  - **Gemini** (`@google/genai` Interactions API)
  - **OpenAI-Compatible Endpoints** (OpenAI, OpenRouter, Groq, DeepSeek, LiteLLM, Ollama, vLLM, or any `/v1/chat/completions` provider)

### PDF Preview, SyncTeX & Compilation
- **Selectable PDF Preview (`pdfjs-dist`)**: Crisp canvas rendering paired with an aligned, copyable text layer (`cursor-text`), zoom controls, page navigation, and PDF download.
- **Bidirectional SyncTeX**: Jump from source line to PDF location or `Ctrl/Cmd + Click` in the PDF to jump back to the exact `.tex` line.
- **Flexible Compilation Pipeline**:
  - **Dockerized TeX Live (`Dockerfile.tex`)**: Sandboxed `latexmk` execution (`--network none`, `--read-only`, `--cap-drop=ALL`, memory/CPU/PID limits) supporting `pdflatex`, `xelatex`, and `lualatex`.
  - **Built-in TypeScript LaTeX Compiler (`pdf-lib`)**: Zero-dependency fallback compiler that renders headings, sections, abstracts, lists, math approximations, tables, and SyncTeX mappings out of the box when Docker TeX Live is disabled or unavailable.

### Version Control, Sync & Authentication
- **In-Browser Git (`isomorphic-git`)**: Initialize repositories, stage/unstage files, commit changes, view unified diffs, and switch branches directly inside the browser VFS.
- **Mutually Exclusive Right Pane**: Toggle cleanly between **Preview** and **Git** in the workspace top bar.
- **Google Drive Sync**: Sign in with Google (`drive.file` scope) to sync project folders under `PaperBuild/<slug>__<id>/`, using serialized per-project sync locks and SHA-256 verification to prevent spurious conflicts.
- **Supabase Auth & Cloud Database (Optional)**: Full PostgreSQL persistence with Row-Level Security (`supabase/schema.sql`), email/password login, signup verification (magic link + 6-digit OTP), and forgot-password recovery.

---

## Architecture & Project Structure

```text
.
├── server.ts                       # Express backend + Vite middleware (port 3000)
├── server/
│   └── services/
│       ├── agentService.ts         # Streaming SSE AI agent (Gemini & OpenAI-compatible)
│       ├── compileService.ts       # Docker TeX Live + built-in fallback pipeline
│       ├── synctexStore.ts         # In-memory SyncTeX forward/inverse lookup store
│       └── tsTexCompiler.ts        # Pure-TypeScript LaTeX-to-PDF fallback engine
├── src/
│   ├── App.tsx                     # Root workspace & project router
│   ├── agent/agentClient.ts        # Frontend SSE client for AI agent & providers
│   ├── components/
│   │   ├── agent/                  # FloatingAgentBar (liquid-glass dock + drawers)
│   │   ├── auth/                   # AuthConnectScreen (Supabase, Google, local mode)
│   │   ├── common/                 # Shared dialogs
│   │   ├── editor/                 # MonacoLaTeX, EditorTabs, LogDrawer, DiffPreviewModal
│   │   ├── explorer/               # FileTree & asset uploader
│   │   ├── git/                    # GitPanel (status, diff, commit, branches)
│   │   ├── layout/                 # TopBar (pane switches, compile, sync, export)
│   │   ├── preview/                # PdfViewer (pdfjs-dist canvas + selectable TextLayer)
│   │   └── projects/               # ProjectsPage (dashboard, search, ZIP import)
│   ├── db/
│   │   ├── projectRepository.ts    # Supabase PostgreSQL project & file sync
│   │   └── supabaseAuth.ts         # Email/password, OTP verification, password reset
│   ├── drive/
│   │   ├── authClient.ts           # Google Sign-In (in-memory OAuth access token)
│   │   ├── driveClient.ts          # Google Drive REST API v3 wrapper
│   │   └── syncEngine.ts           # Per-project serialized sync & SHA-256 checks
│   ├── git/gitEngine.ts            # isomorphic-git wrapper backed by VFS
│   ├── lib/
│   │   ├── inlineDiff.ts           # Line-level & hunk-level diff engine for Monaco
│   │   ├── latexLanguage.ts        # Monaco LaTeX/BibTeX language definitions
│   │   ├── starterProject.ts       # Default sample LaTeX project
│   │   └── supabaseClient.ts       # Conditional Supabase client initializer
│   ├── shared/types.ts             # Shared TypeScript & Zod schemas
│   ├── store/useIdeStore.ts        # Zustand global IDE & inline-diff state
│   └── vfs/
│       ├── pathGuard.ts            # Strict path normalization & traversal protection
│       ├── vfs.ts                  # IndexedDB-backed Virtual File System
│       └── vfsFsAdapter.ts         # Node fs-compatible adapter for isomorphic-git
├── supabase/schema.sql             # PostgreSQL tables, indexes, and RLS policies
├── Dockerfile.tex                  # Hardened TeX Live container image for latexmk
├── docker-compose.yml              # Production container compose definition
└── .env.example                    # Environment variable template
```

---

## Quick Start

### Prerequisites
- **Node.js 20+** and **npm** (or **Bun**)
- *(Optional)* **Docker** — only required if you want full `texlive/texlive` compilation (`PAPERBUILD_TEX_DOCKER=true`). Without Docker, PaperBuild automatically uses the built-in TypeScript LaTeX compiler.
- *(Optional)* **Gemini API key** and/or an **OpenAI-compatible API key** for the AI assistant.
- *(Optional)* A **Supabase** project for cloud auth & project storage.

### 1. Clone & Install

```bash
git clone https://github.com/<your-org>/paperbuild.git
cd paperbuild
npm install
```

### 2. Configure Environment Variables

Copy the example environment file and fill in the services you want to enable:

```bash
cp .env.example .env
```

All external integrations are optional—you can launch PaperBuild immediately in **Local Mode** and configure AI, Supabase, or Docker TeX whenever you're ready.

### 3. Run in Development

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 4. Production Build & Start

```bash
npm run lint     # Type-check with tsc --noEmit
npm run build    # Build frontend bundle into dist/
NODE_ENV=production npm start
```

---

## Environment Variables Reference

| Variable | Side | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Server | `""` | Google Gemini API key for the AI assistant. |
| `GEMINI_MODEL` | Server | `gemini-helium` | Gemini model ID passed to `@google/genai`. |
| `GEMINI_API_ENDPOINT_HOST` | Server | `generativelanguage.googleapis.com` | Gemini API endpoint host displayed by provider status. |
| `OPENAI_COMPAT_BASE_URL` | Server | `https://api.openai.com/v1` | Base URL for any OpenAI-compatible `/chat/completions` provider. |
| `OPENAI_COMPAT_API_KEY` | Server | `""` | API key for the OpenAI-compatible provider. |
| `OPENAI_COMPAT_MODEL` | Server | `gpt-4o` | Model name for the OpenAI-compatible provider. |
| `PAPERBUILD_TEX_DOCKER` | Server | `false` | Set to `true` to compile inside the `paperbuild-tex:latest` Docker sandbox. |
| `APP_URL` | Server | `""` | Public URL where the app is hosted (used for callbacks/links). |
| `VITE_SUPABASE_URL` | Client | `""` | Your Supabase project URL. |
| `VITE_SUPABASE_ANON_KEY` | Client | `""` | Your Supabase anonymous public key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server | `""` | Supabase service-role key used only by the authenticated account-deletion endpoint. Never prefix it with `VITE_` or expose it to the browser. |
| `VITE_FIREBASE_API_KEY` | Client/Server | `""` | Firebase Web API key (for Google Sign-In and shared link verification). |
| `VITE_FIREBASE_AUTH_DOMAIN` | Client | `""` | Firebase Auth domain (`<project>.firebaseapp.com`). |
| `VITE_FIREBASE_PROJECT_ID` | Client | `""` | Firebase project ID. |
| `VITE_FIREBASE_STORAGE_BUCKET` | Client | `""` | Firebase storage bucket. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Client | `""` | Firebase messaging sender ID. |
| `VITE_FIREBASE_APP_ID` | Client | `""` | Firebase web app ID. |
| `VITE_FIREBASE_MEASUREMENT_ID` | Client | `""` | Optional Firebase Analytics measurement ID. |
| `VITE_GOOGLE_DRIVE_SCOPE` | Client | `https://www.googleapis.com/auth/drive.file` | Google Drive OAuth scope requested on sign-in. |
| `VITE_GOOGLE_DRIVE_API_URL` | Client | `https://www.googleapis.com/drive/v3` | Google Drive REST API base URL. |
| `VITE_GOOGLE_DRIVE_UPLOAD_API_URL` | Client | `https://www.googleapis.com/upload/drive/v3` | Google Drive multipart upload API base URL. |
| `FIREBASE_IDENTITY_TOOLKIT_URL` | Server | `https://identitytoolkit.googleapis.com/v1` | Firebase Identity Toolkit base URL for server-side ID token verification. |

> **Security Note:** Private AI provider keys (`GEMINI_API_KEY`, `OPENAI_COMPAT_API_KEY`) and `SUPABASE_SERVICE_ROLE_KEY` are read **only on the Express server** and never exposed to client bundles.

---

## Setting Up Optional Integrations

### AI Providers (Gemini & OpenAI-Compatible)

You can configure either or both providers in `.env` and switch between them at runtime from the AI bar's upward provider menu:

- **Gemini**: Set `GEMINI_API_KEY` and optionally `GEMINI_MODEL`.
- **OpenAI / OpenRouter / Groq / DeepSeek / Ollama / LiteLLM**:
  ```env
  OPENAI_COMPAT_BASE_URL="https://openrouter.ai/api/v1"
  OPENAI_COMPAT_API_KEY="sk-or-..."
  OPENAI_COMPAT_MODEL="anthropic/claude-3.5-sonnet"
  ```

### Supabase (Accounts & Cloud Project Storage)

1. Create a project in [Supabase](https://supabase.com/).
2. Open the **SQL Editor** in your Supabase Dashboard and execute the latest [`supabase/schema.sql`](./supabase/schema.sql). Re-run it after app schema updates. This creates `public.projects`, `public.project_files`, authenticated table grants protected by Row-Level Security (`auth.uid() = owner_id`), and the `get_shared_project` RPC for public view links.
3. In **Authentication -> Providers -> Email**, enable email signups/OTP codes as desired.
4. Enable and configure Google under **Authentication -> Providers**. Supabase Auth is the primary Google login; copy the Supabase callback URL shown there into the Google OAuth client's authorized redirect URIs.
5. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env` and restart the dev server.
6. Add the deployed app URL under Supabase **Authentication -> URL Configuration -> Redirect URLs**.
7. For permanent account deletion, set `SUPABASE_SERVICE_ROLE_KEY` as a server-side environment variable in your host (including Vercel), then redeploy. The Vercel API function is exposed under `/api/*`; do not add the service-role key as a `VITE_` variable.

Signed-in project metadata, source files, each project's share settings, and the default compiler preference are synchronized to Supabase. Share permissions are set per project. Offline mode remains browser-local. Google Drive access tokens stay in memory and are not written to Supabase; passwords and provider secrets are managed by their auth providers, not copied into app tables.

Users can permanently delete a Supabase account from **Settings -> Profile**. The endpoint verifies the current session, removes account-owned share snapshots, then deletes the Supabase Auth user (which cascades its cloud project and file rows). Matching cached cloud projects are removed from the current browser. Offline-only local projects and the separate Firebase/Google Drive identity and files are not deleted.

### Google Drive Sync

Google Drive is a separate, optional connection through Firebase Auth, requesting only the least-privilege `VITE_GOOGLE_DRIVE_SCOPE` (`https://www.googleapis.com/auth/drive.file`). The app's primary Google login is handled by Supabase Auth:
- Access tokens are cached strictly in memory (never written to `localStorage` or `sessionStorage`).
- Configure `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, and `VITE_FIREBASE_APP_ID` in `.env`, enable Google Sign-In in Firebase Authentication, and enable the Google Drive API in your Google Cloud Console.
- For Vercel, set those `VITE_FIREBASE_*` values in the project's Environment Variables for the deployments you use, then redeploy (Vite embeds them at build time).
- In Firebase Console, add the deployed hostname (without `https://`) under **Authentication -> Settings -> Authorized domains**. Enable the Google provider under **Authentication -> Sign-in method**. Add each production or preview hostname that should support sign-in.
- In Google Cloud, add Firebase's handler URL (`https://<your-firebase-auth-domain>/__/auth/handler`) to the authorized redirect URIs for Firebase's OAuth client.
- Firebase and Supabase can use separate Google OAuth clients. The Firebase popup is used only when the user connects Google Drive.

### Dockerized TeX Live Compilation (Full Package Support)

To compile with full TeX Live (`pdflatex`, `xelatex`, `lualatex`, BibTeX, TikZ, etc.) instead of the built-in TypeScript fallback:

1. Build the sandboxed TeX worker image from [`Dockerfile.tex`](./Dockerfile.tex):
   ```bash
   docker build -f Dockerfile.tex -t paperbuild-tex:latest .
   ```
2. Enable it in `.env`:
   ```env
   PAPERBUILD_TEX_DOCKER="true"
   ```
3. Restart the server (`npm run dev` or `npm start`).

Each compilation runs in an isolated container (`--network none`, `--read-only`, `--cap-drop=ALL`, `--pids-limit=64`, `--memory=512m`, `--cpus=1`, `-no-shell-escape`).

---

## Backend API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check returning `{ ok, service, timestamp }`. |
| `GET` | `/api/agent/providers` | Returns configured status and default model for each AI provider. |
| `POST` | `/api/agent/step` | Server-Sent Events (SSE) endpoint streaming AI status, tool calls, patch ops, and replies. |
| `POST` | `/api/compile` | Compiles submitted project files via Docker TeX Live or built-in compiler and returns base64 PDF + diagnostics. |
| `POST` | `/api/synctex/forward` | Maps `{ jobId, file, line }` to `{ page, x, y, width, height }`. |
| `POST` | `/api/synctex/inverse` | Maps `{ jobId, page, x, y }` to `{ file, line }`. |
| `POST` | `/api/shares` | Publishes or updates project share settings (`public` vs `authenticated`) and snapshots. |
| `GET` | `/api/shares/:token` | Resolves a shared project link, enforcing account sign-in verification when required. |

---

## Security & Sandboxing

- **Path Confinement**: Both the browser VFS (`src/vfs/pathGuard.ts`) and the server compiler (`server/services/compileService.ts`) reject absolute paths, null bytes, backslashes, and `..` traversal segments.
- **No Shell Escape**: TeX Live runs with `-no-shell-escape` inside a network-disabled, read-only root container.
- **Rate Limiting**: Express routes `/api/compile` (40 req/min) and `/api/agent/step` (20 req/min) enforce per-IP sliding-window rate limits.
- **Row-Level Security**: Supabase queries and mutations are enforced at the database layer using `auth.uid() = owner_id` policies.

---

## Contributing

Contributions are welcome! To contribute:

1. Fork the repository and create a feature branch (`git checkout -b feat/my-feature`).
2. Run type-checking and build verification before opening a pull request:
   ```bash
   npm run lint
   npm run build
   ```
3. Open a pull request with a clear description of the change and any testing steps.

---

## License

PaperBuild is open-source software licensed under the **Apache License, Version 2.0**. See [`LICENSE`](./LICENSE) for the full license text.
