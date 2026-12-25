# Jasmine AI — Mandatory AI Working Instructions (`AI_INSTRUCTIONS.md`)

**22 दिसंबर 2026 से जारी मालिक का निर्देश** · “आगे बढ़ें” या “अपडेट करें” का दायरा Project Test है। Installed Desktop, उसका आइकन और सक्रिय Live अछूते रखें। प्रोजेक्ट की जड़ वाले `Open Jasmine AI - Project Test.lnk` को आखिरी सफल Stage 1 से जोड़ें। अलग कॉपी पर काम हो तो Verify के बाद ही उसकी जाँची हुई .lnk मुख्य स्थान पर रखें। TargetPath, Arguments, WorkingDirectory, ASAR और बाहरी Python का मिलान करें। PROJECT_HANDOVER.md में हर पड़ाव पर बदली फाइलें, टेस्ट, शेष काम, असफलताएँ और वापसी का रास्ता लिखें। एक ही सफल मैनुअल जाँच को बिना कारण न दोहराएँ।

> **यह फ़ाइल हर AI (Antigravity, Claude, ChatGPT, Codex, Gemini आदि) के लिए अनिवार्य नियम-पुस्तिका है।**
> कोई भी काम शुरू करने से पहले इस फ़ाइल के साथ `AGENTS.md` और `PROJECT_HANDOVER.md` पढ़ना अनिवार्य है।

---

## नियम 1 — काम शुरू करने से पहले (Before Starting Any Work)

1. सबसे पहले ये 3 फ़ाइलें पढ़ें:
   - `PROJECT_HANDOVER.md` (ताज़ा स्टेटस, क्या हुआ, क्या बाकी, खुले बग, SHA-256 हैश)
   - `AI_HANDOVER/FULL_ARCHITECTURE_AND_FUNCTIONS.md` (हर फ़ोल्डर, फ़ाइल और फ़ंक्शन का मैप)
   - `AI_HANDOVER/VERIFY.md` (टेस्ट कमांड और 19 जाँच नियम)
2. मालिक से सरल **हिंदी या Hinglish** में बात करें (कोड और फ़ाइल नाम English में रखें)।
3. यदि मालिक सिर्फ **जाँच / चेक / प्लान** माँगें, तो कोड एडिट, बिल्ड या इंस्टॉल **न करें**।

---

## नियम 2 — हर काम के बाद ज़रूरी `.md` फ़ाइलें अपने-आप अपडेट करना अनिवार्य (ZERO-REMINDER AUTO-SYNC RULE)

> **⚠️ सभी AI के लिए पक्का आदेश:** मालिक को हर बार बोलने की ज़रूरत न पड़े कि `.md` फ़ाइल अपडेट करो। **चाहे मालिक ने कहा हो या नहीं, कोई भी छोटा-बड़ा कोड/UI/टेस्ट/डिप्लॉय बदलाव करने के बाद संबंधित `.md` फ़ाइलों को अपडेट किए बिना काम पूरा (DONE) नहीं माना जाएगा।**

| आपने क्या काम किया? | कौन-सी `.md` फ़ाइलें ज़रूर अपडेट करनी हैं? |
|---|---|
| **कोई भी काम / बग-फ़िक्स / नया फ़ीचर / टेस्ट** | **`PROJECT_HANDOVER.md`** *(हर बार अनिवार्य)* — Done, Pending, Known Issues/Problems, बदली हुई फ़ाइलें, टेस्ट के सटीक नतीजे और Project Test vs Installed SHA-256 लिखें। |
| नया फ़ोल्डर, नई सर्विस, नया IPC चैनल या मुख्य फ़ंक्शन | `AI_HANDOVER/FULL_ARCHITECTURE_AND_FUNCTIONS.md` और `AI_HANDOVER/CODE_MAP.md` |
| चैट सेशन, प्री-सेंड कॉन्टेक्स्ट या “हम कहाँ रुके थे?” फ़ीचर | `AI_HANDOVER/CHAT_SESSION_PERSISTENCE_PLAN.md` और `AI_HANDOVER/CHAT_CONTINUITY_FEATURES.md` |
| Voice Engine, Wake Word, SpeakerID, Computer Control या Awareness | `AI_HANDOVER/VOICE_AND_COMPUTER_ENGINE.md` |
| Mobile PWA (`source/electron/pwa/`), `mobile-bridge.js` या Cloudflare Worker | `mobile/README.md`, `mobile/MOBILE_ARCHITECTURE_AND_API.md`, `remote/jasmine-remote/README.md` |
| नए टेस्ट, बिल्ड स्क्रिप्ट या अपडेट प्रक्रिया | `AI_HANDOVER/VERIFY.md` और `installer/UPDATE-GUIDE.md` |
| रूट फ़ोल्डर के शॉर्टकट, `.bat`/`.cmd` या मुख्य नेविगेशन | `README.md` और `AI_HANDOVER/START_HERE.md` |
| **यदि नए फ़ीचर / मॉड्यूल की कोई `.md` फ़ाइल मौजूद न हो** | **नई समर्पित `.md` फ़ाइल खुद बनाएँ** (जैसे `AI_HANDOVER/<FEATURE_NAME>.md` या `<folder>/README.md`), उसका लिंक `README.md`, `PROJECT_HANDOVER.md`, `CODE_MAP.md`, `FULL_ARCHITECTURE_AND_FUNCTIONS.md` में जोड़ें और `AI_HANDOVER/export_review.py` की फ़ाइल सूची में शामिल करें। अंत में `python AI_HANDOVER/export_review.py` चलाकर 0-leak सत्यापित करें। |

---

## नियम 3 — Desktop Installed App अपडेट से पहले मालिक की अनुमति अनिवार्य (Strict 2-Stage Rule)

### Stage 1 — पहले केवल Project Test Copy (`Open Jasmine AI - Project Test.lnk`)
- कोड बदलाव के बाद सभी automated tests चलाएँ:
  - `node --test tests/*.test.cjs remote/*.test.cjs remote/jasmine-remote/*.test.mjs installer/test-full-320.cjs installer/incremental.test.mjs`
  - `.\resources\voice-runtime\venv\Scripts\python.exe -B -m unittest discover -s tests -p '*_test.py'`
  - `python AI_HANDOVER/export_review.py`
- इसके बाद **केवल प्रोजेक्ट टेस्ट कॉपी** rebuild करें:
  ```powershell
  .\Rebuild-Project-Test-App.bat
  ```
- मालिक को बताएँ कि वे ट्रे से पुराना ऐप Quit करके **`Open Jasmine AI - Project Test.lnk`** पर लाइव टेस्ट कर लें।

### Stage 2 — Installed Desktop App (`%LOCALAPPDATA%\Programs\Jasmine AI`)
- **🛑 STOP RULE:** जब तक Project Test Copy में टेस्ट पूरा न हो जाए **और मालिक खुद साफ अनुमति ("installed desktop में update कर दो") न दें**, तब तक Installed Desktop App को **कभी अपडेट न करें**।
- मालिक की अनुमति मिलने पर ही चलाएँ:
  ```powershell
  node installer/publish-update.mjs --no-bump --skip-asar --skip-apk
  node installer/apply-local-patch.mjs
  ```
- अपडेट के बाद Project और Installed दोनों `resources/app.asar` (तथा बदली Python फ़ाइलों) का **SHA-256 मैच** वेरिफ़ाई करके `PROJECT_HANDOVER.md` में दर्ज करें।

---

## नियम 4 — सुरक्षा, डेटा बचाव और कोड कॉन्ट्रैक्ट (Zero-Regression Rules)

1. **बिना मालिक की स्पष्ट अनुमति कोई भी फ़ाइल/फ़ोल्डर permanently delete न करें।**
2. **इन निजी बैकअप और टेस्ट फ़िक्सचर को कभी न हटाएँ / न शेयर करें:**
   - `%APPDATA%\jasmine_ai\` (यूज़र की लाइव चैट, प्रोजेक्ट्स, मेमोरी, सेटिंग्स)
   - `Previous-Updates/Recovery/` (`Installed-3.1.29`, `private-profile-before-320.zip`, `Jasmine-320-Recovery/*.dpapi`)
   - `Previous-Updates/Legacy-Android-Signing/` (release keystore)
   - `installer/bundle-320/`, `installer/prepared/app.asar`, `protected-upgrades/`, `resources/mobile/jasmine-mobile.apk`
3. **तकनीकी कॉन्ट्रैक्ट न तोड़ें:**
   - `source/electron/services/organization.js` में `schemaVersion: 1` हमेशा बनाए रखें।
   - `source/dist/sidebar.js` में `useState` slots `0..11` का क्रम न बदलें (`tests/phase4-existing.test.cjs`)।
   - हर नए IPC चैनल को `source/electron/preload.js` (`INVOKE_CHANNELS`) और FaceLock गार्ड में जोड़ें।
   - कोई भी API key, token, keystore या निजी प्रोफ़ाइल किसी `.md` फ़ाइल या review ZIP में न लिखें।

---

## नियम 5 — हर सेशन के अंत की चेकलिस्ट (Mandatory Handoff Checklist)

अलग-अलग AI के बीच काम जारी रखने के लिए `PROJECT_HANDOVER.md` ही लाइव लॉग है। लंबे काम में हर बड़े चरण के बाद और रुकते समय तारीख़, आखिरी सफल जाँच, बदली फ़ाइलें, असफल या अधूरा कदम, अनुमति की स्थिति और अगला कदम दर्ज करें। दोबारा शुरू करने पर डिस्क, टेस्ट लॉग, वर्ज़न और हैश जाँचें। पूरा हो चुका इंस्टॉल दोबारा न चलाएँ। काम पूरा होने पर इसी प्रविष्टि और संबंधित गाइडों को अंतिम नतीजों से अपडेट करें।

काम समाप्त करते समय मालिक को साफ़-साफ़ बताएँ और `PROJECT_HANDOVER.md` में दर्ज करें:
- [ ] **क्या काम हुआ (Done)** और कौन-सी कोड + `.md` फ़ाइलें बदलीं / नई बनीं
- [ ] **क्या बाकी है (Pending)**
- [ ] **कोई नया बग या समस्या दिखी हो (Known Issues)**
- [ ] **चलाए गए टेस्ट के असली नतीजे** (pass / fail / skipped)
- [ ] **बिल्ड स्थिति:** अभी सिर्फ **Project Test Copy** अपडेट हुई है या अनुमति के बाद **Installed Desktop App** भी अपडेट हो गया (दोनों के SHA-256 सहित)
