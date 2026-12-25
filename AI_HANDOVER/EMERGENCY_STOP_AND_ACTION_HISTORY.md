# Jasmine AI v3.5.0 — #20 Emergency Stop & #16 Action History Guide

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) · Project Test। Action History खोज, चुने filter की aria-pressed स्थिति, सूची और असफल load की सूचना जाँचें। Emergency Stop नहीं बदला। [ऑफ़लाइन जाँच](VERIFY.md)

**v3.12.0** · [AI Tool Builder](AI_TOOL_BUILDER.md) · हर फ़ोटो अलग चरण है। Stop की स्थिति कॉपी लिखने से पहले फिर जाँची जाती है। छूटी फ़ोटो का कारण पैनल में देखें। पहले बनी कॉपियाँ बनी रहती हैं।

> **इस गाइड की मूल रिलीज़ का रिकॉर्ड** Stage 1 Project Test व Stage 2 Installed Desktop दोनों **`v3.5.0` (`dc92b105`, `MATCH=True`)** पर लाइव हुए (recovery backup: `Previous-Updates/Local-Patches/patch-RFVVcq`)।
>
> **v3.10.0** · [Skill Builder और Smart Tool Selection](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) · हर चरण से पहले Stop और चालू टूल जाँचे जाते हैं। पुराने काम को नए revision में दोबारा चलाने की अनुमति नहीं मिलती।
>
> **v3.9.0** · [Tool Manager & Personal Plugin Store](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · Try it की कतार `enqueueJob` से चलती है। Stop, disable या बदली सूची पर पुराना काम अमान्य है। History में टूल इनपुट नहीं जाता। [लाइव रिकॉर्ड](../PROJECT_HANDOVER.md)
> **रोडमैप संदर्भ:** [AI_HANDOVER/ROADMAP/Jasmine-Developer-Guide.md](ROADMAP/Jasmine-Developer-Guide.md) · [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md)

---

## 1. क्या बनाया गया है?

### A. `#20 Emergency Stop` (`source/electron/services/actions/emergency-stop.js`)
- **एक क्लिक में सभी समर्थित चालू काम और कतार रोकें:**
  - `stopEpoch` तुरंत (synchronously) बढ़ाता है ताकि Stop के बाद कोई भी अगला कतारबद्ध चरण (next step) न चल सके।
  - सभी कतारबद्ध कामों (`queued_job`) को तुरंत रद्द करता है और समानांतर में चारों लाइव लेन रोकता है (bounded timeout के साथ):
    1. **Desktop Text Chat** (`desktopTextChat.abort()`)
    2. **Voice Live Work + सभी Python Classic Work Desks** (`voiceBetaManager.emergencyStopAll()` → `POST /beta/emergency-stop` → `pipeline.interrupt_work()` + `work.stop_all()`)
    3. **Computer Automation sidecar** (`computerManager.stop()`)
    4. **Mobile Pending Live Turn** (`mobileBridge.cancelLiveMobileTurn(...)`)
- **कहाँ से चलाएँ:** System Tray → **🛑 Emergency Stop All Work**, या **Action History & Emergency Stop** विंडो का लाल **🛑 Emergency Stop All** बटन।

### B. `#16 Action History` (`source/electron/services/actions/action-history.js`)
- `<userData>/action-history.json` में अधिकतम 150 हालिया एक्शन का छोटा, स्थानीय और **सैनिटाइज़्ड** रिकॉर्ड (OTP, पासवर्ड, API कुंजी व `C:\Users\...` पथ स्वतः `[redacted ...]` होते हैं)।
- **ईमानदार स्टेटस ट्रैकिंग:** हर काम के लिए साफ़ दिखाता है कि कौन-सा चरण **पहले ही भेजा जा चुका था (`Already Sent`)**, कौन-सा पूरा हुआ (`Completed`), और कौन-सा चलने से पहले रोक दिया गया (`Stopped / Cancelled`) — कभी झूठा दावा नहीं करता कि भेजा जा चुका काम वापस आ गया।
- **सुरक्षा:** FaceLock या Sign-out पर सभी रिकॉर्ड छिप जाते हैं (`authorized: false`)।

### C. डेस्कटॉप विंडो (`source/electron/services/actions/panel-{manager.js,preload.js,html,css,js}`)
- **कहाँ खुलेगी:** System Tray → **Action History & Emergency Stop** (`sandbox: true`, `connect-src 'none'` CSP, `textContent`-only DOM, reversible classic summary fallback)।
