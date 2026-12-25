# Jasmine Mobile Remote — Architecture, Protocol & Maintenance Spec

The v3.11.0 Desktop Bridge uses local replies first for basic text and checks the shared [Gemini estimate](../AI_HANDOVER/API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) before new generation and speech operations. The phone has no budget settings endpoint. PWA v9 is unchanged.

In `monitorCallAudio`, use a zero-argument animation callback for visible pages. The browser passes a timestamp, which previously acted like a true timer flag. Only the hidden-page interval calls `loop(true)`. Check [the v9 results](../PROJECT_HANDOVER.md#mobile-call-20261218) before physical phone testing.

Desktop merge preserves mobile messages across explicit desktop revisions. Auto-title requests recheck the current title inside the queued write. The relay protocol is unchanged. Both desktop copies serve [PWA v9](../PROJECT_HANDOVER.md#desktop-sync-0c880dc2). Reload existing phone tabs after starting the updated desktop.

Technical reference for AI coding agents and developers working on Jasmine Mobile Remote (`Tarika A`: Browser PWA + Cloudflare Worker + Laptop `MobileBridge`).

---

## 1. End-to-End Flow

1. **Desktop Startup (`source/electron/main.js` -> `MobileBridge`)**
   - `MobileBridge` listens locally on `127.0.0.1:18765` (plus TLS server if configured) and serves the Browser PWA from `source/electron/pwa/` at `/` and `/remote`.
   - `getStatusSnapshot()` exposes `webPairUrl` (`https://<host>/remote#pair=<json-or-encoded>`), `qrDataUrl`, `connectedPhones`, `activeModel`, and `voiceProfile`.
   - Desktop UI (`source/dist/assets/index-*.js`) displays the QR code, **Copy Pair Link**, Cloudflare Remote URL input, and **Paired Devices -> Revoke** controls (`mobile-bridge:revoke-device` IPC). `resolveApkPath()` defaults to `null` (legacy APK UI hidden unless `JASMINE_LEGACY_APK=1`).

2. **Cloudflare Reverse Proxy (`remote/jasmine-remote/worker.mjs`)**
   - Routes traffic through VPC Service binding `JASMINE` to `127.0.0.1:18765`.
   - Allows `GET`/`HEAD` for static PWA shell paths (`/`, `/remote`, `/remote/*`, `/sw.js`) without query tokens.
   - Enforces strict `Origin` check (`https://<REMOTE_HOST>`), CSP headers (`script-src 'self'`, `style-src 'self'`), and verifier `PAIR_SHA256` gating before proxying `/ws` or `/api/*`.
   - Returns clean HTTP `503` offline page when the laptop connector is offline.
   - Keeps `preview_urls: false` and `observability.enabled: false` in `remote/jasmine-remote/wrangler.jsonc`.

3. **Phone Browser PWA (`source/electron/pwa/`)**
   - `index.html`, `styles.css`, `app.js`, `manifest.webmanifest`, `icon.svg`, `sw.js`.
   - **Important CSP Rule:** Zero inline `<script>`, zero inline `<style>`, zero `onclick=`/`onload=` handlers anywhere in `index.html` or `app.js` (Worker enforces strict `'self'` CSP).
   - **Cache Busting Rule:** Whenever any file inside `source/electron/pwa/` changes, increment `CACHE_NAME` in `source/electron/pwa/sw.js` (currently `'jasmine-remote-shell-v9'`).

---

## 2. Authentication & Security Boundaries

- **48-char Pairing Token + 6-Digit 1-Time Laptop Approval (`source/electron/services/phone-approval.js`):**
  - First connection from an unrecognized browser generates a 6-digit code (`pairingCode`) and waits for explicit click approval on the laptop Desktop dialog.
  - Fails closed when Face Lock is active, Desktop isn't signed in, bridge is disabled, or owner account mismatches.
  - Once approved, laptop issues a persistent `deviceSession` stored per browser in `localStorage` (`jasmine_remote_cfg_v1`), allowing silent reconnects and device-specific revocation (`revokeDevice(deviceId)`).
- **File Deletion Scope (`_deleteSharedFile`):**
  - Strictly validates paths with `_isAllowedShareFile(resolved)` and `isSensitiveOrSystemPath(...)`.
  - Unlinking from disk is allowed **only** inside `this.downloadsSharedDir` (`<Downloads>\Jasmine Mobile`) and `this.sharedDir`. Explicitly pushed external files can only be removed from `_explicitSharedFiles` (never deleted from Desktop/Documents).

---

## 3. Desktop Voice Profile Sync & Synthesis

- `VoiceBetaManager.getActiveCharacter()` captures the active Desktop character (`id`, `name`, `gender`, `prompt`) when Desktop voice starts, alongside `getConfig().voice` (`'live' | 'tts'`) and `characterId`.
- `MobileBridge._resolveDesktopVoiceProfile({ voiceChoice, voiceEngine })` maps active Desktop characters:
  - Female presets (`female_soulmate`, `female_girlfriend`, `female_partner`, `female_bestie`, `female_listener`, `female_assistant`) -> `Aoede`
  - Male presets (`male_jarvis`, `male_bro`, `male_boyfriend`, `male_mentor`) -> `Charon`
- `_synthesizeSpeech(ai, text, voiceProfile)`:
  - Uses `gemini-4-live` via `ai.live.connect()` when `engine === 'live'` (Desktop default), falling back cleanly to `gemini-3.8-flash-tts`.
  - Speaks clean text directly without injecting artificial English wrapper phrases (`"Say naturally and clearly: ..."`).

---

## 4. Network Interfaces

### HTTP Routes (`MobileBridge`)
- Public PWA Shell (`GET`/`HEAD`): `/`, `/remote`, `/remote/index.html`, `/remote/app.js`, `/remote/styles.css`, `/remote/manifest.webmanifest`, `/remote/icon.svg`, `/sw.js`
- Authenticated Endpoints (`X-Jasmine-Token`, `X-Jasmine-Device`, `X-Jasmine-Session`):
  - `GET /api/info`, `/api/screenshot`, `/api/chats`, `/api/notes-tasks`, `/api/reminders`, `/api/clipboard`, `/api/files`, `/api/files/download`
  - `POST /api/chat`, `/api/files/upload`, `/api/pc-action`

### WebSocket Message Types (`MobileBridge` `/ws`)
- Client -> Server:
  - `auth`, `ping`, `phone_telemetry`, `get_history`, `get_activity`, `clear_history`
  - `chat` (supports `text`, `imageBase64`, and `documentBase64` / `documentName` / `documentMimeType` for PDF `inlineData` or UTF-8 text QA)
  - `voice_audio` (`audioBase64`, `audioMimeType`, `model`, `wantAudio`, `voiceChoice`, `voiceEngine`)
  - `screen_stream_start`, `screen_stream_config`, `screen_stream_stop`
  - `pc_action`
- Supported `pc_action` names:
  - Screen/Input: `screenshot`, `screen_click`, `screen_right_click`, `screen_double_click`, `screen_move`, `screen_rel_move`, `screen_mouse_down`, `screen_mouse_up`, `screen_scroll`, `screen_hscroll`, `screen_type`, `screen_key`
  - Voice Sync: `get_voice_profile`, `set_voice_pref`
  - Desktop Chats & Projects Workspace (`sw.js` `v9`): `list_workspace`, `switch_chat`, `new_chat` (checks projectId and confirms the saved link before success)
  - Organizer & Clipboard: `get_notes_tasks`, `add_note`, `delete_note`, `add_task`, `toggle_task`, `delete_task`, `get_reminders`, `add_reminder`, `cancel_reminder`, `clipboard_get`, `clipboard_set`
  - Files: `list_files`, `push_file`, `upload_file` (`silent` supported), `delete_file`
  - System/Media/Power: `get_status`, `list_windows`, `focus_window`, `minimize_window`, `maximize_window`, `restore_window`, `close_window`, `snap_left`, `snap_right`, `list_processes`, `kill_process`, `lock_screen`, `sleep_pc`, `shutdown_pc`, `shutdown_abort`, `volume_up`, `volume_down`, `volume_mute`, `media_play_pause`, `media_next`, `media_prev`, `open_url`, `open_app`, `run_command`

---

## 5. Testing, Build & Deployment Commands

For current audit results see [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md). Verify chat selection, stale saves, project context, voice cancellation and reminder delivery with synthetic data before relying on the workspace switcher. Both project prompts share up to 12,000 instruction characters, 4,000 characters per available UTF-8 text excerpt and 12,000 excerpt characters total. Project PDFs and binary references provide names. Send PDFs directly for content analysis. Direct text attachments over 24,000 characters or invalid UTF-8 are rejected.

- `chat_history` carries the selected thread, workspace and revision. Chat and audio requests include chatId, revision and organizationRevision. Replies include the originating ID and a messageId for audio association. A second chat cannot receive an old reply. Refresh after a stale selection.
- `pc_action_result.id` is the request ID. `itemId` identifies an affected item. Task changes support an explicit completed flag. Transport errors settle pending requests.
- End, mute, lost connection and session replacement invalidate pending call audio. The live voice path correlates a turnId through the server. Longer text and project-specific requests use the regular model path. A reminder event deduplicates item IDs in the active browser session. The v9 shell renders each due reminder in a dismissible workspace list above the four panels. Form errors stay next to their Control inputs. A pending save blocks duplicate submission and a successful retry preserves any newer edit.
- **Deep Audit Pass 2 & Chat Session Persistence Hardening (`198084e3`):** `_runGeminiChat` tries backup Gemini key before falling back; `_synthesizeLiveSpeech` handles early `setupComplete` before `connect()` resolves; `_sendScreenInput` accepts trackpad tap-to-click with omitted `xNorm`/`yNorm`; `win_d` uses native `keybd_event`; non-text clipboards are preserved on `screen_type`; PWA uses Blob URL audio unlock (no `data:` media URI), hidden-tab `setInterval` VAD fallback for Pocket Mode, zero inline `style=` attributes, `token_revoked`/`server_shutdown` handling, `sw.js` 5xx cache fallback, and `"orientation": "any"`; `worker.mjs` preserves safe `4xxx` close codes locally (deploy with `--keep-vars` when owner requests). Chat Persistence Phases 0–6 add `chat-merge.js` stale-autosave & dedup protection, `chat-selection.json` durable desktop selection (`bootstrapBridgeSelection()` restores >12h-old confirmed Desktop chats for next-morning phone routing), `onChatsSaved` first-save promotion, and archived-chat protection in `_resolveSyncTargetIndex`.

```powershell
# 1. Syntax check changed JS files
node --check source/electron/services/mobile-bridge.js
node --check source/electron/services/voice-beta-manager.js
node --check source/electron/pwa/app.js
node --check source/electron/pwa/sw.js

# 2. Run all mobile & worker tests (or full suite)
node --test tests/mobile-pwa-e2e.test.cjs tests/mobile-tunnel-qr.test.cjs tests/mobile-chat-history.test.cjs remote/phone-approval.test.cjs remote/jasmine-remote/worker.test.mjs

# 3. Rebuild Project Test copy (leaves Desktop install intact)
.\Rebuild-Project-Test-App.bat --quiet

# 4. Only after Project Test acceptance and explicit owner approval, publish local patch (preserving 3.2.0 baseline) & apply to installed Desktop app
node installer/publish-update.mjs --no-bump --skip-asar --skip-apk --notes "Mobile Remote update"
node installer/apply-local-patch.mjs

# 5. Only when remote/jasmine-remote/worker.mjs changes:
npx wrangler deploy -c remote/jasmine-remote/wrangler.jsonc --keep-vars
```
