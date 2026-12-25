# Jasmine AI — Skydive 2.0 (`AI Multi-Step Drive` · `Floating Bar Ctrl+Shift+Space` · `Fast-Path` · `Guide` · `Voice Bridge`)

> **स्थिति:** Stage 1 Project Test (`v3.20.0` · `3e86b2f3`) में सक्रिय और 6/6 सत्यापित। Installed Desktop (`05ba060a`) मालिक की अलग अनुमति तक अपरिवर्तित है।
> **संबंधित दस्तावेज़:** [ADVANCED_COMPUTER_USE.md](ADVANCED_COMPUTER_USE.md) · [S3_GUIDE_MODE.md](S3_GUIDE_MODE.md) · [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md)

---

## 1. Skydive 2.0 में क्या-क्या तैयार है?

### 0. 🚀 Skydive 2.0 AI Multi-Step Drive (`skydive_drive.py` + `drive-manager.js`) + ✨ Floating Bar (`Ctrl+Shift+Space`)
- **आपका चुना हुआ मॉडल + भविष्य में 100% Local (बिना API):** डिफ़ॉल्ट रूप से Jasmine में आपका चुना हुआ मॉडल (`getSelectedGeminiModel`) इस्तेमाल करता है, और 1-क्लिक में किसी भी लोकल OpenAI-compatible Vision मॉडल (Ollama / LM Studio `http://127.0.0.1:11434/v1` जैसे `qwen2.5vl:7b`) पर स्विच हो सकता है।
- **Single-Call Hybrid Vision + Windows UIA Tree:** हर कदम पर स्क्रीनशॉट (`screen_redactor.py` साइड-बाय-साइड ब्लैकआउट के साथ) + सक्रिय विंडो के असली UIA बटन/इनपुट निर्देशांक एक ही कॉल में भेजता है — तेज़ Cross-App मल्टी-स्टेप ऑटोमेशन (Chrome, Excel, Word, Explorer, Notepad आदि) + विज़ुअल सेल्फ़-करेक्शन।
- **Smart Gate (ChatGPT Skydive जैसा):** सामान्य क्लिक/टाइपिंग बिना तंग किए लगातार चलते हैं; **सिर्फ़ पेमेंट/UPI/Checkout, स्थायी Delete, Email/Message Send या Password/OTP** पर ऑटो-पॉज़ होकर पुष्टि माँगता है।
- **Live Mid-Task Steering + 50ms Takeover:** काम चलते हुए नया निर्देश लिखकर/बोलकर तुरंत दिशा बदलें; `Esc` दबाते ही या माउस हिलाते ही 50ms में रुकता है (`overlay_hud.py` पॉइंटर, ऑरा और क्लिक रिपल के साथ)।
- **Unified Spotlight Pill (`Ctrl+Shift+Space`):** `source/electron/services/skydive/floating-bar-*` अब बिना किसी काले फ़्रेम या अतिरिक्त पंक्तियों के एक पतले single-line Spotlight पिल की तरह खुलता है — Enter दबाते ही यह खुद छिप जाता है ताकि स्क्रीन पर केवल ऊपर वाला `Jasmine Agent` HUD (`overlay_hud.py`) दिखे।
- **Zero JSON Truncation Crash & Fast Speed:** `skydive_drive.py` अब `max_tokens=2048`, `response_format={"type":"json_object"}`, `reasoning_effort="minimal"` (लोकल मॉडल फ़ॉलबैक सहित), और malformed JSON पर ऑटो 1-retry का उपयोग करता है।

### A. Side-by-Side Sensitive Window Blackout & Fast OCR Cache (`resources/jasmine-computer/screen_redactor.py` + `runner.py`)
- **Pre-API Blackout Mask:** अगर Password Manager (1Password, KeePassXC, Bitwarden आदि), Incognito/InPrivate ब्राउज़र, Windows Security, Credential Manager या OTP/PIN विंडो स्क्रीन पर side-by-side खुली हो, तो `runner.py` विज़न मॉडल को भेजी जाने वाली `model_shot` कॉपी पर उस हिस्से को काला मास्क कर देता है। मूल `shot` नहीं बदलता, इसलिए `target_guard.evidence` और `ImageChops` जाँच 100% सुरक्षित रहती हैं।
- **Fast OCR Hash Cache (`OcrHashCache`):** 4-entry `SHA-256` कैश एक ही स्क्रीनशॉट पर Tesseract OCR को तुरंत री-यूज़ करता है और 1 पिक्सेल बदलते ही ताज़ा OCR चलाता है।

### B. Sub-50ms Local Fast-Path (`source/electron/services/skydive/fast-path.js`)
- **₹0 API और <50ms स्पीड (बिना किसी बाहरी `.exe` या `cmd /c` के):**
  - 9 रोज़मर्रा के Windows ऐप्स सीधे खोलता है: `Calculator`, `Notepad`, `Chrome`, `Edge`, `VS Code`, `Word`, `Excel`, `Paint`, `Settings`।
  - **कोई भी वैध `http://` या `https://` वेबसाइट/डोमेन** (जैसे `drfone.wondershare.net`, `youtube.com`, `canva.com`) और सीधी **YouTube / Google सर्च** बिना वेबसाइट रिस्ट्रिक्शन के खोलता है।
  - केवल ख़तरनाक नॉन-वेब स्कीम (`file:`, `javascript:`, `data:`, `cmd:`) को रोकता है।

### C. 4-Mode Skydive Companion पैनल (`source/electron/services/skydive/`)
- **कहाँ खुलेगा:** System Tray → **Skydive Companion (Guide & Control)** (isolated window: `sandbox: true`, `connect-src 'none'` CSP, `textContent`-only DOM, FaceLock/Sign-out पर स्वतः छिपता है, reversible **Classic Summary** fallback)।
- **4 साफ़ मोड:**
  1. **⚡ Fast-Path (`<50ms`):** टेक्स्ट बॉक्स या 1-क्लिक चिप्स से कोई भी ऐप/वेबसाइट तुरंत खोलें।
  2. **🧪 Dry-Run (`0 Click`):** कोई भी काम लिखकर पहले उसका पूरा प्लान, रूट (`Fast-Path` / `Guide` / `Agent S3`), और संवेदनशील चेतावनी देखें — बिना क्लिक या लॉन्च किए।
  3. **👆 Guide Mode (`No Click`):** 9 OS-`.exe`-सत्यापित ऐप्स या किसी भी सटीक विंडो पर 5 सेकंड तक click-through तीर व घेरा दिखाएँ।
  4. **✅ Confirm 1-Click:** हर बार ताज़ा नेटिव पुष्टि संवाद (`Cancel` बनाम `Click Once`), ताज़ा `emergencyStop.stopEpoch`, और `target_guard.RowProof` के साथ केवल एकल सत्यापित बटन क्लिक।
- **🛑 STOP ALL:** एक क्लिक में Guide Mode, Computer Manager और Emergency Stop सभी रोक देता है।

### D. Live Voice Engine ↔ Skydive Bridge + Per-Panel IPC Security Guard (`fdad40f4`)
- **Per-Panel IPC Origin Guard (`source/electron/services/ipc-panel-guard.js` + `main.js`):** Skydive Companion (`skydive:*`) तथा अन्य 7 अलग Tray पैनलों (`plugins`, `capabilities`, `permissions`, `actions`, `preview`, `sandbox`, `updater`) के लिए सख़्त per-panel `channel + file://` अनुमति — क्रॉस-पैनल और बाहरी कॉल पूरी तरह ब्लॉक।
- **Voice Beta & Classic Live Voice Bridge (`voice-beta-manager.js`, `main.js`, `jasmine_voice/config.py`):**
  - **Voice Beta (`ToolBridge` → `plugins:voice`):** `jplugin_skydive_fast_path` (कोई भी Windows ऐप / वेबसाइट / YouTube-Google सर्च `<50ms` में), `jplugin_skydive_dry_run` (बिना क्लिक प्लान प्रीव्यू), और `jplugin_skydive_control` (`open` / `status` / `stop`)।
  - **Classic Gemini Live (`workTask`):** सत्यापित मालिक की आवाज़ पर Fast-Path कमांड सीधे `<50ms` में चलकर `started` + `done (completed)` रिपोर्ट देते हैं।
  - बिना Desktop पुष्टि के कभी भी चुपचाप क्लिक नहीं होता।

### E. Live Capability Registry व स्वचालित टेस्ट
- [registry.js](../source/electron/services/capabilities/registry.js): `builtin:skydive_companion` जुड़ा; चैट में `"Skydive status batao"` पूछने पर बिना क्लाउड कॉल के स्थानीय स्थिति मिलती है।
- **स्वचालित टेस्ट:**
  - [tests/skydive-companion.test.cjs](../tests/skydive-companion.test.cjs) (`SK01–SK16` — 16/16 PASS)
  - [tests/skydive_drive_test.py](../tests/skydive_drive_test.py) (7/7 PASS)
  - [tests/screen_redactor_test.py](../tests/screen_redactor_test.py) (5/5 PASS)
  - [tests/desktop_guide_test.py](../tests/desktop_guide_test.py) (20/20 PASS)

---

## 2. अगला नियोजित चरण (Owner Approved Next Phase)
- **Jasmine Local MCP Bridge:** Stage 1 (`34ba81ad`) के लाइव टेस्ट के बाद Antigravity / Codex के लिए Jasmine का अपना सुरक्षित लोकल MCP ब्रिज (बिना किसी 3rd-party `.exe` के) अलग चरण में बनाया जाएगा।
