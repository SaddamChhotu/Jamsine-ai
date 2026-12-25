# Jasmine AI v3.8.0 — #19 Update Manager Guide (Phase 1 Complete)

[Windows Guide · Text और Live/Voice](S3_GUIDE_MODE.md) · अलग Project Test `cbe81be8`। मूल शॉर्टकट अभी `72bb677e` और Installed Desktop `963680b0` है। बोलें “सिर्फ देखो Calculator में Eight”। नई कॉपी का रास्ता `output/LiveGuide-Project-Test` है। कोई voice-direct click नहीं। असली माइक और Calculator पर दोबारा जाँच बाकी है।

इस जाँच के लिए अलग कॉपी का AppHash pin ही बदला है। पुराने चालू प्रोजेक्ट या Installed Desktop पर नया pin अकेले न लगाएँ। अगली स्वीकृत जाँच में ASAR के साथ तीन वॉइस Python फ़ाइलें और desktop_guide.py अलग मिलाएँ।

**संयुक्त पैच में जाँचें** · `offline-asr.py` अब ASAR का हिस्सा है। वैकल्पिक Python, faster-whisper, Whisper small, base व tiny, Piper और Pratham कैश अलग हैं। पैच या Review ZIP में किसी की मॉडल फ़ाइलें न जोड़ें।

**संयुक्त Desktop अपडेट अभी रुका है।** वर्तमान Project Test `72bb677e` से पहले का Desktop `963680b0` है। v3.20 के लिए केवल Setup जाँच है। पिछला v3.16 TEST पैकेज न चलाएँ। अनुमति मिलने पर उस समय की स्वीकृत Project कॉपी और पूरे पैच की जाँच करें। ASAR के बाहर v3.16 से `jasmine-voice/jasmine_voice/work.py`, `agent_service.py` और `task_plan.py` भी शामिल होने चाहिए।

**#41 Agent S3** · Project ASAR `72bb677e` और [बाहरी Python SHA-256](../output/guide-hashes.log) मिलाएँ। नया `resources/jasmine-computer/desktop_guide.py` Setup की सामान्य 24 जाँचों से अलग सत्यापित करें। runner, overlay_hud, target_guard, esc_guard और voice के agent, hands, screen भी ASAR के बाहर हैं। Desktop `963680b0` अपरिवर्तित है।

**21 दिसंबर 2026 · Phase 3 · रिलीज़ 18** — Project Test v3.20.0 `72bb677e`। Installed Desktop v3.15.0 `963680b0`। MATCH=False अपेक्षित। संयुक्त Desktop अपडेट बाद में अलग अनुमति पर।

[S3 कर्सर और Guide Mode](S3_GUIDE_MODE.md) · Desktop या वितरण की अनुमति नहीं है। बाहरी Python की सूची और पुराने बैकअप भी जाँचें।

[#33 Offline Voice Commands और #29 Personal Voice Dictionary](OFFLINE_VOICE_COMMANDS.md) · चैट में **+ → Local AI → ऑफलाइन वॉइस**। पहचाने शब्द पढ़कर चलाएँ। माइक या आवाज़ उपलब्ध न हो तो टेक्स्ट इस्तेमाल करें।

[#54 Local AI Mode](LOCAL_AI_MODE.md) · चैट में **+ → Local AI** खोलें। निजी टेक्स्ट इसी पैनल में लिखें। सामान्य चैट की मॉडल पसंद बनी रहती है।

[#46 Automation Recorder](AUTOMATION_RECORDER.md) · चैट में **+ → Task Planner → Recorder**। Jasmine की पढ़ने की सेटिंग या समर्थित Windows विंडो का लेआउट रिकॉर्ड करें। सूची जाँचकर सेव करें और एक-एक चरण की पुष्टि करें।

[#15 Task Recovery और #45 Visual Workflow Builder](TASK_RECOVERY_AND_VISUAL_WORKFLOW_BUILDER.md) · चैट चुनें → **+ → Task Planner → Workflow Builder**। अधूरे चरण पर पहले नतीजा जाँचें।

[#24 Smart Task Planner और #25 Answer Verification](SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md) · Chat में **+ → Task Planner**। बिना API के स्थानीय `/plan` और `/verify`।

[Windows Setup v3.15.0](../installer/candidates/TEST-DKje7V/Jasmine-AI-Setup-3.15.0-TEST.exe) अलग टेस्ट प्रति है। v3.20.0 में `Approved315Hash` पिछले सत्यापित Desktop को स्वीकार करता है। अनजान संस्करण अब भी अवरुद्ध हैं। अनुमति के बाद सामान्य Stage 2 क्रम में पूर्ण पैच और सभी बाहरी फ़ाइलों का मिलान करें।

**पिछली रिलीज़ · #41** — v3.15.0 Stage 2 पूरा। [v3.15.0 का मिलान](../output/315-desktop-match.log) · 46/46 पैच फ़ाइलें और [सामान्य smoke 3/3](../output/project-smoke-20261220-181609-2092/REPORT.md)। #41 के लिए दोबारा पैच न लगाएँ।

[#41 Advanced Computer Use](ADVANCED_COMPUTER_USE.md) Desktop पर है। वापसी फ़ोल्डर `Previous-Updates/Local-Patches/patch-Z30SyZ`।

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) · Project Test। लंबे रिलीज़ विवरण और disk version बटन खिड़की के अंदर रखें। असफल re-read से सूचना आती है। वितरण नहीं हुआ। [ऑफ़लाइन जाँच](VERIFY.md)

**20 दिसंबर · Stage 2 पूरा** — v3.12.0 से सीधे v3.14.0 लगाया गया। दोनों स्थानीय feeds में `jasmine-patch-3.14.0.zip` का SHA-256 `3d60ac3749ae3a2cb3e746c1ad470bcb6df8c0d729e7864527e2c8dad7f1b887` है। 45/45 फ़ाइलें मिलीं। वापसी के लिए `Previous-Updates/Local-Patches/patch-tz0f9G` और पुराने feeds `Previous-Updates/Feed-before-3140-20261220-0006` में हैं। कोई बाहरी प्रकाशन नहीं हुआ।

**v3.14.0** · [Tool Update Assistant और Smart Rollback](TOOL_UPDATES_AND_SMART_ROLLBACK.md) · ऐप और व्यक्तिगत प्लगइन का संस्करण अलग है। [लाइव स्थिति](../PROJECT_HANDOVER.md) देखें।

**v3.13.0** · [Tool Dependency Manager और Tool Health Monitor](TOOL_DEPENDENCIES_AND_HEALTH.md) · ऐप और व्यक्तिगत प्लगइन का संस्करण अलग है। [लाइव स्थिति](../PROJECT_HANDOVER.md) देखें।

**v3.12.0** · [AI Tool Builder](AI_TOOL_BUILDER.md) · Release catalog में पिछला संस्करण v3.11.0 है। उस समय दोनों स्थानीय feeds और Installed Desktop v3.12.0 पर थे। [बिल्ड स्थिति](../PROJECT_HANDOVER.md) में 45/45 पैच फ़ाइलों, Python और बैकअप का मिलान दर्ज है।

> **इस गाइड की मूल रिलीज़ का रिकॉर्ड** Stage 1 Project Test व Stage 2 Installed Desktop दोनों **`v3.8.0` (`509690ab`, `MATCH=True`, backup `patch-9OOeKD`)** पर लाइव हुए।
>
> **v3.11.0** · [API Cost Manager और Smart Model Router](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) · Release catalog में v3.11.0 का पिछला वर्ज़न v3.10.0 है। दोनों स्थानीय feeds और Installed अब v3.11.0 पर हैं। पैच की 44/44 फ़ाइलें मिलीं।
>
> **v3.10.0** · [Skill Builder और Smart Tool Selection](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) · Release catalog में v3.10.0 का पिछला वर्ज़न v3.9.0 है। उस समय दोनों स्थानीय feeds में v3.10.0 का पैच था। उस रिलीज़ का Desktop मिलान पूरा हुआ था।
>
> **v3.9.0** · [Tool Manager & Personal Plugin Store](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · Release catalog में v3.9.0 का पिछला वर्ज़न v3.8.0 है। उस समय Stage 2 के बाद दोनों कॉपियाँ v3.9.0 पर थीं। [लाइव रिकॉर्ड](../PROJECT_HANDOVER.md)
> **रोडमैप संदर्भ:** [AI_HANDOVER/ROADMAP/Jasmine-Developer-Guide.md](ROADMAP/Jasmine-Developer-Guide.md) · [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md)

---

## 1. क्या बनाया गया है?

### A. `#19 Update Manager` (`source/electron/services/updater/update-manager.js`)
- **टेस्ट और इंस्टॉल्ड कॉपी अलग-अलग पहचानें (`inspectCopies`):**
  - डिस्क पर मौजूद दोनों `resources/app.asar` (Project Test Copy बनाम `%LOCALAPPDATA%\Programs\Jasmine AI`) के बाइनरी हेडर से सीधे वास्तविक `package.json` वर्ज़न और लाइव SHA-256 पढ़ता है (`inspectAsarCopy`)।
  - स्पष्ट बताता है कि दोनों कॉपियाँ सिंक हैं (`MATCH=True`) या अलग हैं (`Separated / 2-Stage`)।
- **रिलीज़ में बदली सुविधाएँ, पिछला वर्ज़न व वापसी का रास्ता (`listRollbackPoints`):**
  - हर वर्ज़न (`3.3.0` → `3.12.0`) की बदली सुविधाओं व पिछले वर्ज़न का स्पष्ट ब्योरा दिखाता है।
  - `Previous-Updates/Local-Patches/patch-*` रोलबैक बैकअप फ़ोल्डरों की वास्तविक संख्या व ताज़ा बैकअप (सैनिटाइज़्ड नाम मात्र) दिखाता है।
- **Fail-Closed पैकेज सत्यापन (`verifyCandidatePackage`):**
  - गलत या बदला हुआ SHA-256 (`package_checksum`), खराब/अधूरा ZIP (`package_contents`), अधूरी या छूटी हुई टेस्ट जाँच (`tests_complete`), अनपेक्षित डाउनग्रेड (`version_order`), या Installed Desktop के लिए मालिक की स्पष्ट अनुमति न होने (`owner_approval`) पर **इंस्टॉल स्वतः रोक देता है (`canInstall: false`)**।
- **अपडेट के बाद असली वर्ज़न फिर पढ़ना (`reReadRealVersion`):**
  - पुराने `app.getVersion()` कैश पर निर्भर रहने के बजाय सीधे डिस्क के `app.asar` से वास्तविक वर्ज़न व SHA-256 दोबारा पढ़कर पुष्टि करता है।

### B. डेस्कटॉप Tray विंडो व Capability Registry
- **Tray विंडो:** System Tray → **Update Manager** (`source/electron/services/updater/panel-*`, `sandbox: true`, `connect-src 'none'` CSP, `textContent`-only DOM, **🔄 Re-read Disk Version** बटन, और reversible **Classic Summary** fallback)।
- **Capability Registry (`capabilities/registry.js`):** `builtin:update_manager` जोड़ा गया; चैट में `"Update Manager dikhao"` पूछने पर बिना क्लाउड कॉल के प्रोजेक्ट बनाम इंस्टॉल्ड वर्ज़न व रोलबैक संख्या बताता है।
