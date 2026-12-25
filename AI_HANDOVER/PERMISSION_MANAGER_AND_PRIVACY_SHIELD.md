# Jasmine AI v3.4.0 — #6 Permission Manager & #5 Privacy Shield Guide

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) · Project Test। लंबे custom marker पर भी हटाने का बटन खिड़की में होना चाहिए। policy या वास्तविक grant नहीं बदले। [ऑफ़लाइन जाँच](VERIFY.md)

**v3.14.0** · [Tool Update Assistant और Smart Rollback](TOOL_UPDATES_AND_SMART_ROLLBACK.md) · टूल अपडेट और वापसी की अलग Desktop पुष्टि चाहिए। फ़ोटो बैच का अधिकार अलग है।

**v3.13.0** · [Tool Dependency Manager और Tool Health Monitor](TOOL_DEPENDENCIES_AND_HEALTH.md) · Check sample केवल कृत्रिम फ़ोटो लेता है।

**v3.12.0** · [AI Tool Builder](AI_TOOL_BUILDER.md) · `plugins:photo` केवल अनलॉक किए Tool Manager के अपने फ़्रेम से चलता है। पैकेज की `install` मंज़ूरी एक बार की है। हर बैच के लिए नई Desktop पुष्टि और अलग `read` व `save` अनुमतियाँ लगती हैं।

> **इस गाइड की मूल रिलीज़ का रिकॉर्ड** Stage 1 Project Test व Stage 2 Installed Desktop दोनों में **`v3.4.0`** (`9dafec3f`, `MATCH=True`, `4,593` entries) लाइव।
>
> **v3.11.0** · [API Cost Manager और Smart Model Router](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) · `plugins:cost` केवल unlocked Tool Manager के मुख्य frame के लिए है। सीमा या दर बदलने से पहले native Desktop पुष्टि और नई revision चाहिए। खर्च के डेटाबेस में संदेश और कुंजी नहीं जाते।
>
> **v3.10.0** · [Skill Builder और Smart Tool Selection](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) · खोज को सेव करने का अधिकार नहीं मिलता। स्किल के लिए sandbox, native पुष्टि और उसी क्रम, कोड व revision से बँधी एक बार की `save` अनुमति चाहिए।
>
> **v3.9.0** · [Tool Manager & Personal Plugin Store](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · Store में sandbox के बाद native Desktop पुष्टि से उसी चयन और code digest के लिए एक बार का `install` grant खर्च होता है। Voice count अलग opt-in है। [लाइव रिकॉर्ड](../PROJECT_HANDOVER.md)
> **रोडमैप संदर्भ:** [AI_HANDOVER/ROADMAP/Jasmine-Developer-Guide.md](ROADMAP/Jasmine-Developer-Guide.md) · [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md)

---

## 1. क्या बनाया गया है?

### A. `#6 Permission Manager` (`source/electron/services/permissions/permission-manager.js`)
- **4 अलग, गैर-ओवरलैपिंग अनुमतियाँ:**
  1. `read` (लोकल फ़ाइलें/फ़ोल्डर पढ़ना)
  2. `save` (नई कॉपी लिखना/बदलाव सहेजना)
  3. `send_online` (Gemini API / वेब पर भेजना — `preview_if_sensitive`, `always_preview`, `allow_clean`)
  4. `install` (स्किल/प्लगइन/अपडेट लगाना — **हमेशा `always_ask` और one-time (`once`)**)
- **स्वतः रद्दीकरण (Auto-Revocation):**
  - **प्रोजेक्ट बदलते ही** (`flow-main.js` → `permissionManager.onProjectChange`) पिछले प्रोजेक्ट की सभी सक्रिय मंज़ूरियाँ तुरंत रद्द हो जाती हैं।
  - **FaceLock, OS Lock, Suspend, Sign-out या खाता बदलते ही** सभी सक्रिय मंज़ूरियाँ और निजी सत्र लॉग तुरंत साफ़ हो जाते हैं।
  - केवल डेस्कटॉप पर मालिक की स्पष्ट पुष्टि (`owner_desktop`) से ही अनुमति मिल सकती है — मोबाइल, वॉइस टेक्स्ट या मॉडल आउटपुट खुद अनुमति नहीं दे सकते।

### B. `#5 Privacy Shield` (`source/electron/services/permissions/privacy-shield.js`)
- `memory/secrets.js` के बहुभाषी (English/Hindi/Urdu/Devanagari) सीक्रेट डिटेक्टर का उपयोग करके ऑनलाइन भेजने से पहले हर संदेश, हिस्ट्री और अटैचमेंट की जाँच करता है:
  - **Auto-Redact Secrets:** OTP, पासवर्ड, API कुंजी, JWT टोकन, प्राइवेट कुंजी, कार्ड/CVV/IBAN/बैंक खाता नंबर `[redacted <kind>]` से ढक दिए जाते हैं।
  - **Host Path Redaction:** `C:\Users\...` जैसे निजी कंप्यूटर पथ स्वतः `[redacted local_path]` में बदलते हैं।
  - **Sensitive File Hard-Block:** `.env`, `.pem`, `.key`, `.p12`, `.pfx`, `.keystore`, `.dpapi`, `google_account.json` जैसी फ़ाइलें ऑनलाइन भेजे जाने से रोकी जाती हैं।
  - **Custom Private Markers:** मालिक अपने निजी शब्द/सैंपल मार्कर जोड़ सकते हैं जो कभी बाहर नहीं जाएँगे (Auto-Redact या Strict Block मोड)।
  - **Pre-Send Preview:** भेजने से पहले साफ़ हिंदी सार दिखाकर मालिक की पुष्टि लेता है — Cancel/बंद करने पर शून्य नेटवर्क कॉल होता है।

### C. डेस्कटॉप विंडो (`source/electron/services/permissions/panel-{manager.js,preload.js,html,css,js}`)
- **कहाँ खुलेगी:** System Tray → **Permissions & Privacy Shield** (`contextIsolation: true`, `sandbox: true`, `connect-src 'none'` CSP, `textContent`-only UI, reversible classic summary fallback)।
- इसमें चारों अनुमतियों की नीतियाँ, Privacy Shield स्विच, Custom Private Markers, **Offline Pre-Send Preview Inspector**, और **Active Grants / Revoke All** एक ही जगह मिलते हैं।
