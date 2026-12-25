# Jasmine AI — Mandatory AI & Owner Rules

पहले `AI_INSTRUCTIONS.md` और `PROJECT_HANDOVER.md`, फिर `AI_HANDOVER/START_HERE.md`, `AI_HANDOVER/FULL_ARCHITECTURE_AND_FUNCTIONS.md`, `AI_HANDOVER/CODE_MAP.md` और `AI_HANDOVER/VERIFY.md` पढ़ें। मालिक को सरल हिंदी या Hinglish में समझाएँ। कोड और फ़ाइल नाम English में रखें।

## 1. Mandatory 2-Stage Update Workflow (हर अपडेट का पक्का नियम)
**मालिक का निर्देश, 22 दिसंबर 2026** · रोज़ का काम केवल Stage 1 में करें। हर सफल अपडेट के बाद प्रोजेक्ट की जड़ का `Open Jasmine AI - Project Test.lnk` नवीनतम सत्यापित कॉपी खोले। अलग output कॉपी बनाने पर उसका शॉर्टकट भी मुख्य शॉर्टकट से मिलाएँ। पुराना शॉर्टकट और काम करती कॉपी सुरक्षित रखें। बिल्ड या Verify विफल हो तो मुख्य शॉर्टकट पिछली सफल कॉपी पर रखें। अगला AI काम शुरू करते समय PROJECT_HANDOVER.md में शॉर्टकट, हैश, पूरे काम और बचे काम का मिलान करे। पास हो चुके हाथ से किए टेस्ट तभी दोहराएँ जब संबंधित व्यवहार बदला हो या प्रमाण अधूरा हो। Installed Desktop को अलग स्पष्ट अनुमति के बिना कभी अपडेट न करें।

1. **Stage 1 — Project Test Copy FIRST (`Open Jasmine AI - Project Test.lnk`):**
   - कोई भी कोड/UI/Python बदलाव करने के बाद **पहले केवल प्रोजेक्ट टेस्ट कॉपी** rebuild करें (`.\Rebuild-Project-Test-App.bat`) और सभी automated tests (`node --test ...`, Python `unittest`, `python AI_HANDOVER/export_review.py`) चलाकर पास करें।
   - मालिक को `Open Jasmine AI - Project Test.lnk` पर टेस्ट करने दें।
2. **Stage 2 — Installed Desktop Copy ONLY AFTER Test Passes & Owner Approves:**
   - जब तक Project Test Copy में टेस्ट पूरा न हो जाए और मालिक साफ अनुमति न दें, तब तक `%LOCALAPPDATA%\Programs\Jasmine AI` (installed Desktop app) को **कभी सीधे update न करें**।
   - अनुमति मिलने पर ही `node installer/publish-update.mjs --no-bump --skip-asar --skip-apk` फिर `node installer/apply-local-patch.mjs` चलाएँ और दोनों `app.asar` का SHA-256 मिलाएँ।

## 2. Mandatory Auto-Sync Living Work Log & Docs Rule (मालिक के बिना कहे हर बार अनिवार्य!)
- `PROJECT_HANDOVER.md` प्रोजेक्ट का **एकमात्र लाइव स्टेटस और AI वर्क लॉग** है।
- **STOP & SYNC RULE (कोई भी AI इसे कभी न भूले — मालिक को बार-बार याद दिलाने की ज़रूरत नहीं होनी चाहिए):**
  - काम शुरू करने से पहले `PROJECT_HANDOVER.md` की ताज़ा स्थिति पढ़ें। लंबे काम में हर बड़े चरण के बाद और रुकते समय इसी लॉग में आखिरी सफल कदम, बाकी काम, मिली समस्या और अगला कदम लिखें। दोबारा शुरू करने पर फ़ाइलों और हैश से मिलान करें।
  - चाहे मालिक बोलें या न बोलें, हर छोटे-बड़े काम के अंत में `PROJECT_HANDOVER.md` तथा काम से जुड़ी सभी ज़रूरी `.md` फ़ाइलें **अपने-आप अपडेट करना अनिवार्य है** (इसके बिना टास्क अधूरा माना जाएगा)।
  - यदि किसी नए फ़ीचर/मॉड्यूल के लिए कोई समर्पित `.md` फ़ाइल मौजूद न हो, तो **नई `.md` फ़ाइल खुद बनाएँ** और उसे `README.md`, `AI_HANDOVER/CODE_MAP.md`, `AI_HANDOVER/FULL_ARCHITECTURE_AND_FUNCTIONS.md` तथा `AI_HANDOVER/export_review.py` में जोड़ें।
  - हर अपडेट के अंत में ये 5 चीज़ें `PROJECT_HANDOVER.md` में ज़रूर दर्ज करें:
    1. **क्या काम हुआ (Done)** और कौन-सी कोड + `.md` फ़ाइलें बदलीं/नई बनीं,
    2. **क्या बाकी है (Pending)**,
    3. **कोई नई समस्या/बग मिला हो (Known Issues / Problems)**,
    4. **चलाए गए टेस्ट के सटीक नतीजे** (Node / Python / Playwright / `export_review.py` / Setup preflight),
    5. **Project Test vs Installed SHA-256 स्थिति** (`MATCH=True/False`) व Cloudflare Worker / Review ZIP की ताज़ा स्थिति।

## 3. Data Safety & Engineering Discipline
- Work from current source, verify active versions/hashes from disk, and separate observed results from assumptions.
- Preserve chats, memory, projects (`schemaVersion: 1`), preferences, IPC allowlist (`preload.js`), FaceLock guards, signing backups (`Previous-Updates/`), and `tests/phase4-existing.test.cjs` sidebar hook contracts.
- Never run destructive commands or irreversible file deletions without explicit owner confirmation.
- Use synthetic fixtures for tests. Never include personal profiles, keystores, API keys, tokens, or private backups in any review ZIP or public share.
- A request for review or planning does not authorize code edits, installs, public releases, or live external actions.
