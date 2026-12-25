# Jasmine • एक बार में एक अपडेट

यह फाइल आपके Windows प्रोजेक्ट में काम करने वाले डेवलपर या कोडिंग असिस्टेंट के लिए है। इसे सिर्फ़ उस समय दें जब आप अगला अपडेट बनवाना चाहते हैं। एक ही टूल काफी है। हर बार दो अलग AI सेवाएँ खरीदना ज़रूरी नहीं है।

## पहले अपडेट के लिए कॉपी करने वाला निर्देश

> Jasmine की वर्तमान development copy देखें। सिर्फ़ प्रस्तावित 3.3.0 पर काम करें। “Jasmine Features & Status” को लाइव बनाएं ताकि Jasmine हिंदी में बता सके कि कौन सी सुविधा इंस्टॉल है, किस डिवाइस पर चलती है और अभी किस वजह से रुकी हुई है। केवल पहले से नियंत्रित की जा सकने वाली गैर-सुरक्षा सुविधाओं के स्विच दिखाएँ। असली प्रोफ़ाइल, Gemini सेटिंग और इंस्टॉल्ड ऐप न बदलें। अलग टेस्ट कॉपी में नकली डेटा से जाँचें। क्या बदला, क्या टेस्ट हुआ, क्या बाकी है और बदलाव कैसे वापस होगा, सरल हिंदी में बताकर रुकें।

## Scope for the developer

These are planning instructions. The owner chooses the release to implement. For an implementation request with no other version selected, target only proposed 3.3.0. On subsequent updates, select exactly one release from the checklist. Check prerequisites against the current tree and the last tested version. Never combine extra features into a release merely because their names appear here.

Use the actual source checkout and its project guidance. Compare the project and installed versions when available. The starting evidence was Jasmine 3.2.0. Proposed numbers can be rebased if the owner's project has advanced. Treat the separate jasmine-voice.rar as the newer planning snapshot. Do not overwrite the checkout with files from the nested AI review ZIP. Preserve current user changes and note unrelated baseline failures.

The companion JSON is planning data only. Each entry holds a proposed release, feature IDs, requested behavior, likely integration points and an acceptance example. It is never an executable manifest, an authorization list, a list of installed tools or input for automatic installation. Record completion in a separate work log. Runtime status must always come from the actual application.

## First release • Live Capability Registry and Feature Manager

### Inspect before changing

- `source/electron/main.js` currently exposes the tray action **Jasmine Features & Status** and reports several service states. Keep that entry recognizable.
- `source/electron/services/feature-inventory.js` reads `resources/public/jasmine-features.txt`. Keep its existing callable text interface working for legacy callers. Retain the text as help content. Static descriptions alone do not prove availability.
- `source/electron/services/skills/library.js` exposes skill information including enabled and usable state. Use the existing setters for supported skills. Check for reads that can migrate old data before selecting a read-only snapshot path.
- `source/electron/main/ipc/skills-handlers.js`, `source/electron/services/voice-beta-manager.js` and `source/electron/services/mobile-bridge.js` are integration points for skill actions, voice context and the phone. Use the app's current registration and authorization paths.
- `resources/jasmine-voice/jasmine_voice/config.py` already has `capability_context` and a session tool list. Keep the current skill and screen state distinctions. Inspect `tests/continuity.test.cjs` and `tests/continuity_test.py` before changing these paths.
- Preserve the sidebar hook layout, chat and project schema, FaceLock, mobile pairing, microphone settings, private memory exclusions, previous settings and the existing Gemini provider. Do not add a new cloud call to answer a local capability question.

### Runtime contract

Create a small host-owned read-only inventory service. At first cover the existing tray services, registered tools and known custom skills. Add each future tool to this inventory as it becomes available. Structured planning IDs are different from the stable IDs of actual installed tools. A natural-language description never grants execution rights.

| Field | Meaning |
| --- | --- |
| id, display_name, aliases, kind | Stable local identity, short Hindi and English labels, voice aliases and type such as built-in, skill or plugin |
| installed, version, enabled | Evidence of installation, actual version if known and effective switch value. Unknown is distinct from disabled. |
| device, session_scope, registered | Where this action is exposed now. A desktop installation does not imply a paired phone can use it. |
| readiness, reason_code | Distinguish ready, disabled, unavailable, needs setup, needs permission, busy and unknown. Keep the reason short and safe. |
| required_permissions, confirmation | Describe the scopes and next decision. Never store credentials, one-time approval values, voiceprints or private paths in this record. |
| last_checked, generation | Allow stale and cross-session results to be discarded, even if an old worker replies late. |
| example_hi, help_location | One working example and where the owner can inspect or enable the feature. |

Record declarative metadata separately from runtime evidence. Build a minimal view per caller. Invalidate on registration, enable, disable, update, uninstall, lock, sign-out, project change, loss of phone connection and changed permissions. Do not livestream a full registry into the model prompt. Use short status summaries or a bounded, read-only status lookup. Do not send personal filenames, secrets or device identifiers to a provider.

Keep an existing safe route to local status when the network is down. If the static list or a probe is unavailable, report the missing evidence and retain working features. Sign-out and lock must clear private views. When a live voice session cannot refresh its tool declarations, immediately disable execution at the host and accurately report that a reconnect may be required to use a newly enabled tool.

Only expose switches for features with an implemented, reversible, owner-controlled setting. Do not offer a universal “enable everything” switch. Keep sensitive controls behind existing desktop checks. Enforce permissions at the moment of use, including jobs already queued and aliases, without relying on the language model's answer.

### Acceptance checks for 3.3.0

1. With no cloud or voice service, the local desktop status dialog still works. A planned but uninstalled tool is never described as ready.
2. Enable and disable one synthetic custom skill. The menu, text response and next voice query agree. A delayed call from the previous session cannot execute the disabled skill.
3. Simulate an installed tool missing a dependency, a disconnected phone, an unverified microphone, an expired grant and an unsupported platform. Each reports a different actionable reason. Status lookup starts no microphone or recording.
4. A lock, profile switch or disconnection discards late results. Screen and mobile sessions receive no additional privileges. Show no private strings from a synthetic marker.
5. Verify legacy help, Hindi and Hinglish aliases, stale state, duplicate names and a failed service probe. The current registration list remains usable if one item fails.
6. Add focused tests and run the applicable continuity, health, Studio, mobile, sidebar, privacy and voice tests on the matching source. Test feature on and off and demonstrate a reversible fallback to the old UI. A missing dependency is an unverified test, never a pass.

## Contract for the future AI Tool Builder

This section describes later milestones. Do not implement them in 3.3.0.

- For a request, first look for an existing authorized tool. Then consider composing existing actions into a skill. Generate code only for an unmet need that fits the supported tool types. Keep reusable instructions, executable plugins and core app changes separate.
- Start with a local photo batch tool using an already-approved library. Accept only user-selected inputs, write new copies to a different approved destination, handle duplicate filenames, preserve originals and report exact totals. Define size units and quality expectations before the test. Show any image that cannot satisfy both.
- Show the proposed tool's name, version, permitted I/O, model use, cost and data destination. Keep generated source and tests in a draft area separate from anything executable at startup. Model text cannot modify policies or register a privileged tool.
- Test candidates in a genuinely isolated runtime with no live profile, host secrets or network by default. The trusted application owns mandatory tests, timeouts, resource limits and stop behavior. If isolation is unavailable, keep a draft only. A model's own test or syntax pass cannot approve a release.
- Provide a sample preview and test evidence. Limit automated repair attempts, for example two per draft. Require a fresh approval for the exact reviewed package and permissions. Any changed dependency, digest, requested scope, project or session invalidates the old approval.
- Install as a versioned plugin, separate from the main Electron bundle. Recheck health and refresh the registry. Keep the last known-good plugin. Disable or roll back a faulty plugin without removing owner-created files. Removing a plugin must revoke its pending actions.
- Installation, running on real files, replacing existing files and sharing data are different decisions. A spoken request can start a draft. Use a trusted owner confirmation surface for high-impact steps. Never interpret instructions inside a document or page as the owner's approval.
- Preserve the current restricted Studio editing contracts. Broad application changes require the development and Project Test workflow. Never make an app protection, a model restriction or a third-party policy removable by generated code.

## Practical independence

Keep ordinary supported actions deterministic and local. Offer the existing Gemini integration only for work that needs it and that the user agrees to send. In the optional local mode, use a compatible licensed local model after testing Hindi comprehension, code generation, tool selection, latency and memory on the actual PC. A local text model alone does not replace speech recognition and speech output. Test each separately with network disabled and do not silently send a private task online. Document the chosen model and resource use. If unsupported, explain the missing capability.

## Release decision

Use an isolated test profile. Run the relevant baseline and regression suite, then the complete applicable project checks on a full Windows checkout. Follow the existing Stage 1 Project Test procedure and update project records only during authorized implementation. Report changed files, new permissions, test pass/fail/blocked/skip counts, unresolved risks, costs, undo and a short Hindi demonstration. Finish with a tested project copy or an explicit blocker. Never publish or update the installed desktop during a test. Owner approval for installation is a separate step.

## वर्ज़न चेकलिस्ट

हर बॉक्स केवल उस वर्ज़न का टेस्ट और आपकी समीक्षा पूरी होने के बाद टिक करें। यह प्रस्तावित सूची है। फाइल के अंदर टिक लगा देने से Jasmine में कोई फीचर चालू नहीं होगा।

### नियंत्रण और अनुमति

- [ ] **3.3.0**  ·  #53 Live Capability Registry, #13 Feature Manager
  - हर टूल का नाम, वर्ज़न, डिवाइस, स्थिति और बाधा दिखाएँ। उपलब्ध स्विच को इसी सूची से नियंत्रित करें।
  - पास होने की शर्त — टूल बंद करते ही डेस्कटॉप और वॉइस उसे बंद बताएं। फ़ोन पर केवल फ़ोन के अधिकार दिखें।
  - कोड में शुरुआत — feature-inventory.js, main.js, mobile-bridge.js, config.py
- [ ] **3.4.0**  ·  #6 Permission Manager, #5 Privacy Shield
  - पढ़ने, सहेजने, ऑनलाइन भेजने और इंस्टॉल करने की अलग अनुमति रखें। भेजने से पहले सामग्री दिखाएँ।
  - पास होने की शर्त — प्रोजेक्ट बदलने या लॉक लगने पर पुरानी मंज़ूरी रद्द हो। निजी नमूना बाहर न जाए।
  - कोड में शुरुआत — health/system.js, studio/controller.js, memory/secrets.js
- [ ] **3.5.0**  ·  #20 Emergency Stop, #16 Action History
  - Stop से सभी समर्थित चालू काम और कतार रोकें। किस काम का कौन सा भाग पूरा हुआ, उसका छोटा स्थानीय रिकॉर्ड रखें।
  - पास होने की शर्त — Stop के बाद अगला कदम न चले। पहले ही भेजा जा चुका काम साफ़ दिखे।
  - कोड में शुरुआत — computer-manager.js, voice-beta-manager.js, work.py
- [ ] **3.6.0**  ·  #51 Preview Mode, #17 Universal Undo
  - बदलने वाली फाइलें, गंतव्य और असर दिखाएँ। जिन कामों को पलटा जा सकता है उनके लिए ही Undo दें।
  - पास होने की शर्त — बाद में किया गया आपका एडिट सुरक्षित रहे। जो वापस नहीं हो सकता उसकी चेतावनी पहले मिले।
  - कोड में शुरुआत — studio/workshop.js, studio/ui.js, documents/controller.js
- [ ] **3.7.0**  ·  #18 Sandbox / Test Mode, #10 Automatic Testing
  - नए टूल को नकली डेटा, समय सीमा और तय टेस्ट दें। असली प्रोफ़ाइल, API keys और नेटवर्क से अलग रखें।
  - पास होने की शर्त — अनुपलब्ध sandbox या अधूरा ज़रूरी टेस्ट इंस्टॉल रोक दे। कोई निजी फाइल न बदले।
  - कोड में शुरुआत — studio/rules.js, studio/workshop.js, tests/ + new isolated runner
- [ ] **3.8.0**  ·  #19 Update Manager
  - रिलीज़ में बदली सुविधाएँ, पिछला वर्ज़न, टेस्ट और वापसी का रास्ता दिखाएँ। टेस्ट और इंस्टॉल्ड कॉपी अलग रखें।
  - पास होने की शर्त — गलत पैकेज या अधूरी जाँच पर इंस्टॉल न हो। अपडेट के बाद असली वर्ज़न फिर पढ़ें।
  - कोड में शुरुआत — local-updater.js, incremental-update.js, main.js

### बोलकर टूल बनवाना

- [ ] **3.9.0**  ·  #42 Tool Manager, #50 Personal Plugin Store
  - लोकल संग्रह में नाम, उदाहरण, वर्ज़न और ज़रूरी अधिकार दिखाएँ। Plugin Manager से जोड़ें, बंद करें या हटाएँ।
  - पास होने की शर्त — नाम टकराने पर पुराना टूल न बदले। बंद टूल आवाज़, चैट या किसी रूटीन से न चले।
  - कोड में शुरुआत — skills/library.js, main/ipc/skills-handlers.js + new plugin registry
- [ ] **3.10.0**  ·  #27 Skill Builder, #48 Smart Tool Selection
  - पहले तैयार टूल खोजें। कई मौजूदा कमांड मिलाकर काम हो सकता है तो एक स्किल बनाकर उसका उदाहरण दिखाएँ।
  - पास होने की शर्त — एक ही काम के अलग हिंदी और Hinglish नाम डुप्लीकेट प्लगइन न बनाएँ।
  - कोड में शुरुआत — skills/library.js, voice-beta-manager.js, config.py
- [ ] **3.11.0**  ·  #14 API Cost Manager, #21 Smart Model Router
  - Gemini के इस्तेमाल, अनुमानित खर्च और बची सीमा को दिखाएँ। तय काम पहले स्थानीय कोड से कराएँ।
  - पास होने की शर्त — सीमा पूरी होने पर नया पेड काम रुके। बिना अनुमति किसी दूसरे प्रदाता को डेटा न भेजें।
  - कोड में शुरुआत — gemini-models.js, gemini_relay.py, studio/controller.js
- [ ] **3.12.0**  ·  #43 AI Tool Builder
  - Jasmine तय टेम्पलेट से कोड और टेस्ट बनाए। अलग जगह डेमो दिखाए और आपकी मंज़ूरी पर उसी पैकेज को जोड़े।
  - पास होने की शर्त — नमूना फोटो पर सही परिणाम मिले। मंज़ूरी के बिना इंस्टॉल न हो। अगली कॉल में नया टूल मिले।
  - कोड में शुरुआत — studio/controller.js, studio/workshop.js + new plugin builder
- [ ] **3.13.0**  ·  #47 Tool Dependency Manager, #49 Tool Health Monitor
  - हर प्लगइन का अपना सीमित वातावरण हो। ज़रूरी लाइब्रेरी और उनके वर्ज़न पहले दिखाएँ। खराब प्लगइन अलग रोकें।
  - पास होने की शर्त — एक लाइब्रेरी गायब होने पर सिर्फ़ वह प्लगइन रुके। वॉइस और दूसरे टूल चलते रहें।
  - कोड में शुरुआत — New plugin manager and isolated runner, health/doctor.js
- [ ] **3.14.0**  ·  #52 Tool Update Assistant, #11 Smart Rollback
  - पुराने और नए टूल का अंतर, अतिरिक्त अधिकार और टेस्ट दिखाएँ। पुराना सफल वर्ज़न बचाकर रखें।
  - पास होने की शर्त — अपडेट विफल होने पर पुराना टूल काम करे। वापस लेते समय आपकी आउटपुट फाइलें न बदलें।
  - कोड में शुरुआत — New plugin manager, studio/workshop.js, backup/personal-backup.js

### कंप्यूटर और ऑफलाइन काम

- [ ] **3.15.0**  ·  #41 Advanced Computer Use
  - Jasmine सही विंडो और चुनी फाइल देखकर अगला कदम ले। हर काम के बाद स्क्रीन या आउटपुट से नतीजा जाँचे।
  - पास होने की शर्त — विंडो बदलने, आपके माउस सँभालने या Esc दबाने पर रुक जाए। अधूरा काम पूरा न बताए।
  - कोड में शुरुआत — computer-manager.js, computer-overlay.js, screen.py, hands.py
- [ ] **3.16.0**  ·  #24 Smart Task Planner, #25 Answer Verification
  - बड़े निर्देश को छोटे कामों में दिखाएँ। हर चरण का परिणाम फाइल, सूची या विश्वसनीय स्रोत से मिलाएँ।
  - पास होने की शर्त — दस में से नौ फाइलें बनी हों तो “9 पूरी, 1 बाकी” कहे। अनिश्चित तथ्य को पुष्टि न माने।
  - कोड में शुरुआत — work.py, agent_service.py, computer-manager.js
- [ ] **3.17.0**  ·  #15 Task Recovery, #45 Visual Workflow Builder
  - दोहराए जाने वाले चरण जोड़कर रखें। बीच में ऐप बंद हो तो आखिरी सफल कदम से आगे बढ़ने का विकल्प दें।
  - पास होने की शर्त — दोबारा शुरू करने पर पुरानी फाइल, संदेश या दूसरी कार्रवाई अनजाने में न दोहराई जाए।
  - कोड में शुरुआत — work.py, organization.js + new workflow state
- [ ] **3.18.0**  ·  #46 Automation Recorder
  - रिकॉर्डिंग आप शुरू और बंद करें। सिर्फ़ चुने ऐप के स्वीकृत कदम सहेजें। दोहराने से पहले सूची दिखाएँ।
  - पास होने की शर्त — पासवर्ड या निजी विंडो पर रिकॉर्डिंग रुके। बदली स्क्रीन पर पुराना क्लिक न दोहराए।
  - कोड में शुरुआत — computer-manager.js, frame-guard.js, screen.py
- [ ] **3.19.0**  ·  #54 Local AI Mode
  - हार्डवेयर के अनुसार स्थानीय मॉडल चुनें। निजी टेक्स्ट, सरल योजना और समर्थित टूल बनाना बिना क्लाउड के जाँचें।
  - पास होने की शर्त — इंटरनेट बंद रखकर एक स्थानीय काम और टूल का ड्राफ्ट बनाकर देखें। मॉडल न चले तो साफ़ वजह बताए।
  - कोड में शुरुआत — gemini-models.js, voice-beta-manager.js + new local provider adapter
- [ ] **3.20.0**  ·  #33 Offline Voice Commands, #29 Personal Voice Dictionary
  - चुनी हिंदी कमांड और नामों की निजी शब्दावली रखें। ऑफलाइन आवाज़ पहचानने और बोलने की क्षमता अलग जाँचें।
  - पास होने की शर्त — नेट बंद हो तो समर्थित कमांड चले। आवाज़ की सुविधा न मिले तो टेक्स्ट का विकल्प दें।
  - कोड में शुरुआत — ears.py, config.py, health/offline-panel.js + local speech adapter

### वॉइस और भरोसेमंद रखरखाव

- [ ] **3.21.0**  ·  #30 Smart Interruption, #34 Voice Response Control
  - “रुको”, “धीरे बोलो” और “छोटा जवाब” जैसी पसंद लागू करें। बोलना रोकने और पूरा काम रद्द करने का अंतर रखें।
  - पास होने की शर्त — नया निर्देश आते ही पुराना ऑडियो रुक जाए। केवल आवाज़ रोकने से काम दोबारा शुरू न हो।
  - कोड में शुरुआत — delivery.py, turns.py, tts_gemini.py
- [ ] **3.22.0**  ·  #9 Voice Diagnostics, #31 Noise Management
  - कॉल शुरू होने, लिखे शब्द मिलने, मॉडल के जवाब और आवाज़ बजने का समय अलग दिखाएँ। शोर कम करने का विकल्प दें।
  - पास होने की शर्त — शांत और शोर वाले नमूनों में गलत पहचान और देरी की तुलना हो। मूल ऑडियो सेव न हो।
  - कोड में शुरुआत — pipeline.py, ears.py, tts_gemini.py, health/metrics.js
- [ ] **3.23.0**  ·  #32 Conversation Continuity, #40 Multi-Device Continuity
  - चुनी चैट और प्रोजेक्ट की अधूरी बातचीत दूसरे डिवाइस पर जारी रखें। डिवाइस के अधिकार फिर जाँचें।
  - पास होने की शर्त — पुराने प्रोजेक्ट का जवाब नई चैट में न आए। फ़ोन बंद होने पर अधूरा काम स्पष्ट दिखे।
  - कोड में शुरुआत — mobile-bridge.js, flow-main.js, agent_service.py
- [ ] **3.24.0**  ·  #1 Self Diagnosis, #2 Error Analyzer
  - 1, 3 और 7 दिन की घटनाओं में कारण, संभावित वजह और अगली जाँच अलग दिखाएँ। समय स्थानीय तारीख से गिनें।
  - पास होने की शर्त — गायब दिन को शून्य न बताए। UTC की आधी रात और भारत में तारीख बदलने की जाँच पास हो।
  - कोड में शुरुआत — health/doctor.js, studio/watch.js, recovery/control.js
- [ ] **3.25.0**  ·  #7 System Health Monitor, #8 Memory Health
  - ऐप के CPU, RAM, कतार, बैकअप और मेमोरी की स्थिति दिखाएँ। निजी बातें पढ़े बिना आँकड़े दें।
  - पास होने की शर्त — रिपोर्ट खोलने पर मेमोरी में बदलाव न हो। रुकी सेवा और खराब सेवा अलग दिखें।
  - कोड में शुरुआत — health/system.js, health/metrics.js, memory/service.js
- [ ] **3.26.0**  ·  #3 AI Code Review, #4 Bug Fix Assistant
  - चुने बदलाव की समीक्षा, दोहराने वाला टेस्ट और छोटा सुधार तैयार करें। बड़े बदलाव अलग प्रोजेक्ट कॉपी में रखें।
  - पास होने की शर्त — सिर्फ़ समीक्षा से फाइल न बदले। असफल टेस्ट पर सेव बंद रहे। मुख्य ऐप अपने आप अपडेट न हो।
  - कोड में शुरुआत — studio/rules.js, studio/workshop.js, studio/controller.js

### निजी काम और छोटे ऐप

- [ ] **3.27.0**  ·  #12 Self Improvement, #23 Mistake Learning
  - फ़ीडबैक के बाद पूछें कि अगली बार क्या याद रखना है। बार-बार गलती पर छोटा सुझाव दें।
  - पास होने की शर्त — मना करने पर नई पसंद न बने। भूलने के बाद पुरानी गलती से जुड़ी निजी सामग्री वापस न आए।
  - कोड में शुरुआत — studio/routine.js, memory/selective.js
- [ ] **3.28.0**  ·  #22 Long-Term Project Memory, #28 Context Manager
  - हर प्रोजेक्ट के फैसले, अधूरे काम और चुने दस्तावेज़ का छोटा सार रखें। जवाब में सिर्फ़ ज़रूरी संदर्भ लें।
  - पास होने की शर्त — दो प्रोजेक्ट में एक जैसे नाम होने पर भी फाइल, निर्देश और मेमोरी सही प्रोजेक्ट के रहें।
  - कोड में शुरुआत — organization.js, memory/context.js, memory/search.js
- [ ] **3.29.0**  ·  #26 Personal Knowledge Base, #38 OCR Intelligence
  - आपके चुने PDF और फोटो का टेक्स्ट पहचानें। जवाब में फाइल, पेज और पढ़ने में आई दिक्कत बताएँ।
  - पास होने की शर्त — किसी पेज का टेक्स्ट साफ़ न हो तो उसे छूटा हुआ बताए। हटाई फाइल का पुराना उत्तर न लौटे।
  - कोड में शुरुआत — documents/engine.js, file-memory/service.js + OCR adapter
- [ ] **3.30.0**  ·  #35 Daily Briefing, #36 Workflow Automation
  - चुने समय पर स्थानीय नोट्स, रिमाइंडर और अधूरे काम दिखाएँ। सिर्फ़ मंज़ूर रूटीन निर्धारित समय पर चलें।
  - पास होने की शर्त — एक ही रिमाइंडर दो बार न बजे। रूटीन बंद करने पर अगला रन रुक जाए। बाहर भेजने से पहले पुष्टि लें।
  - कोड में शुरुआत — reminder-service.js, notes-tasks-store.js, studio/routine.js
- [ ] **3.31.0**  ·  #37 Smart File Organizer, #39 Screen Context Memory
  - चुने फोल्डर की प्रस्तावित सूची और खुले काम का छोटा सार दिखाएँ। स्क्रीन का संदर्भ केवल आपकी पसंद से रखें।
  - पास होने की शर्त — गलत फोल्डर पर बदलाव न हो। निजी स्क्रीन कैप्चर न हो। नाम टकराने पर दोनों फाइलें बचें।
  - कोड में शुरुआत — frame-guard.js, awareness-manager.js, documents/controller.js
- [ ] **3.32.0**  ·  #44 AI App Builder
  - सफल प्लगइन को सीमित, अलग ऐप में बदलने का विकल्प दें। पहले स्थानीय डेमो, फिर टेस्ट और पैकेज बनाएँ।
  - पास होने की शर्त — टेस्ट मशीन पर पैकेज चले। उसमें Jasmine की keys या प्रोफ़ाइल न हों। सार्वजनिक वितरण अलग निर्णय रहे।
  - कोड में शुरुआत — New app template and packaging service, Studio

