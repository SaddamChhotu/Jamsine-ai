# READ FIRST — Jasmine AI v3.20.0 (Skydive 2.0) Complete Source Audit Pack

> **Privacy & Security Guarantee:** This archive was scrubbed and verified with zero API keys, zero OAuth secrets, zero .env files, zero personal profiles/chats, and zero heavy vendor/minified bundles (
ode_modules, Python env, mermaid.min.js, mediapipe, dist/assets excluded).

## 1. Quick Orientation for Reviewing AI
Start by reading these 4 docs in order:
1. PROJECT_HANDOVER.md — Live build status (3.20.0 · Stage 1 3e86b2f3), exact verified test counts (455/455 Node, 199/199 Python), and active roadmap.
2. AI_HANDOVER/SKYDIVE_COMPANION.md — Full documentation of **Skydive 2.0** (AI Multi-Step Cross-App Drive, Floating Ctrl+Shift+Space Spotlight Pill, Fast-Path, Dry-Run, Side-by-Side Privacy Blackout, OCR Cache, Voice Bridge, and Per-Panel IPC Guard).
3. AI_HANDOVER/FULL_ARCHITECTURE_AND_FUNCTIONS.md & AI_HANDOVER/CODE_MAP.md — Complete map of Electron backend, Python Voice Engine, Python Computer/Skydive Engine, Mobile Bridge/PWA, and Installer.
4. AGENTS.md & AI_INSTRUCTIONS.md — Owner rules, 2-Stage update workflow, and protected invariants.

## 2. Core Modules Included (All Clean, Readable Source Code)
- **Skydive 2.0 AI Drive & Overlay (Python):** 
esources/jasmine-computer/{skydive_drive.py, screen_redactor.py, desktop_guide.py, overlay_hud.py, esc_guard.py, target_guard.py, runner.py, jasmine_overlay.py}
- **Skydive 2.0 Control & Spotlight UI (Electron):** source/electron/services/skydive/{drive-manager.js, skydive-controller.js, fast-path.js, floating-bar-manager.js, floating-bar-preload.js, floating-bar.html, floating-bar.css, floating-bar-ui.js, panel-manager.js, panel-preload.js, panel.html, panel.css, panel.js}
- **Electron Core & Security:** source/electron/main.js, source/electron/preload.js, source/electron/services/ipc-panel-guard.js, source/electron/services/{computer-manager.js, computer-overlay.js, voice-beta-manager.js, facelock-manager.js, mobile-bridge.js, gemini-models.js, ...}
- **Live Voice Engine (Python):** 
esources/jasmine-voice/jasmine_voice/{agent.py, agent_service.py, bridge.py, config.py, work.py, hands.py, pipeline.py, safety.py, ...}
- **Mobile Remote & Cloudflare Worker:** 
emote/jasmine-remote/worker.mjs, source/electron/pwa/*, mobile/*.md
- **Automated Test Suite:** 	ests/*.cjs, 	ests/*.py, 	ests/*.mjs (455 Node + 199 Python tests)
- **Installer & Updater:** installer/*.cjs, installer/*.mjs, installer/*.iss, installer/*.isi

## 3. Suggested Bug-Audit Focus Areas
1. **Skydive 2.0 Real-Time Drive (skydive_drive.py + drive-manager.js):** Vision+UIA accuracy, cross-app focus handling, JSON parsing/retry, Gemini 
easoning_effort/Local Ollama compatibility, Smart Gate edge cases, Esc/Mouse 50ms takeover, and memory/process cleanup.
2. **Floating Spotlight Pill (loating-bar-*) & overlay_hud.py:** Unified handoff, DPI/multi-monitor positioning, IPC origin security (ipc-panel-guard.js), and FaceLock/lock-screen hiding.
3. **Live Voice <-> Skydive Bridge (oice-beta-manager.js, main.js, jasmine_voice/config.py):** Tool registration (jplugin_skydive_*), Classic workTask Fast-Path shortcut, and voice mid-task steering.
4. **Overall Security, Race Conditions & Stability:** IPC origin checks, FaceLock fail-closed guards, chat persistence, side-by-side sensitive window redaction (screen_redactor.py), and Windows process lifecycle.
