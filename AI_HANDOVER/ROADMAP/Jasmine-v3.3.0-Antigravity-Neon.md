# Jasmine v3.3.0 • Gemini 4 Neon in Antigravity

## मालिक का निर्देश

मेरे खुले हुए Jasmine Windows डेवलपमेंट प्रोजेक्ट में केवल **#53 Live Capability Registry** और **#13 Feature Manager** बनाइए। नीचे दिए निर्देशों का पालन करके कोड लिखिए, टेस्ट चलाइए और अलग Project Test कॉपी तैयार कीजिए। पहले संक्षेप में बताइए कि किन फाइलों को बदलेंगे और फिर काम जारी रखिए। रिपोर्ट सरल हिंदी में दें। पुराने फीचर्स और मेरा निजी डेटा सुरक्षित रखें। इंस्टॉल्ड Desktop ऐप अपडेट करने की अनुमति इस काम में शामिल नहीं है।

## 1. Scope and authority

Act as the engineer implementing the two features in the current checkout. Read this entire brief first. Use English identifiers and the project's existing coding conventions. Work through implementation, focused tests, regression checks, documentation, and a reversible **Stage 1 Project Test** handoff. Do not stop at a plan. Do not claim success without evidence.

- The owner wants to ask “Jasmine, तुम अभी क्या कर सकती हो?” and get a truthful, device-specific answer. The owner also wants one trusted desktop place to inspect capabilities and switch supported custom skills on or off.
- Keep the app's current Gemini connection, model selection, voice, personality, shortcuts and work flows. Neon is the development assistant. Do not change Jasmine's runtime model, API provider, credentials or billing settings.
- No plugin generator, new AI provider, background watcher service, dependency upgrade, global UI redesign, new mobile controls or automatic app update. Features planned for later releases are out of scope.
- Do not publish, install, run a live updater, apply a desktop patch, trigger an external deployment, change production feeds or sign a package. No pushes, force resets, destructive cleanup or overwriting uncommitted work. Never edit an ASAR by hand.
- Do not upload the project, raw logs, a private profile or a review archive to another service. No real accounts, API keys, payments, recordings, user chats or live phone pairing for automated tests. Mock integrations in tests only. Never ship a bypass for login, FaceLock, device authorization or consent.

## 2. First protect the current working version

1. From the project root, read the current AGENTS.md, AI_INSTRUCTIONS.md, PROJECT_HANDOVER.md, AI_HANDOVER/START_HERE.md, FULL_ARCHITECTURE_AND_FUNCTIONS.md, CODE_MAP.md and VERIFY.md. Check any directory-specific instructions. Inspect the current code even if documents claim a feature is complete.
2. Identify the live development root containing source/package.json, source/electron/main.js, resources, tests and project build scripts. The planning snapshot was 3.2.0. Never overlay an embedded review ZIP onto a newer tree. Treat the current matching voice source as authoritative. If a newer release exists, do not downgrade or overwrite it. Assess the actual version conflict and finish unaffected work separately.
3. Record the pre-change working tree, relevant file hashes, project package version and read-only project/installed ASAR hashes when accessible. Mark inaccessible items unverified. Preserve all pre-existing edits. Use an isolated development copy or a reversible clean patch plus private snapshots of only the source files you must change. Keep snapshots outside the packaged tree. Do not commit secrets or generated artifacts.
4. **Important profile isolation.** In the reviewed source, main.js pins userData to appData/jasmine_ai and the custom skills root uses Documents/Jasmine Data/skills/custom. The Project Test shortcut and installed app can share data. A different executable or a user-data-dir flag alone does not prove isolation. Use a disposable Windows user or VM, or a verified existing test harness with synthetic appData, Documents, memory, bootstrap, plugin, updater and backup roots. Confirm the resolved roots before launching the UI or changing a skill. Keep production updaters, live providers and startup integrations inactive in the test environment. Do not quit the owner's running app. If isolation is unavailable, continue with source work, mocks and safe checks and mark the live UI test blocked.
5. Run a baseline of the relevant existing tests before editing. Record commands, environment, actual pass/fail/skip counts and failures. Run the same checks afterward under the same conditions. Prior results from other machines do not count as this run.
6. **Version compatibility.** Check source/package.json, lockfile root, project launcher, rebuild script, review exporter, installer pins and verification scripts for version and hash assumptions. The supplied AI_HANDOVER/export_review.py explicitly checks 3.2.0. A review copy of installer/rebuild-shortcut.cjs also pins that version. Verify the actual checkout. Do not blindly replace version strings, delete integrity checks, regenerate trust pins from unverified inputs or overwrite a working 3.2.0 build. Use the supported project-only version path for 3.3.0 where available. If packaging is pinned, keep a clearly labeled 3.3.0 candidate patch, report the actual package version and exact packaging blocker. Never label a 3.2.0 binary as a verified 3.3.0 release.

## 3. Code map and non-regression constraints

Inspect these paths first. Change only what is necessary. The paths are starting points, not a requirement to edit every file.

| Current location | Existing behavior to preserve |
| --- | --- |
| source/electron/main.js | Tray entry Jasmine Features & Status, dashboard permission checks, app lifecycle, window lock handling, single instance and shutdown |
| source/electron/services/feature-inventory.js and resources/public/jasmine-features.txt | Existing callable CommonJS string export and offline help text, including the terms tested by continuity.test.cjs |
| source/electron/services/skills/library.js | Existing identity, slug rules, enabled vs usable, skill persistence, usable-only engine export, atomic operations and legacy compatibility |
| source/electron/main/ipc/skills-handlers.js | Existing skills editor, load, save, delete, toggle and alias behavior. Disabled skills remain editable but unavailable to the assistant |
| source/electron/services/voice-beta-manager.js | Existing session configuration, skills payload, timing and task handling |
| resources/jasmine-voice/jasmine_voice/config.py | capability_context, agent_tools, worker mode and existing screen-specific filtering |
| resources/jasmine-voice/jasmine_voice/agent.py, pipeline.py and work.py | Current tool authorization, active sessions, queued work, skill versions and cancellation |
| source/electron/services/mobile-bridge.js | Actual mobile tools, connection lifecycle, device permissions, conversation and project isolation |
| source/electron/services/health/system.js and studio/controller.js | Examples of isolated secondary windows, trusted senders, authorization, busy guards and lifecycle cancellation |
| source/electron/preload.js and main/ipc/ | Existing allowlists and narrow APIs. Preserve current IPC names and response shapes for old clients |

Keep Chats, Projects, World, sidebar hook positions 0 through 11, organization schemaVersion 1, drafts, attachments, account separation, memory pause/forget, FaceLock, Owner Voice, microphone consent, Gemini fallback, local replies, screen stop, Studio approval/undo, Document Tools, reminders, mobile mute and backup/recovery behavior intact. Avoid editing minified renderer bundles. Do not change database schema or migrate personal files for this release.

## 4. Feature 53 • Live Capability Registry

### Use one source of live evidence

Build a small, testable host-owned service, for example source/electron/services/capabilities/registry.js. Inject providers and a clock so tests can run without Electron devices. Keep the legacy text inventory export callable. Use the existing text file as fallback help, never as proof that something is installed, connected or permitted. Do not load a roadmap JSON into the runtime list.

Cover three sources in the first release.

- Built-in capability groups already present in the app, including voice, memory, mobile connection, documents, Studio and system health. Distinguish the availability of a UI panel from permission to perform its actions.
- Tools actually registered in the current caller's session. Preserve existing device, screen and agent filters. A capability present on the desktop may be unavailable on a phone.
- Installed custom skills with their existing enabled and usable states. Exclude deleted skills and resolve legacy names through the same trusted canonicalization as the editor.

Separate declarative descriptions, observed runtime state and per-action authorization. A record may expose the following safe data to the authorized local view. Use project-equivalent names if necessary.

| Field | Contract |
| --- | --- |
| id, kind | Stable namespaced identity based on a trusted registration. A display label cannot authorize an action. |
| label, aliases, description, example | Short safe Hindi/Hinglish-friendly text. Treat third-party and user-authored descriptions as inert data. |
| installed, enabled, usable, registered | Represent unknown independently of false. Never infer readiness from a missing check. |
| version, device, source | Show only known build or skill versions and a coarse source type. No absolute paths or account identifiers. |
| status, reasonCode, nextStep | Ready, off, unavailable, needs setup, needs permission, busy or unknown, with one meaningful next step. |
| canToggle, toggleReason | Derived by the current trusted host and owner policy. Recompute on every change request. |
| checkedAt, generation | Timestamp and revision to reject stale responses and stale actions. Keep private session keys internal. |

### Read-only really means read-only

The reviewed SkillsLibrary.list() invokes migration, skillsDir() creates folders, and forEngine() can materialize plugin files. Do not call these as a polling or status-read path. Inspect the existing code and reuse pure validators or a side-effect-free snapshot. If needed, add a small no-write enumeration method. Status must not repair metadata, create folders, rewrite state, enumerate private file contents, or run a skill. Do not expose SKILL.md bodies, prompts, raw exceptions, file paths, keys, private names, chat text, audio or screen captures in the shared projection. If a safe read is impossible, return a reason and unknown state. Preserve existing migration behavior where legitimately invoked.

No new cloud request, microphone capture, screen probe, phone connection, service start, automatic repair or network check just to show status. Reuse existing safe status objects. A running engine is not evidence of a connected voice call. A configured key is not evidence of a successful API call. A paired phone is not evidence of a live connection. Never claim all permissions are granted because a service is ready.

Use event-driven invalidation for save, rename, delete, toggle, registration changes, lifecycle, active project or profile changes, voice reconnect, phone disconnect, suspend, lock, sign-out and shutdown. Refresh on opening the panel and on explicit request. Bound any asynchronous work, deduplicate overlapping reads, dispose listeners and reject late generations. Avoid synchronous full scans on the Electron main thread or in the voice turn path. Do not retain private snapshots across accounts. A failed provider should degrade its own row and preserve other known states.

### Give consistent answers in desktop, voice and mobile

Use one filtered projection and a small deterministic local formatter. Support clear capability questions in Hindi, Hinglish and English through existing safe routes. Prefer an explicit read-only status action or local intent handling. Do not inject large full catalogs into every model prompt. Preserve the existing static fallback for older components. Update the actual voice answer path, not only prompt wording. Never start a paid request solely to retrieve status. Existing live voice transport may still have its normal cost.

Use these examples only with matching evidence.

- “Jasmine, tum abhi kya kar sakti ho?” — Give a short list of available features and offer the complete local panel.
- “Kaun kaun si skills band hain?” — List only visible disabled skills. Distinguish invalid or missing entries.
- “Mobile Bridge चालू है?” — Explain the difference between enabled and connected. If evidence is unavailable, say “अभी कनेक्शन की पुष्टि नहीं हो पाई।”
- “क्या तुम स्क्रीन देख सकती हो?” — Report this session's permission without taking a screenshot.
- “Jasmine ka version kya hai?” — Read the actual application version, never the roadmap target.

Scope intent matching carefully. “Memory ka status batao” is a read, while “मेरी बात याद रखो”, “बंद मत करो”, ordinary chat and pre-existing stop commands must keep their original meanings. Do not expose a new mobile or voice mutation endpoint in 3.3.0. Incoming text, model output, a skill description or a page can never grant permission.

## 5. Feature 13 • Feature Manager

Extend the existing **Jasmine Features & Status** tray entry. Prefer a dedicated, lightweight local window if the existing message box cannot provide the controls. Preserve its location, the old text fallback, existing tray entries and the main chat layout. Match the current desktop theme, Hindi font rendering, keyboard navigation and small-window usability.

Required behavior

- Show the actual app version, current device, last refresh and a clearly labeled refresh button. Group built-ins, active tools and custom skills. Provide search and filters for ready, off, needs attention and unknown. Avoid misleading totals or double-counting aliases.
- Each row shows name, state, concise explanation, supported device and next step. Protect the panel using existing signed-in, unlocked, front-window and trusted sender checks. Close and clear it on lock, sign-out and teardown.
- Start with **desktop-only switches for eligible existing custom skills**. Built-in services, security controls, memory privacy, microphone permissions, Owner Voice, FaceLock, updater, backup, credentials and mobile pairing are read-only in this new panel. Keep their existing dedicated settings intact. No “enable everything” action.
- Reuse the existing SkillsLibrary state and setter. Do not create a second conflicting settings store. Use a narrow host action and a strict boolean. Resolve an exact known skill ID, verify its current generation, check the requested transition and recheck authorization immediately before committing. Deny arbitrary paths, unrecognized IDs, ambiguous aliases and invalid inputs. Enabling a broken skill should offer its existing repair/editor route.
- In the reviewed source, the legacy mutation logic treats values other than false as enabled. Make the new path strict while preserving compatibility for valid existing callers. Both the original Skills UI and this manager must invalidate the same state. Avoid duplicate handlers or double writes.
- Disable the row while saving. Acknowledge success only after reading back the effective state. On write failure show a safe error, preserve the last confirmed setting and refresh. A stale response must not undo a newer choice. Two quick clicks or two open windows must not silently overwrite a later decision.
- A disabled skill stays inspectable and editable in the existing editor. Reject assistant use through direct names, aliases, delayed requests, cached workers and already-open voice sessions. Recheck current eligibility at the trusted dispatch boundary. Keep ordinary actions unrelated to that skill working. Do not rely on model instructions alone.
- If an active runtime cannot refresh tool declarations, prevent new calls using stale state and clearly show when a reconnect is needed for newly enabled skills. Do not hang up, restart the whole app or silently disrupt the current call. Do not claim an already completed action was reversed. If a route cannot enforce revocation, leave that switch read-only and report the unsatisfied release requirement.
- Use existing Electron protections including context isolation, sandboxing, disabled Node integration in the panel, narrowly typed preload methods and sender/main-frame validation. No broad shell, file, eval, URL, arbitrary IPC or generic tool-run access. Prefer local assets and safe text rendering. No new telemetry.

Introduce a reversible, local feature flag for the two new UI paths. Demonstrate both states in the Project Test environment. With the flag off or a registry initialization failure, preserve the legacy Features & Status path. Never revert an owner's explicit skill switch by merely hiding the panel. Preserve the existing skill store, core permission checks and all unrelated preferences.

## 6. Test matrix and regression gate

Use synthetic fixtures. Add focused tests in the existing conventions, for example tests/capability-registry.test.cjs, tests/feature-manager.test.cjs and tests/capability_voice_test.py. Add a focused UI test if the project's harness permits it. A screenshot alone is not proof of behavior.

| Case | Evidence required |
| --- | --- |
| T01 Legacy compatibility | Existing inventory function still returns its old string contract. Required continuity terms, worker behavior and screen filtering still pass. |
| T02 No side effects | Compare the entire synthetic profile and skill tree before and after open, repeated refresh and close. No migrations, file creation, writes, skill execution or unexpected service starts. Assert zero new outbound requests from the new status path. |
| T03 Evidence accuracy | Enabled but disconnected phone, idle voice, paused memory, missing dependency, disabled skill, invalid skill, missing help, no active tools and a timed-out provider all give correct distinct answers. |
| T04 Consistent changes | Toggle a synthetic skill off in the manager, inspect it in the original editor, then reverse direction. Verify persisted state after restart, help text, voice, desktop and authorized mobile status. Rename and remove it without ghost entries. |
| T05 Execution gate | Disable during a queued call. Attempt a fresh request by canonical name, old name, alias and prior session. Zero disabled-skill executions. An unrelated eligible skill still works. |
| T06 Permission boundaries | Locked, signed-out, untrusted-window, subframe, stale-project and mobile mutation attempts are denied. Late replies never appear in the next account. No settings changed. |
| T07 Failure paths | Simulate read-only storage, stale revision, double click, conflicting windows, malformed state and invalid input. No false success, silent re-enable or lost later edit. |
| T08 Privacy | Add synthetic private markers to descriptions, bodies, errors, paths and internal metadata. They never appear in shared views, logging, new persistent memory or outgoing payloads. No real identity or credential is used. |
| T09 Normal use | Check Hindi, Hinglish, English and negations. Verify chat save/reload, project switching, sidebar search and archive, memory pause, offline replies, reminders, Document Tools, Studio and mobile conversations still follow existing paths. |
| T10 Voice and lock | Confirm mute, interrupt, hangup, screen stop, owner checks, mobile silence and reconnect remain intact. No surprise microphone access, stale capture, replay, duplicate callback or forced disconnect. |
| T11 Performance | Reopen and close the panel repeatedly. Verify handler, timer and listener counts return to baseline. Measure comparable before/after startup and status latency. Compare 30 matched voice interactions if a controlled Windows audio fixture exists. Report unavailable measurements honestly. |
| T12 Rollback | Test flag off, service initialization failure, return to old help, then enable again. Preserve chat, project, memory, skill state and unrelated settings. Demonstrate reverting only this patch on a disposable copy. |

### Project-specific verification

Read the actual scripts before running them. Use the matching project runtime and tests. The following examples are based on the supplied Windows checkout. Adapt paths if the current project has moved. Run at the project root. No package upgrades, real keys or network calls are needed for the unit-test fixtures.

```powershell
node --version
node --test tests/continuity.test.cjs tests/phase4-existing.test.cjs tests/protection-health.test.cjs tests/studio.test.cjs tests/selective-recovery.test.cjs tests/quality-memory.test.cjs tests/quality-storage.test.cjs tests/quality-files.test.cjs tests/sidebar-projects.test.cjs tests/mobile-chat-history.test.cjs tests/owner-voice.test.cjs tests/audit-regression.test.cjs
.\resources\voice-runtime\venv\Scripts\python.exe -B -m unittest discover -s tests -p "*_test.py"
```

After implementing, run every added suite and the matching project's full documented gates. The prior Windows verification wrapper was `Verify-All-Tests.cmd --quiet`. It can stop after the first failure. If one step is blocked, run unaffected suites independently and report the missing step. Check the document UI, review-export dry run with no archive write, launcher, mobile, installer preflight, regression and rollback checks. Preserve J13/J14/J15 voice relay coverage. Never weaken assertions, hide exceptions, mark a failed suite skipped, or use real user data to get a pass.

For project packaging, verify the approved build tools and paths, preserve the prior project test artifacts, then use the existing project-only rebuild procedure, normally `.\Rebuild-Project-Test-App.bat --quiet`. Verify the new files and version are actually present in the rebuilt package. Re-run package-dependent checks afterward. Record project and installed SHA-256 separately, when available. The installed hash should remain unchanged. Do not force the two hashes to match at Stage 1. Do not launch if the test environment can touch the owner's real profile.

### Decision rules

- An introduced regression, permissions failure, unexpected profile write, inconsistent disabled state or missing required proof blocks a release-ready claim. Reproduce it, fix the smallest responsible change and rerun the affected and broader tests. If unresolved, disable or revert only the affected new changes and preserve evidence and unrelated edits.
- Keep pre-existing failures separate and show the before/after comparison. A blocked package build is not a passed rollout. Distinguish source complete, automated checks complete, project package built and owner acceptance pending.
- Do not assert “100% safe” or “all old features work” unless you supply bounded evidence for the exact tests that ran. Mark hardware, account, live-call, installer and long-run checks as pending if not performed.
- Follow the project's staging and documentation rules. Add a short v3.3.0 feature guide, link it in README and the review-export allowlist if supported, and update PROJECT_HANDOVER.md, the code map and verification guide where appropriate. Record no secrets, personal paths or private identifiers. Do not overwrite old review ZIPs or create a new public release.

## 7. Final report to the owner in Hindi

Finish the authorized project-test work. Give a concise Hindi handoff with these sections.

1. **क्या बनाया** — Separate Live Capability Registry and Feature Manager. State actual version, exact user-facing location and supported toggles.
2. **क्या बदला** — List files, purpose, compatibility decisions, scope of persistence, and what stayed untouched.
3. **टेस्ट के नतीजे** — Provide baseline and after counts by suite for passed, failed, skipped and blocked. Include actual commands, new test cases, known limits and any unverified target.
4. **पुरानी सुविधाएँ** — Give a compact table covering voice, owner verification, FaceLock, chat, memory, projects, mobile, skills, documents, Studio, offline behavior and backup. For each say tested, unchanged but untested, failed or blocked.
5. **कॉपी की पुष्टि** — Identify the exact project-test artifact and the installed copy's unchanged status or lack of verification. Never describe a source patch as an installed update.
6. **मैं खुद कैसे जाँचूँ** — Supply five short steps for the isolated test profile and one example each in Hindi and Hinglish.
7. **वापस कैसे जाएँ** — Explain the local fallback, how to restore a changed skill preference and how to undo only this candidate without restoring or overwriting personal data.

Stop after the Stage 1 report. Do not publish, install, advance to v3.4.0 or assume owner acceptance.

---

## मालिक की पाँच मिनट की जाँच

यह सूची अलग टेस्ट प्रोफ़ाइल के लिए है। अपनी असली स्किल या निजी डेटा बदलकर परीक्षण न करें।

1. टेस्ट कॉपी के ट्रे मेन्यू में **Jasmine Features & Status** खोलें। वास्तविक वर्ज़न और चालू सुविधाएँ देखें।
2. पूछें, “Jasmine, tum abhi kya kar sakti ho?” जवाब में अभी उपलब्ध काम और उनकी सही स्थिति मिलनी चाहिए।
3. एक नकली टेस्ट स्किल बंद करें। पूछें, “यह स्किल अभी चालू है?” उसे चलाने को कहें। वह बंद रहे, लेकिन पुराने Skills पेज पर खुल सके।
4. उसी स्किल को पुराने Skills पेज से चालू करें। नई सूची में बदली स्थिति देखें। जाँचें कि सामान्य चैट, वॉइस, प्रोजेक्ट और म्यूट पहले की तरह काम करते हैं।
5. नई स्क्रीन का विकल्प बंद करके पुरानी सूची देखें। ऐप दोबारा खोलने पर आपकी चुनी स्किल स्थिति बनी रहनी चाहिए। कोई दिक्कत हो तो इंस्टॉल्ड अपडेट रोककर टेस्ट रिपोर्ट सुरक्षित रखें।
