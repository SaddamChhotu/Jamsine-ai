# Jasmine AI v3.6.0 — #51 Preview Mode & #17 Universal Undo Guide

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) · Project Test। लंबा target अब पंक्ति में टूटता है। Refresh विफल होने पर फिर कोशिश का संदेश दिखता है। किसी वास्तविक फ़ाइल को लागू या undo नहीं किया। [ऑफ़लाइन जाँच](VERIFY.md)

**v3.12.0** · [AI Tool Builder](AI_TOOL_BUILDER.md) · नमूने और असली बैच की पुष्टि अलग हैं। मौजूदा फ़ाइलें नहीं बदली जातीं। कॉपी का स्वचालित Undo नहीं है। टूल हटाने पर भी कॉपियाँ बनी रहती हैं।

> **इस गाइड की मूल रिलीज़ का रिकॉर्ड** Stage 1 व Stage 2 Installed Desktop दोनों **`v3.6.0` (`de9c8654`, `MATCH=True`, backup `patch-qEdwJo`)** पर लाइव हुए।
>
> **v3.10.0** · [Skill Builder और Smart Tool Selection](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) · प्रीव्यू हर चरण का नमूना नतीजा दिखाता है। My tools से स्किल अलग हटाई जा सकती है। मूल टूल बने रहते हैं। इसे सामान्य Undo में दर्ज नहीं किया जाता।
>
> **v3.9.0** · [Tool Manager & Personal Plugin Store](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · Store में जोड़ने और हटाने से पहले असर दिखता है। Plugin को दोबारा जोड़ें और हटाई Skill को Recycle Bin से वापस लाएँ। Universal Undo की नई गारंटी नहीं है। [लाइव रिकॉर्ड](../PROJECT_HANDOVER.md)
> **रोडमैप संदर्भ:** [AI_HANDOVER/ROADMAP/Jasmine-Developer-Guide.md](ROADMAP/Jasmine-Developer-Guide.md) · [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md)

---

## 1. क्या बनाया गया है?

### A. `#51 Preview Mode` (`source/electron/services/preview/preview-service.js`)
- **पहले देखें, फिर बदलें:** किसी भी समर्थित बदलाव या बाहरी/अपरिवर्तनीय काम से पहले संरचित व सैनिटाइज़्ड प्रीव्यू दिखाता है:
  - प्रभावित फ़ाइलें / लक्ष्य (`displayTarget` — निजी होस्ट पथ और सीक्रेट्स स्वतः `[redacted]` रहते हैं)
  - गंतव्य (`destination` — लोकल फ़ोल्डर या क्लाउड सेवा)
  - असर (`impactHi` / `impactEn`) और टेक्स्ट बदलाव में संक्षिप्त लाइन-डिफ़ (`+N / -M lines`)
  - **ईमानदार वर्गीकरण (`reversible` बनाम `irreversible`):** ऑनलाइन डेटा भेजने (`send_online`), स्थायी डिलीट या बाहरी कमांड से पहले **स्पष्ट चेतावनी** (`irreversibleWarningHi`) देता है और `ackIrreversible: true` के बिना मंज़ूरी नहीं देता।
- `<userData>/preview-history.json` में हालिया 80 प्रीव्यू सैनिटाइज़्ड रूप में सहेजे जाते हैं।

### B. `#17 Universal Undo` (`source/electron/services/preview/undo-service.js`)
- **केवल पलटने योग्य (Reversible) कामों के लिए ही Undo:**
  - `file_modify` (सत्यापित `before` बैकअप + `beforeSha256` + `afterSha256`) और `file_create` / `document_export` (सत्यापित `afterSha256`) के लिए ही `canUndo: true` देता है।
  - अपरिवर्तनीय कामों (`send_online`, `permanent_delete`, `shell_exec`) को ईमानदारी से `reversible: false, canUndo: false` दिखाता है — कभी झूठा Undo नहीं देता।
- **बाद में किए गए आपके एडिट की 100% सुरक्षा (`edited_after_change`):**
  - Undo करने से ठीक पहले लक्ष्य फ़ाइल का लाइव SHA-256 जाँचा जाता है।
  - यदि Jasmine के बदलाव के बाद आपने (या किसी अन्य ऐप ने) उस फ़ाइल में नया एडिट किया है (`liveSha256 !== afterSha256`), तो **Undo स्वतः रुक जाता है** और आपकी नई फ़ाइल बिल्कुल सुरक्षित रहती है।
- **सुरक्षा जाँचें:** Symlink अवरुद्ध, बैकअप टैम्परिंग पर SHA-256 अस्वीकृति, और FaceLock / Sign-out पर सभी रिकॉर्ड छिप जाते हैं (`authorized: false`)।

### C. मौजूदा मॉड्यूल और Tray विंडो एकीकरण
- **Jasmine Studio (`studio/workshop.js`, `studio/ui.js`, `studio/controller.js`):** लोकल प्रीव्यू में `destination` व `reversibility` जुड़ता है, Gemini को भेजने से पहले अपरिवर्तनीय चेतावनी दिखती है, और Save होने पर सत्यापित बैकअप स्वतः `UniversalUndo` में दर्ज होता है।
- **Document Tools (`documents/controller.js`):** नई कॉपी सेव (`flag: 'wx'`) होने पर Preview व `UniversalUndo` (`file_create`) में स्वतः दर्ज होती है (अछूती कॉपी 1-क्लिक में हट सकती है, पर बाद में एडिट की गई कॉपी सुरक्षित रहती है)।
- **Isolated Tray विंडो (`source/electron/services/preview/panel-{manager.js,preload.js,html,css,js}`):**
  - **कहाँ खुलेगी:** System Tray → **Preview Mode & Universal Undo** (`sandbox: true`, `connect-src 'none'` CSP, `textContent`-only DOM, reversible **Classic Summary** fallback)।
- **Live Capability Registry (`capabilities/registry.js`):** `builtin:preview_undo` जुड़ा; चैट में `"Universal Undo dikhao"` या `"Preview Mode status"` पूछने पर बिना क्लाउड कॉल के स्थानीय जवाब मिलता है।
