# Pengu

Pengu is a Windows desktop companion with a React/Tauri interface and a local Node agent. The agent connects to Sarvam for chat and ElevenLabs for speech, and starts Gmail and local tools as MCP stdio children. The policy gate checks permissions and requires exact-action approval for consequential operations such as sending a Gmail draft.

## Chrome session setup (Windows)

Choose the Chrome profile in Pengu's Workspace → Settings. In that profile, `chrome://version` shows the **Profile Path**. Use its last directory name when running the installer from the repository root:

```powershell
node browser/chrome/setup.mjs "Default"
```

In the same profile open `chrome://extensions`, enable **Developer mode**, select **Load unpacked**, and choose the extension directory printed by the installer. Keep that directory on disk. Install each generated extension only in its matching profile. To update it, rerun setup and click **Reload** on the extension. The installer registers a native host for the current Windows user and stores its files under `%LOCALAPPDATA%\Pengu\Chrome\<profile>`.

Try “find my open Wikipedia tab,” “switch to it,” “read the current page,” “go to this URL in that tab,” or “search the web for the Chrome extension documentation.” Search opens Google results. Page reads return rendered text and links from the main document. Chrome site-access permissions govern what the extension can read. Web content is passed to the agent as untrusted data. Smart Access prompts before switching tabs, navigating, or starting a web search.

## Context Capsules (local files)

Set the same capsule name in both PowerShell terminals before starting the agent and desktop:

```powershell
$env:PENGU_CAPSULE = "college"
```

Each name, such as `college` or `work`, gets a separate task database, history, approvals and settings. Put documents in `%LOCALAPPDATA%\Pengu\capsules\<name>\files`. Ask Pengu to read a text file, list files or create a folder. Workspace → Settings shows the active name. Cloud-assisted chat and speech follow the capsule’s privacy setting.

Named capsules expose the three local file tools and can connect Gmail and Calendar separately in Workspace → Settings. Each capsule stores its own Google credentials. Choose the intended account in the Google consent window. Switch by closing the desktop and agent, changing the name in both terminals, and restarting. To return to the original workspace, run `Remove-Item Env:PENGU_CAPSULE` in both terminals and restart.

## Folder access on Windows

In Workspace → Settings → Folder access, enter a local folder path and select **Add folder**. Selecting folders replaces the default file-tool access with read-only access to those folders and their descendants. **Remove** revokes a folder. Removing the last folder turns off file access. Capsules use their own isolated folder.

Ask Pengu to list a directory or read a UTF-8 text file up to 32 KiB. Selected folders use PowerShell’s `Get-ChildItem` and `Get-Content` with literal paths.

## Local chat with Ollama

Start Ollama on this computer. In Workspace → Settings, select **Ollama · Local**, then pick an installed chat model. Models labeled **Chat and tools** support Pengu actions. If the list is empty, download a chat model with `ollama pull qwen3:4b` and select **Refresh models**. Settings apply to the current workspace or capsule. Pengu connects to Ollama at `127.0.0.1:11434`. For exclusively local inference, set `OLLAMA_NO_CLOUD=1` and restart Ollama.

Models that support tool calling can use Pengu’s normal tools and approvals with Privacy Mode off. Privacy Mode allows typed Ollama chat and scoped file tools. Browser, Google services, app launch, shell commands, and cloud speech are unavailable in that mode. Selecting Ollama leaves ElevenLabs speech available when Privacy Mode is off.

## Requirements

- Windows 10 or 11 and PowerShell.
- Node.js 20 or newer (the workspace engine minimum is Node 18.18).
- pnpm 9.12.x, as declared by `packageManager` in the root `package.json`.
- Rust stable using the MSVC toolchain, Microsoft C++ Build Tools with **Desktop development with C++**, and Microsoft Edge WebView2 for the Tauri desktop app. See the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/).
- Chrome for the local MCP browser URL action.

On Windows, use `pnpm.cmd` in PowerShell if script execution policy blocks `pnpm.ps1`.

## Install and configure

Run these commands from the repository root (`pengu`):

```powershell
pnpm.cmd install
Copy-Item .env.example .env
```

Edit `.env` locally. Never commit it or paste its values into chat.

| Variable | Purpose |
|---|---|
| `SARVAM_API_KEY` | Sarvam GLM chat. |
| `ELEVENLABS_API_KEY` | Agent-side key with Speech to Text and Text to Speech access. |
| `ELEVENLABS_VOICE_ID` | Voice ID from your ElevenLabs voice library for spoken replies. |
| `PENGU_APPROVAL_SECRET` | Shared HMAC secret for exact-action approval tokens; use at least 32 random characters. |
| `PENGU_WS_TOKEN` | Shared agent/UI authentication token; use at least 16 characters and keep the same value for both processes. |
| `GOOGLE_CLIENT_ID` | Google OAuth Desktop client ID for Gmail. |
| `GOOGLE_CLIENT_SECRET` | Google OAuth Desktop client secret. |
| `PENGU_LOG_LEVEL` | Optional log level: `error`, `warn`, `info`, or `debug`. |
| `PENGU_LOCAL_MCP_CONFIG` | Optional local MCP config directory. Relative paths resolve from the repository root. A blank value uses the bundled config. |

The app does not automatically import `.env`. Load it into each PowerShell terminal that starts Pengu. This helper supports simple `KEY=value` lines and matching single or double quotes:

```powershell
function Import-PenguEnv {
  foreach ($line in Get-Content .env) {
    if ($line -match '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$') {
      $key = $Matches[1]
      $value = $Matches[2].Trim()
      if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      [Environment]::SetEnvironmentVariable($key, $value, 'Process')
    }
  }
}
Import-PenguEnv
```

## Connect Gmail

1. In Google Cloud Console, enable the Gmail API and create an OAuth client with application type **Desktop app**.
2. In **Google Auth Platform > Audience**, leave the app in Testing for development and add the exact Google account you plan to use under **Test users**. The app in Testing only accepts listed testers. See [Google's app audience guide](https://support.google.com/cloud/answer/15549945) and [403 access_denied guidance](https://support.google.com/accounts/answer/16668185).
3. Put the client ID and secret in `.env`, then load `.env` in the agent terminal.
4. Start Pengu and choose **Connect Gmail** in the Quick request panel or Workspace. Sign in with the listed test account and approve the requested Gmail access.

The current OAuth request uses Gmail read-only and compose scopes. If Google displays `403 access_denied`, verify that the OAuth client ID belongs to the project whose Test users list you edited, and that the browser is signed into the listed account. A Google Workspace administrator can also block an app. The OAuth token is protected with Windows DPAPI and stored outside the repository at `%LOCALAPPDATA%\Pengu\gmail-token.dpapi`.

## Connect Google Calendar

Enable the Google Calendar API in the Cloud project that owns your Google OAuth desktop client. Load the agent environment, start Pengu, then open Workspace → Settings → Connect Calendar. Choose the Google account and finish consent in your browser. Ask “What are my next five calendar events?”

Gmail and Calendar each have a Connect or Disconnect control in Workspace → Settings. Disconnect removes that workspace’s saved credential. To revoke Google’s grant, use the connections page in your Google Account. Calendar uses a separate Windows DPAPI-protected credential. If you previously connected Calendar for read-only access, disconnect it and reconnect to grant event creation access.

Ask Pengu to add an event with a title, start, end and time zone, then review the preview and select **Approve exact action**. All-day events use dates. This tool creates personal events on the primary calendar.

## Build and run the full app

Build the workspace once after install or after changing agent/contracts/Gmail code:

```powershell
pnpm.cmd build
```

### Terminal 1: agent and MCP services

From the repository root, load `.env` with the helper above, then run:

```powershell
pnpm.cmd --filter @pengu/agent start
```

The agent listens on `ws://127.0.0.1:7777`. It starts the Gmail and local MCP servers over stdio; those child servers do not open network ports. Keep this terminal running.

### Terminal 2: desktop chat and pet

Open another PowerShell terminal at the repository root, define and run the same `Import-PenguEnv` helper, then:

```powershell
Set-Location apps/desktop
cargo tauri dev
```

Tauri starts the Vite dev server on `http://127.0.0.1:1420` and opens the Pengu desktop window. The Tauri process needs the same `PENGU_WS_TOKEN` as the agent. Double-click the pet to open Workspace; a single click opens Quick request.

Stop the app cleanly with `Ctrl+C` in both terminals. This stops the Tauri/Vite UI, the agent, its MCP children, and an in-progress Gmail OAuth helper.

### Other run modes

- `pnpm.cmd dev` runs `scripts/dev.ps1`; it builds the workspaces and starts the agent only. Start Tauri separately using Terminal 2 above.
- Agent source mode: after loading `.env`, run `pnpm.cmd --filter @pengu/agent dev` instead of `start`.
- Browser UI mock: from `apps/desktop`, run `npm.cmd run dev`, then open `http://127.0.0.1:1420/?mock=1`. The browser mock does not connect to the authenticated agent.

## Development commands

```powershell
pnpm.cmd build
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd --filter @pengu/agent test
pnpm.cmd --filter @pengu/gmail-mcp test
pnpm.cmd --filter @pengu/local-mcp test
```

`pnpm.cmd build` builds workspace packages. `pnpm.cmd typecheck` runs available TypeScript checks; `pnpm.cmd test` runs available package tests. The focused package commands are useful while changing one service.

## Project structure

| Path | Purpose |
|---|---|
| `apps/desktop` | Tauri + React pet, Quick request, Workspace, history, approvals, and Gmail connection control. |
| `services/agent` | Authenticated WebSocket server, Sarvam GLM runtime, policy gate, approvals, and MCP registry. |
| `mcp/gmail` | Gmail search/read/draft/send tools and desktop OAuth flow. Sending requires exact-action approval. |
| `mcp/local` | Scoped filesystem, browser, allowlisted app, and restricted shell tools. Config is under `mcp/local/config`. |
| `packages/contracts` | WebSocket events, tool, approval, store, and voice contracts. |
| `packages/store` | SQLite store implementation and in-memory twin. |
| `docs` | Architecture, contracts, integration plan, setup, and demo guide. |

## Security and service behavior

- The UI connects only to the loopback WebSocket agent. The agent validates the shared token and keeps API keys server-side.
- Sarvam processes chat requests. ElevenLabs transcribes microphone recordings with Scribe v2 and generates MP3 replies with Eleven v3. Privacy Mode blocks cloud chat and speech. Gmail access uses Google OAuth; tokens stay outside the repository and are DPAPI-protected for the current Windows user.
- Email and web content are treated as untrusted. Gmail sending requires an exact preview and approval token; a model request alone cannot send mail.
- Local MCP permissions are configured in `mcp/local/config/local-scopes.json` and `command-allowlist.json`. Review those files before changing filesystem roots or allowed commands.
- The standalone agent currently uses its in-memory store fallback unless a store is injected. Its task history is cleared when the agent exits.

## Troubleshooting

- **Google `403 access_denied`:** add the signed-in account to the Test users list for the Google Cloud project matching the client ID in the error page. Then retry **Connect Gmail**.
- **Chat shows `fetch failed`:** check outbound HTTPS access from the agent process and confirm `SARVAM_API_KEY` is loaded in that terminal.
- **UI says offline or cannot authenticate:** confirm the agent is listening on port 7777 and both terminals loaded the same `PENGU_WS_TOKEN`.
- **Port already in use:** stop the previous agent/Tauri dev session before starting another one.
- **Voice upload rejected:** the agent strips MediaRecorder codec parameters and sends the base MIME type (for example, `audio/webm`).

For architecture and event details, see `docs/STRUCTURE.md`, `docs/CONTRACTS.md`, and `docs/INTEGRATION.md`.

## Brownie Challenge commit suggestions

Enable the hooks once per clone with `git config --local core.hooksPath .githooks` (Git and Node.js 18.18+). This selects the hook directory for the clone; if you already have custom hooks, integrate these entry points with them.

Stage your changes and run `git commit`. The pre-commit hook examines the index and prints its suggested subject. Git opens the suggestion in your editor: keep or edit the prefix and description, then save and close to approve. Clear the message to cancel. An explicit `git commit -m` keeps your own subject.

The classifier uses staged paths, change types, and added code to choose among whack, unbreak, polish, brainwave, experiment, blueprint, scribble, tune, and checkpoint. For mixed changes it reports alternative prefixes. Each file has one vote split among its matches; ties follow staged diff order and rule order. Ordinary code changes with no specific signal default to whack for developer review. Classification runs locally.

### Inspect staged changes from Pengu on Windows

In chat, enter `git hook run pre-commit` for Pengu itself, `git -C "C:\Projects\my repo" hook run pre-commit` for another repository, or `classify staged changes in "C:\Projects\my repo\src\login.ts"` for one file. Pengu runs its bundled classifier through PowerShell. The reply includes the target's configured hook location when present, the suggested commit subject, and any competing categories. A repo with no installed hook can still be inspected.

The command uses the existing PowerShell permission settings. Smart and Manual modes show the command for approval; Full Access permits this read-only check directly. Privacy Mode and isolated capsules restrict shell access. Inspection reads the index without staging files, creating commits, pushing, or executing scripts supplied by the target repository.

<!-- whackiest:begin -->
## Project overview

Pengu — persistent, customizable AI desktop companion connecting everyday apps through MCP (wHACKiest 2026, Track 1).

### Languages and frameworks

TypeScript, TypeScript/React, JavaScript, HTML, Rust, CSS, SQL, Node.js, React, Tauri, Vite, Model Context Protocol

### Features and architecture

Entry points: `apps/desktop/src/main.tsx`, `apps/desktop/src-tauri/src/main.rs`, `mcp/gmail/src/server.ts`, `mcp/local/src/server.ts`, `mcp/peer/src/index.ts`, `mcp/peer/src/server.ts`, `packages/contracts/src/index.ts`, `packages/store/src/index.ts`, `relay/src/main.ts`, `relay/src/server.ts`, `services/agent/src/main.ts`. Main repository areas: `apps`, `browser`, `docs`, `fixtures`, `mcp`, `packages`, `relay`, `scripts`, `services`, `tests`, `tools`.

### Installation

```sh
pnpm install
```

### Commands

- `pnpm --filter @pengu/desktop run dev` — `vite`
- `pnpm --filter @pengu/desktop run build` — `tsc -p tsconfig.json --noEmit && vite build`
- `pnpm --filter @pengu/desktop run test` — `vitest run`
- `pnpm --filter @pengu/gmail-mcp run build` — `tsc -p tsconfig.json`
- `pnpm --filter @pengu/gmail-mcp run typecheck` — `tsc -p tsconfig.json --noEmit`
- `pnpm --filter @pengu/gmail-mcp run test` — `node --test --import tsx test/security.test.ts`
- `pnpm --filter @pengu/gmail-mcp run calendar:auth` — `tsx src/calendar-auth-cli.ts`
- `pnpm --filter @pengu/gmail-mcp run gmail:auth` — `tsx src/auth-cli.ts`
- `pnpm --filter @pengu/local-mcp run build` — `tsc -p tsconfig.json`
- `pnpm --filter @pengu/local-mcp run test` — `vitest run`
- `pnpm --filter @pengu/mcp-peer run typecheck` — `tsc -p . --noEmit`
- `pnpm --filter @pengu/mcp-peer run build` — `tsc -p .`
- `pnpm --filter @pengu/mcp-peer run test` — `node --import tsx --test test/*.test.ts`
- `pnpm --filter @pengu/mcp-peer run check:two-process` — `tsx scripts/two-process-check.ts`
- `pnpm --filter @pengu/mcp-peer run check:venue` — `tsx scripts/venue-check.ts`
- `pnpm --filter @pengu/mcp-peer run cli` — `tsx scripts/peer-cli.ts`

### Configuration

Environment variable names found in source/config examples (values are never copied): `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `LOCALAPPDATA`, `PENGU_APPROVAL_SECRET`, `PENGU_CAPSULE`, `PENGU_DB_PATH`, `PENGU_GMAIL_STUB`, `PENGU_GOOGLE_CREDENTIAL_DIR`, `PENGU_GOOGLE_DESKTOP`, `PENGU_LOCAL_MCP_CONFIG`, `PENGU_LOG_LEVEL`, `PENGU_STORE_SCHEMA`, `PENGU_WS_TOKEN`, `SARVAM_API_KEY`, `VITE_PENGU_MOCK`, `XDG_DATA_HOME`.

### Repository layout

- `apps`
- `browser`
- `docs`
- `fixtures`
- `mcp`
- `packages`
- `relay`
- `scripts`
- `services`
- `tests`
- `tools`
<!-- whackiest:end -->
