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
- **Supabase Auth & Cloud Database (Optional)**: Full PostgreSQL persistence with Row-Level Security (`supabase/schema.sql`), email/password login, confirmation and password-recovery links, and in-app email success screens.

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
│   │   └── supabaseAuth.ts         # Email/password, confirmation links, password recovery
│   ├── drive/
│   │   ├── authClient.ts             # Google Sign-In (tab-scoped OAuth access token)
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
| `APP_URL` | Server | `""` | Public HTTPS site origin used by auth links and the Google Drive OAuth callback flow. |
| `EMAIL_PROVIDER` | Server | `resend` | Server-side email adapter to use for auth messages. |
| `RESEND_EMAIL_API_KEY` | Server | `""` | Resend API key used to send auth emails. Never prefix it with `VITE_`. |
| `EMAIL_FROM` | Server | `PaperBuild <noreply@kaoushikjoy.tech>` | Verified sender address for auth emails. |
| `VITE_SUPABASE_URL` | Client | `""` | Your Supabase project URL. |
| `VITE_SUPABASE_ANON_KEY` | Client | `""` | Your Supabase anonymous public key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server | `""` | Server-only Supabase service-role key used for account deletion and generating auth links. Never prefix it with `VITE_` or expose it to the browser. |
| `GOOGLE_DRIVE_OAUTH_CLIENT_ID` | Server | `""` | Google OAuth web client ID used by the server-side Drive authorization-code flow. |
| `GOOGLE_DRIVE_OAUTH_CLIENT_SECRET` | Server | `""` | Secret for the Google OAuth web client. Never prefix it with `VITE_` or expose it to the browser. |
| `GOOGLE_DRIVE_OAUTH_REDIRECT_URI` | Server | `APP_URL/api/drive/oauth/callback` | Exact OAuth callback URL registered in Google Cloud. |
| `DRIVE_TOKEN_ENCRYPTION_KEY` | Server | `""` | Base64-encoded random 32-byte key used to encrypt Drive refresh tokens at rest. Keep it secret and backed up. |
| `VITE_FIREBASE_API_KEY` | Client/Server | `""` | Firebase Web API key (for Firebase identity and shared-link compatibility). |
| `VITE_FIREBASE_AUTH_DOMAIN` | Client | `""` | Firebase Auth domain (`<project>.firebaseapp.com`). |
| `VITE_FIREBASE_PROJECT_ID` | Client | `""` | Firebase project ID. |
| `VITE_FIREBASE_STORAGE_BUCKET` | Client | `""` | Firebase storage bucket. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Client | `""` | Firebase messaging sender ID. |
| `VITE_FIREBASE_APP_ID` | Client | `""` | Firebase web app ID. |
| `VITE_FIREBASE_MEASUREMENT_ID` | Client | `""` | Optional Firebase Analytics measurement ID. |
| `VITE_GOOGLE_DRIVE_API_URL` | Client | `https://www.googleapis.com/drive/v3` | Google Drive REST API base URL. |
| `VITE_GOOGLE_DRIVE_UPLOAD_API_URL` | Client | `https://www.googleapis.com/upload/drive/v3` | Google Drive multipart upload API base URL. |
| `FIREBASE_IDENTITY_TOOLKIT_URL` | Server | `https://identitytoolkit.googleapis.com/v1` | Firebase Identity Toolkit base URL for server-side ID token verification. |

> **Security Note:** Private AI provider keys, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_EMAIL_API_KEY`, Google OAuth client secrets, and `DRIVE_TOKEN_ENCRYPTION_KEY` are server-only and never exposed to client bundles.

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
2. Open the **SQL Editor** in the Supabase project matching `VITE_SUPABASE_URL` and execute the latest [`supabase/schema.sql`](./supabase/schema.sql). Re-run it after app schema updates. This creates project tables, account-only `project_shares` with viewer/editor RLS, the sharing RPCs, and `get_shared_project`, plus server-only Drive connection/state tables that are not granted to browser roles.
3. In **Authentication -> Providers -> Email**, enable email signups and email confirmation.
4. Enable and configure Google under **Authentication -> Providers**. Supabase Auth is the primary Google login; copy the Supabase callback URL shown there into the Google OAuth client's authorized redirect URIs.
5. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env` and restart the dev server.
6. Set the deployed app URL as the Supabase **Site URL** and add it under **Authentication -> URL Configuration -> Redirect URLs**.
7. Set `SUPABASE_SERVICE_ROLE_KEY` as a server-side environment variable in your host (including Vercel); it is required for account deletion, auth links, and securely managing Drive connection records. Vercel routes `/api/*` through `vercel.json` to the Express handler in `api/index.ts`, so include both files in the deployment. Do not add the service-role key as a `VITE_` variable.

#### Configure Resend for auth email

Supabase remains the identity provider and generates/verifies confirmation, sign-in, and recovery links. PaperBuild's server sends those messages directly through the Resend API; Supabase's built-in email sender and SMTP settings are not used by these flows.

1. Verify `kaoushikjoy.tech` in Resend and create an API key with permission to send email.
2. Set these **server-side** environment variables in `.env` for local development and in Vercel's Environment Variables for production:
   ```env
   EMAIL_PROVIDER=resend
   RESEND_EMAIL_API_KEY=your_resend_api_key
   EMAIL_FROM="PaperBuild <noreply@kaoushikjoy.tech>"
   SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
   APP_URL=https://your-deployed-site.example
   ```
   Never use a `VITE_` prefix for either key. The service-role key is required server-side to generate Supabase Auth links.
3. Add the exact `APP_URL` origin to Supabase **Authentication -> URL Configuration -> Redirect URLs**, and set it as the **Site URL**.
4. Redeploy after setting Vercel environment variables. Signup confirmation, sign-in-link resend, and password recovery email sends use `POST /api/auth/*`; delivery failures are reported in the app rather than silently falling back to Supabase email.

The sender defaults to `PaperBuild <noreply@kaoushikjoy.tech>`. To add or switch providers, implement the `EmailProvider` contract and add its factory to the provider registry in `server/services/emailProvider.ts`; the auth screens and Supabase link-generation flow remain unchanged.

Signed-in project metadata, source files, each project's share settings, account-specific viewer/editor access, and the default compiler preference are synchronized to Supabase. To share with an individual, use the project Share dialog and enter the email of an existing PaperBuild account; the project then appears in that user's Projects list with the owner's name/email. No email notification is sent. Viewers cannot edit files, editors can edit project files, and only the owner can manage sharing or project settings. Disabling the public link does not revoke individual account shares. Offline mode remains browser-local. The Google Drive refresh token is encrypted on the server before storage in a Supabase table unavailable to browser roles. Short-lived Google access tokens remain in memory only and are never stored in browser storage or Supabase.

If Supabase rejects a local project because its ID is already owned by another account, re-running the schema cannot transfer that row. The Projects page marks the blocked local project; export it as ZIP and import it as a new project to upload a separate copy. New projects use full UUIDs to reduce ID collisions.

Users can permanently delete a Supabase account from **Settings -> Profile**. Before deleting the user, the endpoint requires Google to confirm revocation of the saved Drive refresh-token grant; if revocation fails, deletion is cancelled so the connection can be retried. Deleting the Supabase Auth user cascades its `projects`, `project_files`, `project_shares`, `drive_oauth_connections`, and `drive_oauth_states` rows; public share snapshots are also removed for owned cloud projects. Cached project files remain in the current browser as local-only copies, while their Supabase ownership and share metadata are detached. Google Drive files themselves are not deleted, although PaperBuild's saved Drive grant is revoked. A separate Firebase identity is not deleted.

### Google Drive Sync

Google Drive is linked to the signed-in Supabase account through a server-side Google OAuth authorization-code flow. This lets users reconnect from another device without storing refresh tokens in the browser:

1. Enable the Google Drive API and configure the Google OAuth consent screen in Google Cloud. Use a **Web application** OAuth client and allow the least-privilege `https://www.googleapis.com/auth/drive.file` scope.
2. Add the exact callback URI `https://your-site.example/api/drive/oauth/callback` to the OAuth client's authorized redirect URIs. Set `GOOGLE_DRIVE_OAUTH_REDIRECT_URI` to that same URL; local development can use `http://localhost:3000/api/drive/oauth/callback`.
3. Configure these **server-only** environment variables locally and in Vercel:
   ```env
   GOOGLE_DRIVE_OAUTH_CLIENT_ID=your_web_client_id
   GOOGLE_DRIVE_OAUTH_CLIENT_SECRET=your_web_client_secret
   GOOGLE_DRIVE_OAUTH_REDIRECT_URI=https://your-site.example/api/drive/oauth/callback
   DRIVE_TOKEN_ENCRYPTION_KEY=base64_encoded_32_byte_key
   APP_URL=https://your-site.example
   SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key
   ```
   Generate an encryption key with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`. Back it up securely; losing it prevents decrypting stored Drive connections. Never prefix these secrets with `VITE_`.
4. Run the latest `supabase/schema.sql` in the matching Supabase project. Drive refresh tokens are encrypted with AES-256-GCM and stored in tables with RLS enabled and no browser-role grants. The browser only receives short-lived access tokens in memory.
5. Redeploy after setting Vercel variables. Users must sign in to their PaperBuild account and click **Connect Google Drive** once per Google account. Future sessions/devices refresh access server-side. **Settings -> Profile -> Disconnect** removes the saved connection and asks Google to revoke it. Account deletion requires Google to confirm Drive authorization revocation before PaperBuild deletes the account.

Firebase remains separate for Firebase identity and legacy shared-link compatibility; it does not store or refresh Drive OAuth credentials.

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
| `POST` | `/api/auth/signup` | Generates a Supabase signup link and sends it through the configured email provider. |
| `POST` | `/api/auth/sign-in-link` | Generates a one-time Supabase sign-in link and sends it through the configured email provider. |
| `POST` | `/api/auth/password-reset` | Generates a Supabase password-recovery link and sends it through the configured email provider. |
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
- **Row-Level Security**: Supabase enforces project access at the database layer. Owners and explicitly shared recipients can read projects; owners and editors can write files, while project settings and sharing remain owner-only.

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
