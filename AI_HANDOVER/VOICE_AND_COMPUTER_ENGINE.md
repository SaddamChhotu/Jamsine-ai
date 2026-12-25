# Jasmine AI v3.2.0 — Voice Engine, Wake Word, Computer Control & Awareness Guide

**Work25 · Python Agent** · अंतिम microphone turn में Stop, या सक्रिय काम के समय “गलत बटन”, “इसकी जगह”, “target badlo”, “wrong window” जैसे स्पष्ट सुधार से पुराना काम interrupt होता है। उसी audio turn से नया action नहीं। अगले काम के लिए नया निर्देश चाहिए। वर्तमान Guide हो तो केवल read-only रास्ता। अलग Classic transport, बैकग्राउंड कार्य और वास्तविक mic end-to-end अलग प्रमाण माँगते हैं।

**22 दिसंबर · [Guide22 · नया Stage 1](PROJECT_HANDOVER.md)** · `output/Guide22` में v3.20.0 `339cbc6c` की स्वचालित जाँच 6/6 पास। वास्तविक Voice और Windows ऐप की जाँच बाकी है। पुराने Project Test और Installed Desktop में बदलाव नहीं हुआ। नीचे पहले की जाँचों का रिकॉर्ड है।

**21 दिसंबर · [नया source और सत्यापन](PROJECT_HANDOVER.md)** · Classic का स्थानीय transport एक बार उपयोग होता है। resumed socket या दूसरा speech onset किसी देर से आए final को अनुमति नहीं देता। Python Voice का PCM वाला रास्ता अलग है।

**21 दिसंबर · [P0 source और mock जाँच](S3_GUIDE_MODE.md)** · Classic में वास्तविक माइक्रोफ़ोन के ऑडियो से turn शुरू होना और अंतिम transcript आवश्यक हैं। पुराने worker अनुरोध अस्वीकार हो सकते हैं।

[Windows Guide · Text और Live/Voice](S3_GUIDE_MODE.md) · अलग Project Test `cbe81be8`। मूल शॉर्टकट अभी `72bb677e` और Installed Desktop `963680b0` है। बोलें “सिर्फ देखो Calculator में Eight”। नई कॉपी का रास्ता `output/LiveGuide-Project-Test` है। कोई voice-direct click नहीं। असली माइक और Calculator पर दोबारा जाँच बाकी है।

**21 दिसंबर 2026 · Phase 3 · रिलीज़ 18** — Project Test v3.20.0 `72bb677e`। Installed Desktop v3.15.0 `963680b0`। MATCH=False अपेक्षित। संयुक्त Desktop अपडेट बाद में अलग अनुमति पर।

[S3 कर्सर और Guide Mode](S3_GUIDE_MODE.md) · वॉइस का नियंत्रण मार्ग अलग है। इसमें ताज़ा फ़्रेम, लक्ष्य और माउस readback की जाँच जुड़ी। साझा HUD में मूवमेंट से अनुमानित क्लिक की रिंग हटी। Guide किसी माइक्रोफ़ोन, स्क्रीन एजेंट या dispatcher को नहीं बुलाता।

[#41 Agent S3](ADVANCED_COMPUTER_USE.md) · `gui-agents==0.3.2` का स्थानीय runtime बना रहा। `runner.py` प्रस्ताव की जाँच के समय टूल नहीं चलाता। Gemini और OCR के संदिग्ध लक्ष्य पर इनपुट रोकता है। Voice Screen के अलग मार्ग में कोई बदलाव नहीं। [Mock जाँच](VERIFY.md)।

[Agent S4 संगतता ऑडिट](ADVANCED_COMPUTER_USE.md#agent-s4-compatibility-audit) · S4 में प्रयोग के लिए दिए गए Linux helper के निर्देशांक सीधे Gemini के रास्ते पर न भेजें। मौजूदा S3 के Stop, लक्ष्य जाँच, मॉडल और लागत की सीमाएँ सुरक्षित रखें।

[S4 से प्रेरित ऑफलाइन तुलना](ADVANCED_COMPUTER_USE.md#offline-rehearsal) · यह प्रयोग केवल टेस्ट में नकली GUI और नकली Gemini के साथ चलता है। मॉडल बदलना, Python टूल बनाना या सुझाव अपने आप लागू करना ऐप में नहीं जोड़ा गया।

[S3 पंक्ति चयन](ADVANCED_COMPUTER_USE.md#s3-row-selection-check) · S3 का `runner.py` अब साझा `target_guard.py` में पंक्ति की नई विधियाँ बुलाता है। Voice Screen की अपनी प्रक्रिया यथावत। Windows UIA केवल जरूरत पर लोड होती है।

[S3 कीबोर्ड फ़ोकस](ADVANCED_COMPUTER_USE.md#s3-keyboard-focus) · क्लिक के बाद S3 में पंक्ति और कीबोर्ड फ़ोकस अलग हुए तो लिखना रुकता है।

[#33 Offline Voice Commands और #29 Personal Voice Dictionary](OFFLINE_VOICE_COMMANDS.md) · चैट में **+ → Local AI → ऑफलाइन वॉइस**। पहचाने शब्द पढ़कर चलाएँ। माइक या आवाज़ उपलब्ध न हो तो टेक्स्ट इस्तेमाल करें।

`source/dist/offline-voice.js` और `local-ai.js` → `preload.js` का `local-voice:request` → `main.js` की सक्रिय चैट, लॉक, लॉगिन और मुख्य विंडो की जाँच → `services/offline-voice.js`। अलग प्रक्रिया में `offline-asr.py` हिंदी में Silero VAD और स्थानीय Whisper small, base या tiny, अंग्रेज़ी में tiny और `speak` के लिए वैकल्पिक Piper Pratham चलाता है। Windows की उपलब्ध स्थानीय आवाज़ पहले चुनी जाती है। `voice-dictionary-v1.bin` प्रोफ़ाइल के भीतर safeStorage से सुरक्षित है। `local-ai:stop` से पैनल बंद होता है। मौजूदा Voice Beta, Classic Voice और मोबाइल का रूट नहीं बदला।

[#54 Local AI Mode](LOCAL_AI_MODE.md) · चैट में **+ → Local AI** खोलें। निजी टेक्स्ट इसी पैनल में लिखें। सामान्य चैट की मॉडल पसंद बनी रहती है।

[#46 Automation Recorder](AUTOMATION_RECORDER.md) · चैट में **+ → Task Planner → Recorder**। Jasmine की पढ़ने की सेटिंग या समर्थित Windows विंडो का लेआउट रिकॉर्ड करें। सूची जाँचकर सेव करें और एक-एक चरण की पुष्टि करें।

[#15 Task Recovery और #45 Visual Workflow Builder](TASK_RECOVERY_AND_VISUAL_WORKFLOW_BUILDER.md) · चैट चुनें → **+ → Task Planner → Workflow Builder**। अधूरे चरण पर पहले नतीजा जाँचें।

[#24 Smart Task Planner और #25 Answer Verification](SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md) · Chat में **+ → Task Planner**। बिना API के स्थानीय `/plan` और `/verify`।

`source/dist/task-planner.js` में plan, compare, matchSource, verifyFact। `task-planner-ui.js` में स्थानीय संवाद, चयन, मिलान और सफ़ाई। `index.html` और `chat-workspace.js/.css` में मेन्यू और स्टाइल। `source/electron/services/desktop-text-chat.js` में localOnly कमांड। `computer-manager.js` और `computer-overlay.js` में योजना और फ़ाइल प्रमाण की अलग जाँच। `resources/jasmine-voice/jasmine_voice/task_plan.py` में Review और planning_note, `work.py` में Write के परिणाम, `agent_service.py` में निर्देश। IPC, FaceLock और schema अपरिवर्तित।

**पिछली रिलीज़ · #41** — v3.15.0 Stage 2 पूरा। [v3.15.0 का मिलान](../output/315-desktop-match.log) · 46/46 पैच फ़ाइलें और [सामान्य smoke 3/3](../output/project-smoke-20261220-181609-2092/REPORT.md)। #41 के लिए दोबारा पैच न लगाएँ।

[#41 Advanced Computer Use](ADVANCED_COMPUTER_USE.md) में विंडो, Explorer का चयन, माउस, Esc और अधूरे परिणाम की जाँच है।

`source/electron/services/{computer-manager,computer-overlay,voice-beta-manager}.js` परिणाम और Stop संभालते हैं। `resources/jasmine-computer/{runner,esc_guard,target_guard,overlay_hud}.py` और `resources/jasmine-voice/jasmine_voice/{hands,screen,config}.py` बाहरी फ़ाइलें हैं। `target_guard.identity` से स्थानीय लक्ष्य मिलता है। `ComputerAgent._loop` अधूरे कदम पर रुकता है। `ScreenTools._guard` व `Hands.verify_target` अंतिम इनपुट की जगह मिलाते हैं। [टेस्ट](VERIFY.md) में नकली घटनाएँ प्रयोग करें।

20 दिसंबर · [2F · दोनों कॉपियाँ](INTERFACE_AUDIT_AND_PLAN.md) · लॉक पर Read रुकता है। ओवरले खुलने से पहले लॉक जाँचता है। अलग work areas और स्क्रीन बदलने का परीक्षण नकली डिस्प्ले पर हुआ। असली माइक्रोफ़ोन, कैमरा और wallpaper नहीं चलाए।

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) · Project Test। Gesture Guide अब ? से खुलती है। अंदर End और Esc से वापसी जाँची गई। कैमरा चालू करने और माउस नियंत्रण के नियम नहीं बदले। [ऑफ़लाइन जाँच](VERIFY.md)

**v3.14.0** · [Tool Update Assistant और Smart Rollback](TOOL_UPDATES_AND_SMART_ROLLBACK.md) · टूल का वर्ज़न बदलने पर पुराने Voice हैंडल अमान्य हो जाते हैं। Voice दोबारा कनेक्ट करें।

**v3.13.0** · [Tool Dependency Manager और Tool Health Monitor](TOOL_DEPENDENCIES_AND_HEALTH.md) · गायब फ़ोटो लाइब्रेरी पर टेक्स्ट काउंटर चालू रहते हैं।

**v3.12.0** · [AI Tool Builder](AI_TOOL_BUILDER.md) · `jplugin_photo_builder` में KiB के अंक दें। सक्रिय टूल अगली Voice कनेक्शन में `jplugin_photo_<activation>` से उपलब्ध हो सकता है। 40 टूल की सीमा बनी है। Desktop पर ही फ़ाइल चयन, इंस्टॉल और सेव की पुष्टि होती है।

**v3.11.0** · [API Cost Manager और Smart Model Router](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) · `JASMINE_COST_DB` से Python relay, Pipecat Gemini, STT, TTS व Computer समान दैनिक सीमा पढ़ते हैं। हर नया कनेक्शन या प्रयास गिना जाता है। चालू stream जारी रह सकती है। Computer में Gemini कुंजी के अभाव में किसी दूसरे प्रदाता पर स्वतः स्विच नहीं होता।

**v3.10.0** · [Skill Builder और Smart Tool Selection](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) · `voice-beta-manager.js` में एक काम का एक opt-in काउंटर मिलता है। `jasmine_voice/config.py` हिंदी और Hinglish के अनुरोध के लिए वही काउंटर चुनने की सलाह देता है। कई चरणों की स्किल बनाना और चलाना Desktop पर है।

**v3.9.0** · [Tool Manager & Personal Plugin Store](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · Voice agent में वैकल्पिक Word Count और Character Count के लिए opaque handle जाता है। Disable पर पुराना handle अमान्य होता है। Enable के बाद Voice reconnect करें। पुराने Skill के लिए Python हर dispatch पर फ़ोल्डर और `.state.json` भी जाँचता है।

[Mobile PWA v9](../mobile/MOBILE_ARCHITECTURE_AND_API.md) में सक्रिय स्क्रीन पर `onFrame` और छिपे हुए पेज पर interval माइक्रोफ़ोन का स्तर जाँचते हैं। लैपटॉप पर स्थानीय माइक का सिग्नल मिलना और फ़ोन पर असली Bluetooth कॉल अलग जाँचें हैं।

Desktop Chat का Model और Thinking अब `VoiceBetaManager.saveConfig` को केवल बदली हुई सेटिंग भेजते हैं। `voice-beta:config` से बदली हुई पसंद वापस मिलती है। [I08 परीक्षण](VERIFY.md#integration-checks-beyond-the-standard-suite) में नकली प्रोफ़ाइल पर captions और stayQuiet भी जाँचें।

> **यह फ़ाइल Voice Engine, Wake Word, SpeakerID, Screen/Computer Automation और Live Awareness का समर्पित तकनीकी नक्शा है।**
> **मुख्य दस्तावेज़:** [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md) · [FULL_ARCHITECTURE_AND_FUNCTIONS.md](FULL_ARCHITECTURE_AND_FUNCTIONS.md) · [CODE_MAP.md](CODE_MAP.md) · [VERIFY.md](VERIFY.md)

---

## 1. Voice Beta Pipeline (Node Manager → Python Pipecat Server)

| फ़ाइल | ज़िम्मेदारी |
|---|---|
| `source/electron/services/voice-beta-manager.js` | Bundled Python venv (`resources/voice-runtime/venv/Scripts/python.exe`) में `resources/jasmine-voice/server.py` चलाता है; सक्रिय चैट का Project context (`instructions` + UTF-8 file excerpts) और Gemini primary/backup keys भेजता है; hangup/reconnect और `voice-beta:mobile-reply` संभालता है। |
| `resources/jasmine-voice/server.py` | Local WebRTC/HTTP voice server (SmallWebRTC + Pipecat pipeline)। Audio-only WebRTC params व disconnect diagnostics यहीं से चलते हैं। |
| `resources/jasmine-voice/jasmine_voice/config.py` & `settings.toml` | डिफ़ॉल्ट मॉडल (`gemini-4-hydrogen`, `gemini-4-live`, `gemini-3.5-transcribe-live`), primary → backup key config, और character voices (`Jasmine` → `Aoede`, `Jarvis` → `Charon`)। |
| `resources/jasmine-voice/jasmine_voice/ears.py` | Live STT कनेक्शन (18s connect timeout + 7-step `1006`/`1011` recovery + primary→backup key failover)। |
| `resources/jasmine-voice/jasmine_voice/tts_gemini.py` | Live TTS व Expressive (`gemini-3.8-flash-tts`) स्ट्रीमिंग, `build_live_mouth_instruction(character_name, style)` व `LiveSpeech.set_style(...)` से character/emotion-aware `system_instruction` (बिना bracket लीक हुए), cancel/close timeout guards (10.5s deadline), व backup key failover। |
| `resources/jasmine-voice/jasmine_voice/delivery.py` | Optional per-call pace/prosody cues (`GENTLE`/`CLEAR`/`BRIGHT`/`BRISK`); neutral टर्न पर `floor.py` का mood style सुरक्षित रखता है और केवल explicit `"normal bolo"` पर रीसेट करता है। |
| `resources/jasmine-voice/jasmine_voice/pipeline.py` & `turns.py` | Turn coordination, barge-in handling, `_MobileOutputGate`, और SpeakerID non-agent rejection। |
| `resources/jasmine-voice/jasmine_voice/agent.py` & `agent_service.py` | Gemini Brain tool-calling loop, Memory recall, Project prompt injection, `flush_suppressed()` पर सुरक्षित `turn_end` emission (stuck cursor रोकथाम), और `_finish_mobile` reply correlation। |
| `resources/jasmine-voice/jasmine_voice/gemini_relay.py` | Gemini API relay with key failover और streaming safeguards। |
| `resources/jasmine-voice/jasmine_voice/speaker_id.py` | ONNX-based owner voice enrollment & verification (`speaker_id.onnx`)। |
| `resources/jasmine-voice/jasmine_voice/work.py` | Background task runner (`Desk.starting` property व safe cancellation)। |

---

## 2. Wake Word Engine

| फ़ाइल | ज़िम्मेदारी |
|---|---|
| `resources/wake_word_bg.py` | Background wake-word listener (`Hey Jasmine` / `Jasmine`); PowerShell `[Console]::WriteLine` event stream, lazy STT imports, prefix stripping, और offline failure guard। |
| `source/electron/main.js` | FaceLock या Sign-out पर `stopWakeWordDetector()` कॉल करके background mic तुरंत बंद करता है। |

---

## 3. Computer Automation & Live Screen Watch

| फ़ाइल | ज़िम्मेदारी |
|---|---|
| `source/electron/services/computer-manager.js` | Python computer agent को नियंत्रित करता है, stop overlay दिखाता है, और `flowIdle()` के ज़रिए सक्रिय कार्य के दौरान चैट स्विच रोकता है। |
| `resources/jasmine-computer/runner.py` & `jasmine_voice/{screen,hands,win_tools}.py` | Focus-change checks, password-manager/private-window block (कोई टाइपिंग/कैप्चर नहीं), private clipboard protection, multi-monitor snapping, post-action verification (`ACTION ALREADY EXECUTED` बनाम `NOT DONE`), व safe OCR। |
| `source/electron/services/command-safety.js` | `userData`/`Jasmine AI` tree व `google_account.json` प्रोटेक्शन, ancestor destructive block, dangerous executable guard, और encoded PowerShell regex guard। |
| `source/electron/services/awareness-manager.js` | Live Screen Watch, power/resume listeners, FaceLock व OS-lock पर तुरंत capture teardown, और HTTP 402 billing toast। |

---

## 4. बदलाव करने के नियम (Mandatory Rules)

1. कोई भी Python फ़ाइल बदलने के बाद हमेशा bundled venv से पूरा Python suite चलाएँ:
   ```powershell
   .\resources\voice-runtime\venv\Scripts\python.exe -B -m unittest discover -s tests -p '*_test.py'
   ```
2. फिर केवल Stage 1 (`.\Rebuild-Project-Test-App.bat --quiet`) चलाकर bytecode compile व Project Test Copy अपडेट करें (Stage 2 केवल मालिक की अनुमति पर; `apply-local-patch.mjs` पैच के बाद पुरानी `__pycache__` स्वतः साफ़ करता है)।
3. FaceLock/Sign-out पर mic, wake word, screen capture और computer runner का तुरंत बंद होना कभी न तोड़ें (`tests/deep-audit-fixes.test.cjs`, `tests/deep_audit_fixes_test.py`, `tests/quality_screen_test.py`)।
