# Code Map (Quick Reference)

**25 दिसंबर · Work25 · सत्यापित शॉर्टकट** · Project Test v3.20.0 `7063ef06`। [मुख्य शॉर्टकट](../Open%20Jasmine%20AI%20-%20Project%20Test.lnk) → output/Work25। Installed v3.20.0 `05ba060a` अलग है। [लाइव स्थिति](../PROJECT_HANDOVER.md)।

Text और Voice → source/electron/services/computer-overlay.js (parseGuide, DesktopGuide.display) → resources/jasmine-computer/desktop_guide.py (guide_art) → overlay_hud.Comet._pointer और LayeredWindow। Tests में desktop-guide.test.cjs, desktop_guide_test.py और desktop_guide_windows.py देखें।

पहले की रिपोर्टें और संबंधित विवरण नीचे हैं।

**22 दिसंबर · [Stop22 सुरक्षा जाँच](S3_DESKTOP_POINTER.md#stop22-safety)** · Verify 6/6 exit 0, Node 431/431, Python 173/173, privacy 420, packed UI 6,000 और Setup 4,648/24 पास। हार्डवेयर की पुष्टि तक बाहरी क्लिक का विस्तार रोकें। EscGuard → task stop, hands._release और runner._release_button की सीमाएँ रिपोर्ट में हैं।

पहले के चरण नीचे हैं।

**22 दिसंबर · [Action22 · S3 और पुष्टि](PROJECT_HANDOVER.md) · 6/6 पास** · [नया Project Test](../output/Action22/Open%20Jasmine%20AI%20-%20Project%20Test.lnk) · v3.20.0। बाहरी Python बदली है। केवल ASAR hash देखकर Guide22 और Action22 को एक न मानें। सामान्य S3 का _loop अलग है। ButtonProof और _confirmed_button_step केवल अनुमोदित एक-बटन fixture में जुड़ते हैं।

पहले के चरणों का रिकॉर्ड नीचे है।

**22 दिसंबर · [Guide22 · नया Stage 1](PROJECT_HANDOVER.md)** · `output/Guide22` में v3.20.0 `339cbc6c` की स्वचालित जाँच 6/6 पास। वास्तविक Voice और Windows ऐप की जाँच बाकी है। पुराने Project Test और Installed Desktop में बदलाव नहीं हुआ। नीचे पहले की जाँचों का रिकॉर्ड है।

**21 दिसंबर · [नया source और सत्यापन](PROJECT_HANDOVER.md)** · Classic transport के लिए index-DvzbtQSu.js:1310, main.js:2717 और voice-beta-manager.js:1327 देखें। स्थानीय प्रश्नों के लिए computer-overlay.js:330 और desktop_guide.py:75 देखें।

**21 दिसंबर · [P0 source और mock जाँच](S3_GUIDE_MODE.md)** · Classic में index-DvzbtQSu.js के __classicAdapter से main.js, voice-beta-manager.js और work.py तक turn ID जाता है। साझा भाषा उदाहरण tests/guide-intent.json में हैं।

[Windows Guide · Text और Live/Voice](S3_GUIDE_MODE.md) · अलग Project Test `cbe81be8`। उस चरण का मुख्य शॉर्टकट `72bb677e` और Installed Desktop `963680b0` था। बोलें “सिर्फ देखो Calculator में Eight”। नई कॉपी का रास्ता `output/LiveGuide-Project-Test` है। कोई voice-direct click नहीं। असली माइक और Calculator पर दोबारा जाँच बाकी है।

`resources/jasmine-voice/jasmine_voice/bridge.py`, `agent_service.py` और `pipeline.py` में Voice टर्न। `source/dist/assets/index-DvzbtQSu.js` में Classic और Live से `voice-beta:guide`। `source/electron/services/computer-overlay.js` और `resources/jasmine-computer/desktop_guide.py` दोनों इनपुट के लिए साझा हैं।

`chat-workspace.js` → `main.js` → `computer-overlay.js` की `DesktopGuide` → `resources/jasmine-computer/desktop_guide.py`। Stop के लिए `computer-manager.js`। UIA और Windows परीक्षणों की सूची Guide में है।

**21 दिसंबर 2026 · Phase 3 · रिलीज़ 18** — Project Test v3.20.0 `72bb677e`। Installed Desktop v3.15.0 `963680b0`। MATCH=False अपेक्षित। संयुक्त Desktop अपडेट बाद में अलग अनुमति पर।

[S3 कर्सर और Guide Mode](S3_GUIDE_MODE.md) · `source/dist/chat-workspace.js` में `showJasmineGuide` और `chat-workspace.css` में `.j-guide-marker`। `runner.py` → `computer-manager.js` → `computer-overlay.js` → `overlay_hud.py` में `cursor_move` और `cursor_click`। `main.js` में `manualPointer` और `runner.py` में `_pointer_move`। वॉइस की दिशा `voice-beta-manager.js`, `agent.py`, `screen.py` और `hands.py` में देखें। पुरानी theme recovery अलग है।

[#41 Agent S3](ADVANCED_COMPUTER_USE.md) · `source/electron/services/computer-manager.js` में ID और Stop का फ़िल्टर, `computer-overlay.js` में HUD। `resources/jasmine-computer/runner.py` के `_checked_action`, `_guard_worker`, `_guard_grounding` और `_exec_safe_action` देखें। [अलग से जाँच](VERIFY.md) में `tests/s3_runtime_test.py` bundled Python इस्तेमाल करता है।

[S4 से प्रेरित ऑफलाइन तुलना](ADVANCED_COMPUTER_USE.md#offline-rehearsal) · `tests/s3_runtime_test.py` के अलग Python process में `tests/s4_rehearsal.py` लोड होता है। `compare` दो तय रणनीतियाँ आज़माता है और `check_guards` असुरक्षित प्रस्ताव रोकने की जाँच करता है।

[S3 पंक्ति चयन](ADVANCED_COMPUTER_USE.md#s3-row-selection-check) · `resources/jasmine-computer/target_guard.py` के `RowProof`, `_read_row` और `_row_details` क्लिक, फोकस और चयन मिलाते हैं। `runner.py` में `_exec_safe_action` और `_loop` इन्हें बुलाते हैं। `tests/s3_row_windows.py` अलग Win32 जाँच है।

[S3 कीबोर्ड फ़ोकस](ADVANCED_COMPUTER_USE.md#s3-keyboard-focus) · `RowProof._verify_row` बिंदु और कीबोर्ड फ़ोकस मिलाता है। `tests/advanced_computer_test.py` और `tests/advanced-computer.test.cjs` में फ़ोकस व Stop के टेस्ट हैं।

[S3 की Windows जाँच](ADVANCED_COMPUTER_USE.md#s3-windows-device-check) · `tests/s3_device_windows.py` में Win32 और भौतिक Esc, `tests/s3-device-host.cjs` में अलग Electron प्रोफ़ाइल पर Ctrl+Alt+Esc और HUD स्थिति जाँचें।

[#33 Offline Voice Commands और #29 Personal Voice Dictionary](OFFLINE_VOICE_COMMANDS.md) · चैट में **+ → Local AI → ऑफलाइन वॉइस**। पहचाने शब्द पढ़कर चलाएँ। माइक या आवाज़ उपलब्ध न हो तो टेक्स्ट इस्तेमाल करें।

`source/dist/offline-voice.js` और `local-ai.js` → `preload.js` का `local-voice:request` → `main.js` की सक्रिय चैट, लॉक, लॉगिन और मुख्य विंडो की जाँच → `services/offline-voice.js`। अलग प्रक्रिया में `offline-asr.py` हिंदी में Silero VAD और स्थानीय Whisper small, base या tiny, अंग्रेज़ी में tiny और `speak` के लिए वैकल्पिक Piper Pratham चलाता है। Windows की उपलब्ध स्थानीय आवाज़ पहले चुनी जाती है। `voice-dictionary-v1.bin` प्रोफ़ाइल के भीतर safeStorage से सुरक्षित है। `local-ai:stop` से पैनल बंद होता है। मौजूदा Voice Beta, Classic Voice और मोबाइल का रूट नहीं बदला।

[#54 Local AI Mode](LOCAL_AI_MODE.md) · चैट में **+ → Local AI** खोलें। निजी टेक्स्ट इसी पैनल में लिखें। सामान्य चैट की मॉडल पसंद बनी रहती है।

`source/dist/local-ai.js` और CSS → `preload.js` का `local-ai:request` → `main.js` के लॉक, चैट और फ़्रेम गार्ड → `services/local-ai.js`। स्थानीय Ollama के लिए निश्चित loopback, मॉडल पहचान और RAM जाँच। योजना और टूल ड्राफ़्ट सीधे स्थानीय हैं।

[#46 Automation Recorder](AUTOMATION_RECORDER.md) · चैट में **+ → Task Planner → Recorder**। Jasmine की पढ़ने की सेटिंग या समर्थित Windows विंडो का लेआउट रिकॉर्ड करें। सूची जाँचकर सेव करें और एक-एक चरण की पुष्टि करें।

`source/dist/automation-recorder.js` और CSS → `preload.js` में `computer:recorder` → `main.js` का मुख्य फ़्रेम, लॉगिन व FaceLock → `source/electron/services/automation-recorder.js`। चैट के हिसाब से सुरक्षित रिकॉर्डिंग। `recorder-window.ps1` चुनी विंडो का आकार और स्थिति जाँचता है। `computer-manager.js` में Stop सत्र रोकता है। दायरा और सीमाएँ ऊपर की गाइड में हैं।

[#15 Task Recovery और #45 Visual Workflow Builder](TASK_RECOVERY_AND_VISUAL_WORKFLOW_BUILDER.md) · चैट चुनें → **+ → Task Planner → Workflow Builder**। अधूरे चरण पर पहले नतीजा जाँचें।

`dist/task-planner-ui.js` → `workflow-builder.js` और `workflow-builder.css` → `preload.js` के `organization:workflow` → `main.js` में मुख्य विंडो, लॉगिन व FaceLock → `electron/services/workflow-state.js`। सक्रिय चैट के लिए एन्क्रिप्टेड फ़ाइल रखता है। एक ही क्रमांक या पुराने रन की दोबारा पुष्टि खारिज होती है। परीक्षण `tests/workflow-state.test.cjs`, `workflow_ui.py` और `reopen_ui.py` में हैं।

[#24 Smart Task Planner और #25 Answer Verification](SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md) · Chat में **+ → Task Planner**। बिना API के स्थानीय `/plan` और `/verify`।

`source/dist/task-planner.js` में plan, compare, matchSource, verifyFact। `task-planner-ui.js` में स्थानीय संवाद, चयन, मिलान और सफ़ाई। `index.html` और `chat-workspace.js/.css` में मेन्यू और स्टाइल। `source/electron/services/desktop-text-chat.js` में localOnly कमांड। `computer-manager.js` और `computer-overlay.js` में योजना और फ़ाइल प्रमाण की अलग जाँच। `resources/jasmine-voice/jasmine_voice/task_plan.py` में Review और planning_note, `work.py` में Write के परिणाम, `agent_service.py` में निर्देश। IPC, FaceLock और schema अपरिवर्तित।

**पिछली रिलीज़ · #41** — v3.15.0 Stage 2 पूरा। [v3.15.0 का मिलान](../output/315-desktop-match.log) · 46/46 पैच फ़ाइलें और [सामान्य smoke 3/3](../output/project-smoke-20261220-181609-2092/REPORT.md)। #41 के लिए दोबारा पैच न लगाएँ।

[#41 Advanced Computer Use](ADVANCED_COMPUTER_USE.md) में विंडो, Explorer का चयन, माउस, Esc और अधूरे परिणाम की जाँच है।

`source/electron/services/{computer-manager,computer-overlay,voice-beta-manager}.js` परिणाम और Stop संभालते हैं। `resources/jasmine-computer/{runner,esc_guard,target_guard,overlay_hud}.py` और `resources/jasmine-voice/jasmine_voice/{hands,screen,config}.py` बाहरी फ़ाइलें हैं। `target_guard.identity` से स्थानीय लक्ष्य मिलता है। `ComputerAgent._loop` अधूरे कदम पर रुकता है। `ScreenTools._guard` व `Hands.verify_target` अंतिम इनपुट की जगह मिलाते हैं। [टेस्ट](VERIFY.md) में नकली घटनाएँ प्रयोग करें।

**पिछला मिलान** · **20 दिसंबर 2026 · इंटरफ़ेस 2F · v3.14.0** — Project Test और Installed Desktop दोनों पर `661c5230`। MATCH=True। मालिक की अनुमति से Stage 2 पूरा।

[2F](INTERFACE_AUDIT_AND_PLAN.md) में `source/dist/assets/index-DvzbtQSu.js` का `BBe` स्थानीय और parent input को साथ बदलता है। टाइपिंग के लिए पुराने transition को दोबारा न लगाएँ। उसी bundle की visible messages सूची और `historyCards` का उपयोग दोबारा होता है। `chat-workspace.js` में `MessageActionBar` अपने संदेश की स्थिति पढ़ता है। `PhotoPreview` composer और conversation में एक ही native dialog है। `chat-workspace.css` में लम्बे नाम व focus। `source/electron/services/desktop-presence.js` में `_overlayPosition` उपलब्ध work area और `_syncOverlay` lock फिर जाँचते हैं। [4 बदली फ़ाइलें](../output/ui2f-hashes-final.log) · [टेस्ट](VERIFY.md)।

[2E](INTERFACE_AUDIT_AND_PLAN.md) में `source/dist/assets/index-DvzbtQSu.js` के `draftChatRef` से चैट बदलने पर खाली composer पहले सहेजा हुआ text पढ़ता है। सामान्य editing और clear बाद के बदलाव हैं। `sidebar.js` में `lastVisiblePreview`, `sidebar.css` में drawer, `chat-workspace.js` में `useHistoryExit` और `chat-workspace.css` में History और Logs हैं। `source/electron/login.html` और `services` के दस पैनल छोटे आकार में भी चलने चाहिए। `tests/auxiliary_ui.py`, `tests/reopen_ui.py` और `tests/interface_ui.py` Verify के चरण 5 में हैं। `tests/long_history_ui.py --packed --mixed` अलग चलाएँ। [फ़ाइल सूची](../output/ui2e-compare-final.log)

[2D](INTERFACE_AUDIT_AND_PLAN.md) में `source/dist/chat-workspace.js` के `historyRows` से 240 से ज़्यादा संदेशों पर 24-24 के समूह बनते हैं। `chat-workspace.css` में `.jhistory-block` Chromium को स्क्रीन से बाहर का लेआउट टालने देता है। `readingAnchor`, `align` पहली दिख रही पंक्ति और छलाँग की जगह सँभालते हैं। `floatingProps` और `placeFloating` मेन्यू को दृश्य सीमा में रखते हैं। `useVisualDraft` का एक अस्थायी मान सामान्य व फ़ुलस्क्रीन दृश्य में साझा है। चैट बदलने या लॉक संकेत पर साफ़ होता है। `visualProps` और `promptVisual` कीबोर्ड व फ़ोकस सँभालते हैं। `assets/index-DvzbtQSu.js` में React नियंत्रण और `sidebar.js` में Ctrl+K का दायरा जुड़ा है। `tests/interface_ui.py` का `check_secondary_panels` व `tests/long_history_ui.py` इन्हें जाँचते हैं। मॉडल, माइक्रोफ़ोन और OS presence के मूल क्रियापथ यथावत।

[2C](INTERFACE_AUDIT_AND_PLAN.md) में `source/dist/chat-workspace.js` के `panelProps`, `panelRefs` और `PanelHint` को `assets/index-DvzbtQSu.js` में मौजूदा पैनलों से जोड़ा है। CSS उसी फ़ोल्डर में `chat-workspace.css` है। `sidebar.js` में Ctrl+K का दायरा सीमित है। `ReadingTools` पूरे नक्शे में खोज कर 60 पंक्तियाँ दिखाता है। 240 से अधिक संदेशों में `jlong-history` स्क्रीन से बाहर का लेआउट टालता है। `chat-context-helpers.js` व `formatShortTime` में Intl फ़ॉर्मैटर पुनः इस्तेमाल होते हैं। `useMessageResponder` चैट बदलते समय पुरानी प्रतिक्रिया रोकता है। `tests/interface_ui.py` में `check_panels`, `tests/chat-workspace.test.cjs` में callback जाँच, `tests/long_history_ui.py --packed` में अलग बड़े इतिहास का माप। IPC, मॉडल, चैट रिकॉर्ड और अनुमति नहीं बदले।

[इंटरफ़ेस 2B](INTERFACE_AUDIT_AND_PLAN.md) में `source/dist/chat-workspace.js` के `ReadingTools`, `answerMap`, `readingStyle`, `ReplyIdentity` और `MessageActionBar` हैं। `chat-workspace.css` में responsive Modern/Classic। `assets/index-DvzbtQSu.js` चैट की आईडी, नाम और लॉक संकेत जोड़ता है। `source/electron/services/desktop-text-chat.js` में `collectGrounding` खोज का संकेत लौटाता है। `tests/interface_ui.py` और `tests/chat-workspace.test.cjs` व्यवहार जाँचते हैं।

पहला बिल्ड `1c1faf8a` · [Interface Stability](INTERFACE_AUDIT_AND_PLAN.md)। `desktop-text-chat.js` में selection, selectionChanged और stillCurrent। `main.js` में पुराने IPC पर revision। `chat-workspace.js` में receiveChoice, useGeminiSettings और acceptTurn। `index-DvzbtQSu.js` में Settings control और draftStamp। स्थायी केस `tests/model-selection.test.cjs` व `tests/interface_ui.py` में हैं।

[मैनुअल Gemini](INTERFACE_AUDIT_AND_PLAN.md) · [बजट](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) · [पुरानी डिज़ाइन योजना](../output/Jasmine-Model-Plan.md)

- `source/dist/chat-workspace.js` और `chat-workspace.css` में मॉडल खोज, चयन, स्तर, Aa, Send/Stop और token display। `source/dist/assets/index-DvzbtQSu.js` में सहेजने और भेजने की स्थिति।
- `source/electron/main.js` में मौजूदा `chat:get-models`, `chat:send-text` और `chat:auto-title`। `services/desktop-text-chat.js` में getModels, discoverModels, setModel, सत्यापन और stream। `services/gemini-models.js` में createGeminiCatalog, isGeminiChatModel, manualThinking, readTokenUsage। `resources/jasmine-voice/jasmine_voice/providers.py` में Settings का `_is_gemini_brain`।
- `tests/model-selection.test.cjs`, `tests/model_catalog_test.py` और `tests/interface_ui.py`। [चलाने की विधि](VERIFY.md)।

[इंटरफ़ेस](INTERFACE_AUDIT_AND_PLAN.md) · `source/dist/chat-workspace.js` में `formatReply`, `expandReplyLine`, `closeOnFocusExit`, `getMessageText`, `displaySteps`, `panelWidths` और `observeReadingPosition`। उसी फ़ोल्डर में `chat-workspace.css`, `sidebar.css`, `sidebar.js` और `chat-context-helpers.js` पढ़ें। `assets/index-DvzbtQSu.js` में `jreply-p`, `observeReadingPosition` और IME guard खोजें। `source/electron/services/desktop-text-chat.js` में उत्तर का निर्देश है। जाँच `tests/interface-layout.test.cjs` और `tests/interface_ui.py --packed` में है।

[S1–S3](AUDIT_FIXES.md#stability-20261219) · `plugins/tool-health.js` और `plugins/photo-builder.js` में नमूने की स्थिति, `plugins/registry.js` और `skills/builder.js` में खराब सूची व नए schema की रोक, `capabilities/registry.js` और `plugins/panel.js` में उपलब्धता। [टेस्ट](VERIFY.md) देखें।

[Integration checks](VERIFY.md#integration-checks-beyond-the-standard-suite) · `tests/workspace-integration.test.cjs` → `chat-workspace.js` → `desktop-text-chat.js`, `mobile-bridge.js`, `chat-merge.js` और `chat-store.js`। WorldFeed की retry जाँच भी इसी टेस्ट फ़ाइल में है।

पूरा विस्तृत फ़ोल्डर व फ़ंक्शन मैप: **[FULL_ARCHITECTURE_AND_FUNCTIONS.md](FULL_ARCHITECTURE_AND_FUNCTIONS.md)**

[J01–J36 और Deep Audit Pass 2 (C1–C9, H1–H23) के सुधार और टेस्ट](AUDIT_FIXES.md) में हर मामले की सीमा देखें। मोबाइल चयन और चैट सेव के लिए `mobile-bridge.js`, `flow-main.js` और `organization.js` साथ पढ़ें। आवाज़ के जवाब का क्रम `voice-beta-manager.js` → `server.py` → `pipeline.py` → `agent_service.py` है। रिग्रेशन सूट में `tests/deep-audit-fixes.test.cjs` व `tests/deep_audit_fixes_test.py` भी शामिल हैं।

Paths are relative to `jasmine-app` (or extracted review ZIP).

| काम | पहले यहाँ देखें | कहाँ तक असर जाता है |
|---|---|---|
| Windows startup & IPC | `source/package.json` → `source/electron/main.js`, `preload.js`, `main/ipc/*.js` | Single instance, tray, windows, FaceLock & allowlisted IPC (`preload.js`). Root `main.js` is a shim. |
| Left Sidebar (`Chats \| Projects \| World`) & Chat Workspace | `source/dist/sidebar.js`, `sidebar.css`, `switch.js`, `chat-context-helpers.js`, `chat-workspace.js`, `chat-workspace.css`, `source/electron/services/desktop-text-chat.js` | ChatGPT/Gemini `💬 Chat View` ↔ `✦ AI Hub` toggle, silent streaming text chat, Copy/Edit/Regenerate/Read Aloud/`■ Stop`, quick model switcher, smart auto-title, starter prompts, dates/ISO sort, 1-line previews, midnight regrouping, inline Rename/Delete/Merge, `Ctrl+K` search (incl. Archived badge + Restore), **“हम कहाँ रुके थे?”** & **“भेजने से पहले संदर्भ दिखाएँ”** (`AI_HANDOVER/CHAT_CONTINUITY_FEATURES.md`). **Keep `useState` slots `0..11` intact (`phase4-existing.test.cjs`).** |
| Main Bundled UI & World | `source/dist/index.html` → `source/dist/assets/index-DvzbtQSu.js` | Pre-bundled React UI (`UTe`/`LTe`/`ETe`/`QTe` World, `Bje` Center Hub, `Fze` Right Panel, `TFe` Awareness). Original `.tsx` sources are not present here. |
| Chats & Projects Storage | `source/electron/services/chat-store.js`, `chat-merge.js`, `chat-selection.js`, `organization.js`, `flow-main.js` | `chats.json`, `chat-selection.json` (durable active selection), `chat-organization.json` (**keep `schemaVersion: 1`**), `%APPDATA%\jasmine_ai\project-files\`, Voice & Mobile project context injection, T01–T13 tests (`tests/chat-session-persistence.test.cjs`). |
| Memory & File Memory | `source/electron/services/memory/`, `file-memory/` | SQLite WAL + Markdown auto-memory. Keep private and deleted data out of recall. |
| Local Files & Documents | `source/electron/services/documents/`, `source/dist/document-commands.js` | Document UI, crop/resize/KB/PDF & voice commands. |
| Voice Engine | `AI_HANDOVER/VOICE_AND_COMPUTER_ENGINE.md` → `source/electron/services/voice-beta-manager.js` → `resources/jasmine-voice/server.py` | `jasmine_voice/{config,pipeline,agent,agent_service,tts_gemini,ears,turns,screen,speaker_id,gemini_relay}.py`, `settings.toml`, `resources/wake_word_bg.py`. |
| Computer Automation | `source/electron/services/computer-manager.js` → `resources/jasmine-computer/runner.py` | Focus/private-window guards, stop overlay, `command-safety.js`. |
| Studio | `source/electron/services/studio/` | `controller.js`, `workshop.js`, `rules.js`, `watch.js`, `ui.js` (approvals, backups, undo). |
| Mobile Remote (PWA + Cloudflare) | `mobile/README.md` → `source/electron/pwa/`, `remote/jasmine-remote/worker.mjs` | Browser PWA (`sw.js` `v9`), Cloudflare relay, `mobile-bridge.js`, `phone-approval.js`. Legacy keystore in `Previous-Updates/Legacy-Android-Signing/`. |
| World News & Weather | `source/electron/services/world-feed.js`, `weather.js` | GDELT 2.0 news cache + MET Norway weather (main-process fetched). |
| Windows installer | `installer/jasmine-320-pins.isi`, `build-full-320.cjs`, `patch-transaction.cjs` | साझा हैश सूची, source preflight और पैच वापसी |
| Manual ZIP | `installer/backup-profile.ps1`, `installer/check-backup.py` | फ़ाइल हैश और अलग SQLite कॉपी जाँच |
| Recovery & Health | `source/electron/services/backup/`, `recovery/`, `health/` | DPAPI backups, quota fallback, offline Hindi panel. |
| Emergency Stop (#20) & Action History (#16) | `AI_HANDOVER/EMERGENCY_STOP_AND_ACTION_HISTORY.md` → `source/electron/services/actions/{emergency-stop.js,action-history.js,panel-*}` | Monotonic `stopEpoch` queue gate, unified multi-lane stop (Desktop Chat + Voice/Work `/beta/emergency-stop` + Computer + Mobile), honest sanitized Action History (`alreadySent` vs `cancelled`), isolated Tray panel (`tests/emergency-stop-history.test.cjs`, `tests/emergency_stop_voice_test.py`). |
| Preview Mode (#51) & Universal Undo (#17) | `AI_HANDOVER/PREVIEW_MODE_AND_UNIVERSAL_UNDO.md` → `source/electron/services/preview/{preview-service.js,undo-service.js,panel-*}` | Pre-change files/destination/impact preview with upfront irreversibility warning, hash-verified Universal Undo protecting owner later edits (`edited_after_change`), Studio & Documents integration, isolated Tray panel (`tests/preview-undo.test.cjs`). |
| Sandbox / Test Mode (#18) & Automatic Testing (#10) | `AI_HANDOVER/SANDBOX_AND_AUTOMATIC_TESTING.md` → `source/electron/services/sandbox/{sandbox-worker.cjs,isolated-runner.js,auto-tester.js,panel-*}` | Genuine child-process isolated sandbox (`envKeysCount === 0`, disabled network, temp-only FS, hard timeout), fail-closed mandatory test install gate, isolated Tray panel (`tests/sandbox-testing.test.cjs`). |
| Tool Dependency Manager और Tool Health Monitor (#47 और #49) | [Tool Dependency Manager और Tool Health Monitor](TOOL_DEPENDENCIES_AND_HEALTH.md) → `source/electron/services/plugins/` | `tool-health.js, photo-codec.js, photo-builder.js, registry.js`, `panel.*`, `tests/photo-builder.test.cjs` और `tests/plugin-panel-host.cjs`। |
| Tool Update Assistant और Smart Rollback (#52 और #11) | [Tool Update Assistant और Smart Rollback](TOOL_UPDATES_AND_SMART_ROLLBACK.md) → `source/electron/services/plugins/` | `tool-updates.js, registry.js, photo-builder.js, ../studio/workshop.js`, `panel.*`, `tests/photo-builder.test.cjs` और `tests/plugin-panel-host.cjs`। |
| AI Tool Builder (#43) | [AI Tool Builder](AI_TOOL_BUILDER.md) → `services/studio/workshop.js` में `photoPackage`, `plugins/photo-builder.js` और `photo-codec.js` | `plugins:photo`, `plugins/panel*`, `main.js`, `jasmine_voice/photo_batch.py` और `config.py`। जाँच `photo-builder.test.cjs`, `plugin_voice_test.py` और `plugin-panel-host.cjs`। |
| API Cost Manager (#14) और Smart Model Router (#21) | [Guide](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) → `source/electron/services/api-cost.js` और `gemini-models.js` | `plugins:cost`, `plugins/panel-*`, `main.js`, `desktop-text-chat.js`, `studio/controller.js`, `web-search.js`, `mobile-bridge.js`, `jasmine_voice/api_cost.py`, `jasmine-computer/runner.py`। जाँच `api-cost.test.cjs`, `api_cost_test.py` और `plugin-panel-host.cjs`। |
| Skill Builder (#27) और Smart Tool Selection (#48) | [Guide](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) → `source/electron/services/skills/builder.js` | `plugins/registry.js` में `plan` और `_compose`, `plugins:plan` का panel preload और main guard, `desktop-text-chat.js` में `/find-tool`, `voice-beta-manager.js` और `jasmine_voice/config.py` में काउंटर चयन। नीचे के plugin tests भी चलाएँ। |
| Tool Manager (#42) और Personal Plugin Store (#50) | [Guide](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) → `source/electron/services/plugins/{registry.js,panel-*}` | `main.js`, `preload.js`, `skills/library.js`, `main/ipc/skills-handlers.js`, `capabilities/registry.js`, `desktop-text-chat.js`, `chat-workspace.js`, `voice-beta-manager.js`, bundled `IEe` और Python `agent.py`, `pipeline.py`, `work.py`। Test → `plugin-store.test.cjs`, `plugin_voice_test.py`, `plugin_panel_ui.py` + `plugin-panel-host.cjs`। |
| Update Manager (#19) | `AI_HANDOVER/UPDATE_MANAGER.md` → `source/electron/services/updater/{update-manager.js,panel-*}` | Real disk ASAR inspection separating Project Test vs Installed Desktop, release changes/previous version/rollback backups, fail-closed package & test gate, post-update real version re-read (`tests/update-manager.test.cjs`). |
| Skydive 2.0 (AI Drive, Floating Bar, Voice Bridge & IPC Guard) | `AI_HANDOVER/SKYDIVE_COMPANION.md` → `resources/jasmine-computer/{skydive_drive.py,desktop_guide.py,screen_redactor.py,runner.py}` + `source/electron/services/skydive/{drive-manager.js,floating-bar-*,skydive-controller.js,fast-path.js,panel-*}` + `source/electron/services/ipc-panel-guard.js` | Real-time Cross-App AI Multi-Step Drive (Selected Jasmine Model + 100% Local Ollama/LM Studio Vision ready, Hybrid Vision+UIA, Smart Gate, Mid-Task Steering, 50ms Esc/Mouse takeover), `Ctrl+Shift+Space` Floating Bar, Live Voice `jplugin_skydive_*` bridge, 9-App Guide Mode, Fast-Path, Dry-Run, and strict per-panel IPC guard (`tests/skydive-companion.test.cjs`, `tests/skydive_drive_test.py`, `tests/screen_redactor_test.py`). |
| Permission Manager (#6) & Privacy Shield (#5) | `AI_HANDOVER/PERMISSION_MANAGER_AND_PRIVACY_SHIELD.md` → `source/electron/services/permissions/{permission-manager.js,privacy-shield.js,panel-*}` | 4 separate scopes (`read`/`save`/`send_online`/`install`), project-change & lock auto-revocation, pre-send secret/path/marker redaction & sensitive-file blocking, isolated Tray panel (`tests/permissions-privacy.test.cjs`). |
| Live Capability Registry (#53) & Feature Manager (#13) | `AI_HANDOVER/CAPABILITY_REGISTRY_AND_FEATURE_MANAGER.md` → `source/electron/services/capabilities/{registry.js,feature-manager.js,panel-*}` | Read-only live status across Desktop/Voice/Mobile, zero-write `SkillsLibrary.snapshotReadOnly()`, isolated Tray Features & Status window with reversible UI flag, & live `/beta/skills-sync` revocation gate (`tests/capability-registry.test.cjs`, `tests/feature-manager.test.cjs`, `tests/capability_voice_test.py`). |
| Future Roadmap (`3.3.0` → `3.32.0`) | `AI_HANDOVER/ROADMAP/README.md`, `Jasmine-Developer-Guide.md`, `Jasmine-Roadmap.json`, `Jasmine-Final-Roadmap-HI.pdf`, `Jasmine-v3.3.0-Antigravity-Neon.md` | **Planning only (original 4 files immutable).** 54 features / 30 incremental releases starting with `3.3.0` (`#53 Live Capability Registry` + `#13 Feature Manager`). Never treat roadmap JSON as installed/runtime state. |
| Build & 2-Stage Updates | `Rebuild-Project-Test-App.bat`, `installer/{rebuild-shortcut.cjs,publish-update.mjs,apply-local-patch.mjs,build-full-320.cjs}` | **Stage 1:** Project Test (`Rebuild-Project-Test-App.bat`). **Stage 2:** Installed copy (`publish-update.mjs` + `apply-local-patch.mjs`, auto-cleans stale Python `__pycache__`) only after testing & owner approval. |

## Local-Only Layout & Protected Assets

- Project runtime lives at root with `resources/` and `locales/`. Keep DLLs, PAKs, EXE and runtime trees together. Never edit `app.asar` by hand.
- Installed copy: `%LOCALAPPDATA%\Programs\Jasmine AI`. Active profile: `%APPDATA%\jasmine_ai`.
- **Keep for Tests/Rebuilds:** `installer/bundle-320/`, `installer/prepared/app.asar`, `protected-upgrades/`, `resources/mobile/jasmine-mobile.apk`.
- **Keep Private Backups:** `Previous-Updates/Recovery/{Installed-3.1.29,private-profile-before-320.zip,Jasmine-320-Recovery}` and `Previous-Updates/Legacy-Android-Signing/`.
- Do not run `Publish-Local-Desktop-Update.bat` or `apply-local-patch.mjs` as a Stage 1 test.
