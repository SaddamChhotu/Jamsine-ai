# Jasmine AI · 2-Stage Windows अपडेट गाइड

**Work25 · Stage 1** · [अलग कॉपी और तीन Python बदलाव](../output/work25-check/hash.json) मिलाएँ। root ASAR व Setup अब भी Plan25। अलग स्वीकृति के बिना Desktop न बदलें।

**Safe25 Stage 1** · मुख्य शॉर्टकट output/Safe25 पर है। root ASAR और मौजूदा Setup पुराने Plan25 हैं। अलग स्वीकृति से पहले कोई Desktop patch नहीं। भविष्य के अपडेट के समय [Safe25 स्रोत](../output/safety25/hash.json) और बाहरी Python दोनों मिलाएँ।

**25 दिसंबर · v3.20.0 स्थानीय Desktop** · [Project और Installed मिले](../output/desktop25/match.json) · [अलग Windows TEST Setup](../installer/candidates/TEST-YO89v9/Jasmine-AI-Setup-3.20.0-TEST.exe) · [manifest](../installer/candidates/TEST-YO89v9/TEST-manifest.json)। पहले से अपडेट Desktop पर Setup दोबारा चलाने की जरूरत नहीं।

**25 दिसंबर · Stage 2 सफल** · [तीनों कॉपियाँ मिलीं](../output/desktop25/match.json)। स्थानीय patch exit 0। नीचे की प्रक्रिया भविष्य के लिए है। अगली बार फिर अलग अनुमति लें।

## 25 दिसंबर · Plan25

Project Test, root ASAR और AppHash pin `05ba060a`। [रिकॉर्ड और कमांड](../AI_HANDOVER/VERIFY.md) · [अभी की Installed स्थिति](../PROJECT_HANDOVER.md)। Desktop और Start Menu Installed exe पर रहें। Project Test की जड़ वाला शॉर्टकट output/Plan25 से चलता है। पुराने अपडेट पैकेज सुरक्षित रखने के लिए अलग feed बनाकर पहले ZIP के सभी 48 paths, hashes और app.asar की जाँच करें। चालू Live बंद न करें। सामान्य Quit के बाद ही दोनों feeds में सत्यापित ZIP और फिर manifest रखें, फिर बिना --stop-app और --launch के स्थानीय patch लगाएँ। पुनर्प्राप्ति में Previous-Updates/Desktop25 के root व feed backups और वास्तविक patch का अपना transaction log देखें।

### पुराने चरणों का रिकॉर्ड

[Windows Guide · Text और Live/Voice](../AI_HANDOVER/S3_GUIDE_MODE.md) · अलग Project Test `cbe81be8`। मूल शॉर्टकट अभी `72bb677e` और Installed Desktop `963680b0` है। बोलें “सिर्फ देखो Calculator में Eight”। नई कॉपी का रास्ता `output/LiveGuide-Project-Test` है। कोई voice-direct click नहीं। असली माइक और Calculator पर दोबारा जाँच बाकी है।

इस जाँच के लिए अलग कॉपी का AppHash pin ही बदला है। पुराने चालू प्रोजेक्ट या Installed Desktop पर नया pin अकेले न लगाएँ। अगली स्वीकृत जाँच में ASAR के साथ तीन वॉइस Python फ़ाइलें और desktop_guide.py अलग मिलाएँ।

**संयुक्त पैच में जाँचें** · `offline-asr.py` अब ASAR का हिस्सा है। वैकल्पिक Python, faster-whisper, Whisper small, base व tiny, Piper और Pratham कैश अलग हैं। पैच या Review ZIP में किसी की मॉडल फ़ाइलें न जोड़ें।

**संयुक्त Desktop अपडेट अभी रुका है।** वर्तमान Project Test `72bb677e` से पहले का Desktop `963680b0` है। v3.20 के लिए केवल Setup जाँच है। पिछला v3.16 TEST पैकेज न चलाएँ। अनुमति मिलने पर उस समय की स्वीकृत Project कॉपी और पूरे पैच की जाँच करें। ASAR के बाहर v3.16 से `jasmine-voice/jasmine_voice/work.py`, `agent_service.py` और `task_plan.py` भी शामिल होने चाहिए।

**#41 Agent S3** · Project ASAR `72bb677e` और [बाहरी Python SHA-256](../output/guide-hashes.log) मिलाएँ। नया `resources/jasmine-computer/desktop_guide.py` Setup की सामान्य 24 जाँचों से अलग सत्यापित करें। runner, overlay_hud, target_guard, esc_guard और voice के agent, hands, screen भी ASAR के बाहर हैं। Desktop `963680b0` अपरिवर्तित है।

[S4 से प्रेरित ऑफलाइन तुलना](../AI_HANDOVER/ADVANCED_COMPUTER_USE.md#offline-rehearsal) में केवल test harness बदला। 3cb2aff4 का Setup pin वही है। टेस्ट या Review ZIP को Desktop पैच न मानें।

[S3 पंक्ति चयन](../AI_HANDOVER/ADVANCED_COMPUTER_USE.md#s3-row-selection-check) · केवल Project Test में। pywinauto पहले से उपलब्ध है। पुराने S3 runtime और Python फ़ाइलों की संगतता जाँचें।

**पिछला पैकेज** · [v3.16.0 टेस्ट Setup](candidates/TEST-r79AAG/Jasmine-AI-Setup-3.16.0-TEST.exe) · SHA-256 `02a028664a63fbd65ea615cef9d5c1eab743023685409591aec848821f5d9884` · [24/24 मिलान](../output/316-setup-match.log)। यह फ़ाइल स्थानीय परीक्षण के लिए बनी। इसे चलाया नहीं है।

**21 दिसंबर 2026 · Phase 3 · रिलीज़ 18** — Project Test v3.20.0 `72bb677e`। Installed Desktop v3.15.0 `963680b0`। MATCH=False अपेक्षित। संयुक्त Desktop अपडेट बाद में अलग अनुमति पर।

[S3 कर्सर और Guide Mode](../AI_HANDOVER/S3_GUIDE_MODE.md) · Setup preflight के अतिरिक्त `jasmine_overlay.py` का हैश अलग मिलाएँ। इस चरण में कोई installer तैयार या लागू नहीं हुआ।

[#33 Offline Voice Commands और #29 Personal Voice Dictionary](../AI_HANDOVER/OFFLINE_VOICE_COMMANDS.md) · चैट में **+ → Local AI → ऑफलाइन वॉइस**। पहचाने शब्द पढ़कर चलाएँ। माइक या आवाज़ उपलब्ध न हो तो टेक्स्ट इस्तेमाल करें।

[#54 Local AI Mode](../AI_HANDOVER/LOCAL_AI_MODE.md) · चैट में **+ → Local AI** खोलें। निजी टेक्स्ट इसी पैनल में लिखें। सामान्य चैट की मॉडल पसंद बनी रहती है।

[#46 Automation Recorder](../AI_HANDOVER/AUTOMATION_RECORDER.md) · चैट में **+ → Task Planner → Recorder**। Jasmine की पढ़ने की सेटिंग या समर्थित Windows विंडो का लेआउट रिकॉर्ड करें। सूची जाँचकर सेव करें और एक-एक चरण की पुष्टि करें।

[#15 Task Recovery और #45 Visual Workflow Builder](../AI_HANDOVER/TASK_RECOVERY_AND_VISUAL_WORKFLOW_BUILDER.md) · चैट चुनें → **+ → Task Planner → Workflow Builder**। अधूरे चरण पर पहले नतीजा जाँचें।

[#24 Smart Task Planner और #25 Answer Verification](../AI_HANDOVER/SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md) · Chat में **+ → Task Planner**। बिना API के स्थानीय `/plan` और `/verify`।

[Stage 1 smoke 3/3](../output/project-stage1-smoke-20261220-205305-6812/REPORT.md)। `Run-Project-4h.cmd --stage1-smoke 963680b0db54f941a9f6ce007ead499d5b2a03de8b1bb66bbce4694634c39e8d` में स्वीकृत Desktop का SHA दें। पूरा 4h रन नहीं हुआ।

[Windows Setup v3.15.0](../installer/candidates/TEST-DKje7V/Jasmine-AI-Setup-3.15.0-TEST.exe) अलग टेस्ट प्रति है। v3.20.0 में `Approved315Hash` पिछले सत्यापित Desktop को स्वीकार करता है। अनजान संस्करण अब भी अवरुद्ध हैं। अनुमति के बाद सामान्य Stage 2 क्रम में पूर्ण पैच और सभी बाहरी फ़ाइलों का मिलान करें।

**पिछली रिलीज़ · #41** — v3.15.0 Stage 2 पूरा। [v3.15.0 का मिलान](../output/315-desktop-match.log) · 46/46 पैच फ़ाइलें और [सामान्य smoke 3/3](../output/project-smoke-20261220-181609-2092/REPORT.md)। #41 के लिए दोबारा पैच न लगाएँ।

[#41 Advanced Computer Use](../AI_HANDOVER/ADVANCED_COMPUTER_USE.md) Desktop पर है। वापसी फ़ोल्डर `Previous-Updates/Local-Patches/patch-Z30SyZ`।

**पिछला मिलान** · **20 दिसंबर 2026 · इंटरफ़ेस 2F · v3.14.0** — Project Test और Installed Desktop दोनों पर `661c5230`। MATCH=True। मालिक की अनुमति से Stage 2 पूरा।

[Desktop पैच 45/45](../output/ui2f-desktop-match.log) · [सामान्य smoke 3/3](../output/project-smoke-20261220-152659-5860/REPORT.md) · [दोबारा खोलना और 44 दृश्य](../output/ui2f-desktop-reopen.log) · [तेज़ टाइपिंग 24/24](../output/ui2f-desktop-typing.log)। [फ़ाइल मिलान](../output/ui2f-hashes-final.log) के बाद `installer/jasmine-320-pins.isi` बदला। 2E Desktop की [45 फ़ाइलें](../output/ui2e-desktop-match.log) पिछले काम की हैं।

2F की वापसी के लिए `Previous-Updates/Local-Patches/patch-6GLdvK` और पिछला पैच `Previous-Updates/Interface-2F-desktop-before-4cef75ab` सुरक्षित हैं। इस रिलीज़ का पैच दोबारा न चलाएँ।

**पिछले 2D की स्थिति**

**20 दिसंबर · इंटरफ़ेस 2D · Stage 2 पूरा** — दोनों कॉपियाँ `700590e8`, MATCH=True। [मिलान](../output/desktop-2d-match.log) 45/45। [smoke](../output/project-smoke-20261220-130806-32528/REPORT.md) 3/3 पास। Recovery `Previous-Updates/Local-Patches/patch-nCZ3EX`। दोबारा patch न करें। नीचे पुराने बिल्ड का इतिहास है।

**20 दिसंबर · Stage 2 पूरा** — [इंटरफ़ेस 2B](../AI_HANDOVER/INTERFACE_AUDIT_AND_PLAN.md) v3.14.0 `38a31e72`, MATCH=True। [दोनों feeds और 45/45 पैच फ़ाइलें](../output/desktop-2b-match.log)। मालिक की अनुमति पर स्थानीय publish और apply पूरा हुआ। वापसी `Previous-Updates/Local-Patches/patch-DWiPcU`। पैच न दोहराएँ। [चार घंटे की स्क्रिप्ट](../AI_HANDOVER/PROJECT_SOAK.md) अकेले परीक्षण चलाती है। कोई पैच, बिल्ड या publish नहीं करती।

पिछला Stage 2 · 20 दिसंबर · v3.14.0 Project Test और Installed Desktop `0cd9280e` · MATCH=True। दोनों लोकल feeds में `jasmine-patch-3.14.0.zip`। 45/45 फ़ाइलें मिलीं। पुरानी कॉपी की बदली फ़ाइलें `Previous-Updates/Local-Patches/patch-tz0f9G` में हैं। मौजूदा पैच दोबारा न चलाएँ। [लाइव बिल्ड](../PROJECT_HANDOVER.md) देखें।

Stage 1 में `Verify-All-Tests.cmd --quiet` की शुरुआत साफ़ होनी चाहिए। टेस्ट के चरण 5 में packed plugin panel का अलग Electron टेस्ट भी है। Setup preflight में 4,635 archive entries और 24 program checks रखें। Windows title में `^&` रखें। [एकीकरण जाँच](../AI_HANDOVER/VERIFY.md#integration-checks-beyond-the-standard-suite) भी Node चरण में शामिल है।

यह नियम हर अपडेट पर अनिवार्य है: **पहले Project Test Copy (`Open Jasmine AI - Project Test.lnk`) में टेस्ट करें, फिर मालिक की पुष्टि के बाद ही Installed Desktop App (`%LOCALAPPDATA%\Programs\Jasmine AI`) में अपडेट लागू करें।**

---

## Stage 1 — Project Test Copy में बदलाव टेस्ट करना (हमेशा पहले यही करें)

1. [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md) में मौजूदा वर्ज़न और SHA-256 हैश देखें।
2. ट्रे से चल रहा Jasmine AI **Quit** करें (Project Test और Installed कॉपी दोनों `%APPDATA%\jasmine_ai` प्रोफ़ाइल शेयर करती हैं)।
3. सभी automated tests चलाएँ ([VERIFY.md](../AI_HANDOVER/VERIFY.md)):
   ```powershell
   node --test tests/*.test.cjs remote/*.test.cjs remote/jasmine-remote/*.test.mjs installer/test-full-320.cjs installer/incremental.test.mjs
   .\resources\voice-runtime\venv\Scripts\python.exe -B -m unittest discover -s tests -p '*_test.py'
   python AI_HANDOVER/export_review.py
   ```
4. **केवल Project Test Copy rebuild करें** (इससे Installed Desktop App बिल्कुल नहीं बदलता):
   ```powershell
   .\Rebuild-Project-Test-App.bat
   ```
5. प्रोजेक्ट फ़ोल्डर से **`Open Jasmine AI - Project Test.lnk`** खोलें और सारे बदलाव लाइव चेक करें।

---

## Stage 2 — Installed Desktop App अपडेट करना (केवल Stage 1 पास होने और मालिक की अनुमति के बाद)

1. ट्रे से Project Test / Installed Jasmine AI पूरी तरह **Quit** करें।
2. लोकल पैच पैक करें और Installed कॉपी पर लागू करें:
   ```powershell
   node installer/publish-update.mjs --no-bump --skip-asar --skip-apk
   node installer/apply-local-patch.mjs
   ```
   *(इससे `resources/app.asar`, `resources/jasmine-voice/`, `resources/jasmine-computer/`, `resources/wake_word_bg.py` और `resources/public/` सुरक्षित रूप से `%LOCALAPPDATA%\Programs\Jasmine AI\resources\` में अपडेट हो जाते हैं, तथा पुरानी Python `__pycache__` अपने आप साफ़ हो जाती है।)*
3. दोनों कॉपियों का SHA-256 मिलाएँ:
   ```powershell
   Get-FileHash resources\app.asar
   Get-FileHash "$env:LOCALAPPDATA\Programs\Jasmine AI\resources\app.asar"
   ```
4. [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md) में नए हैश, टेस्ट नतीजे और तारीख अपडेट करें।
5. **मोबाइल PWA अपडेट:** Browser PWA (`source/electron/pwa/`) सीधे लैपटॉप से सर्व होता है — `sw.js` वर्ज़न बढ़ाने के बाद फ़ोन पर पेज हार्ड-रीलोड करें (अब Android APK बनाने की ज़रूरत नहीं है)। यदि `remote/jasmine-remote/worker.mjs` बदला हो तो `wrangler deploy -c remote/jasmine-remote/wrangler.jsonc --keep-vars` चलाएँ।

---

## Full Windows Installer (`.exe`) और वापसी (Rollback)

- `installer/jasmine-320-pins.isi` में स्वीकृत पुराने आधार, नया लक्ष्य, EXE, APK और एंट्री गिनती रहती है। नए बिल्ड पर स्रोत, ASAR payload और unpacked फ़ाइलें स्वतंत्र रूप से मिलाकर ही नया AppHash दर्ज करें। CLI और IDE एक ही सूची पढ़ते हैं। `node installer/build-full-320.cjs --check` पास होना ज़रूरी है। यह आदेश Setup फ़ाइल नहीं बनाता।
- `Verify-All-Tests.cmd --quiet` में सभी छह स्वचालित जाँचें हैं। मौजूदा नतीजे [लाइव लॉग](../PROJECT_HANDOVER.md) में हैं। पाँचवें चरण में Chrome पर दस्तावेज़ और मोबाइल की जाँच होती है। `tests/mobile_notices_ui.py` के लिए Playwright में `route_web_socket` उपलब्ध होना चाहिए।
- केवल अधिकृत Stage 2 में `patch-transaction.cjs` पहले जगह और SHA जाँचता है। बदली मूल फ़ाइलें व journal निजी `Previous-Updates/Local-Patches/` में रखता है। कॉपी या हैश की त्रुटि पर पुरानी फ़ाइलें लौटाता है। बिजली जाने या अधूरी वापसी पर journal के साथ मूल फ़ाइलों की जाँच करें। बिना जाँच दोबारा अपडेट न करें।
- मैनुअल निजी ZIP में प्रोफ़ाइल के अलावा अलग फ़ाइल मेमोरी व Documents की उपलब्ध पहचान फ़ाइलें हैं। उसकी [जाँच और सीमाएँ](../AI_HANDOVER/VERIFY.md) देखें।
- अलग टेस्ट Setup `.exe` बनाने के लिए `node installer/build-full-320.cjs --check` के बाद `Build-Desktop-Setup.cmd` चलाएँ (पहले अलग टेस्ट वातावरण में जाँचें)।
- 3.1.29 प्रोग्राम बैकअप और निजी प्रोफ़ाइल ZIP के पथ [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md) के सेक्शन 6 में दर्ज हैं। वापसी से पहले हमेशा मौजूदा `%APPDATA%\jasmine_ai` का नया बैकअप लें।
