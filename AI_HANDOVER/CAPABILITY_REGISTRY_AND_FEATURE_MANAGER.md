# Jasmine AI — #53 Live Capability Registry & #13 Feature Manager Guide

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) · Project Test। सुविधा खोज और filter को keyboard से चलाएँ। खाली सूची व Refresh त्रुटि में भी स्थिति पढ़ी जा सके। Registry नहीं बदली। [ऑफ़लाइन जाँच](VERIFY.md)

[S2 सुधार](AUDIT_FIXES.md#stability-20261219) · `c84ebc5d` पर फ़ोटो runtime या आवश्यक सूची अनुपलब्ध होने पर AI Tool Builder कारण सहित unavailable दिखता है। पढ़ने योग्य सूची में प्रीसेट बंद करना और हटाना संभव है।

**v3.12.0** · [AI Tool Builder](AI_TOOL_BUILDER.md) · Desktop में `builtin:photo_builder` और सेव किए प्रीसेट की स्थिति देखें। फ़ोटो टूल को `read` और `save` चाहिए।

> **इस गाइड की मूल रिलीज़ का रिकॉर्ड** Stage 1 Project Test व Stage 2 Installed Desktop दोनों में **`v3.3.0`** (`aedf7a85`, `MATCH=True`, `4,586` entries) लाइव।
>
> **v3.11.0** · [API Cost Manager और Smart Model Router](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) · Desktop की `builtin:api_cost` एंट्री पैनल और स्थानीय डेटाबेस की उपलब्धता बताती है। राशि और सीमा केवल अधिकृत Desktop पर `/cost` या पैनल में देखें।
>
> **v3.10.0** · [Skill Builder और Smart Tool Selection](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) · Desktop की `builtin:skill_builder` एंट्री और `plugin:<id>` वाली सेव स्किल की उपलब्धता `pluginsSnap` से आती है। किसी ज़रूरी टूल के बंद होने पर स्किल उपलब्ध नहीं रहती।
>
> **v3.9.0** · [Tool Manager & Personal Plugin Store](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · Desktop पर `builtin:plugin_store` और `plugin:<id>` दिखते हैं। `Plugins dikhao` स्थानीय जवाब देता है। Voice और Mobile की सूची में निजी plugin labels नहीं जाते। [लाइव रिकॉर्ड](../PROJECT_HANDOVER.md)
> **मूल रोडमैप संदर्भ:** [AI_HANDOVER/ROADMAP/Jasmine-v3.3.0-Antigravity-Neon.md](ROADMAP/Jasmine-v3.3.0-Antigravity-Neon.md) · [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md)

---

## 1. क्या बनाया गया है?

### A. `#53 Live Capability Registry` (`source/electron/services/capabilities/registry.js`)
- **एक ही होस्ट-आधारित, शुद्ध Read-Only लाइव स्रोत:** तीन स्रोतों को जोड़ता है — (1) बिल्ट-इन क्षमताएँ (Voice Engine, Desktop Silent Chat & Uploads, Screen Control, Memory, Mobile Bridge, Document Tools, Jasmine Studio, System Health & Backup, Custom Skills Engine), (2) वर्तमान सत्र में पंजीकृत टूल (डिवाइस के अनुसार फ़िल्टर), और (3) इंस्टॉल की गई कस्टम स्किल्स (`SkillsLibrary.snapshotReadOnly()` से)।
- **Zero Side-Effects Guarantee:** स्थिति पढ़ने पर कोई फ़ोल्डर नहीं बनता, कोई माइग्रेशन नहीं चलता, कोई क्लाउड कॉल नहीं होता, कोई माइक/स्क्रीन कैप्चर नहीं होता और कोई स्किल नहीं चलती।
- **गोपनीयता व स्टेल-गार्ड:** `SKILL.md` का मुख्य पाठ, API कुंजियाँ, फ़ाइल पथ और निजी निशान प्रोजेक्शन व वॉइस सारांश से बाहर रखे जाते हैं। लॉक, साइन-आउट, खाता बदलने या सस्पेंड होने पर पुरानी पीढ़ी (`generation`) के देर से आए जवाब तुरंत खारिज हो जाते हैं।
- **स्थानीय हिंदी/Hinglish/English उत्तर (Zero Cloud Cost):** `desktop-text-chat.js` और `mobile-bridge.js` में *"Jasmine, tum abhi kya kar sakti ho?"*, *"Kaun kaun si skills band hain?"*, *"Mobile Bridge चालू है?"*, *"क्या तुम स्क्रीन देख सकती हो?"*, *"Memory ka status batao"*, *"Jasmine ka version kya hai?"* जैसे शुद्ध read-only सवालों का सटीक स्थानीय जवाब मिलता है — जबकि *"मेरी बात याद रखो"*, *"बंद मत करो"*, *"रुको"*, *"stop"* और सामान्य चैट पूरी तरह अपरिवर्तित रहते हैं।

### B. `#13 Feature Manager` (`source/electron/services/capabilities/feature-manager.js`, `panel-preload.js`, `panel.html/css/js`)
- **कहाँ खुलेगा:** Windows System Tray → **Jasmine Features & Status** (डेस्कटॉप, अनलॉक्ड व साइन-इन होने पर)।
- **सुरक्षित आइसोलेटेड विंडो:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `connect-src 'none'` CSP, `textContent`-only रेंडरिंग (शून्य `innerHTML`), और trusted `sender` + `mainFrame` जाँच।
- **सीमित डेस्कटॉप स्विच:** केवल योग्य कस्टम स्किल्स के लिए strict-boolean स्विच (`SkillsLibrary.setEnabled()` को सीधे उपयोग करके — कोई दूसरा settings store नहीं, कोई “enable everything” बटन नहीं)। सुरक्षा, मेमोरी गोपनीयता, माइक, स्क्रीन, बैकअप व मोबाइल पेयरिंग यहाँ read-only हैं।
- **लाइव वॉइस रिवोकेशन (`POST /beta/skills-sync`):** किसी स्किल को बंद करते ही `agent.py` (`AgentBrain._review` + `update_allowed_skills`), `pipeline.py` व `work.py` चलती हुई वॉइस कॉल और कतारबद्ध काम में उसे तुरंत रोक देते हैं (कॉल काटे बिना); और नई स्किल चालू करने पर ईमानदारी से वॉइस रीकनेक्ट की सूचना देते हैं।
- **रिवर्सिबल फ़ीचर फ़्लैग (Fallback):** `<userData>/feature-manager-prefs.json` में `featureManagerUi` को `false` करने पर (या विंडो के नीचे **"Switch back to Classic Status Dialog"** दबाने पर) पुरानी टेक्स्ट सूचना लौट आती है — आपकी स्किल सेटिंग्स सुरक्षित रहती हैं। Tray में **"Enable Live Feature Manager"** से कभी भी वापस चालू किया जा सकता है।

---

## 2. संबंधित फ़ाइलें व टेस्ट

| फ़ाइल | भूमिका |
|---|---|
| `source/electron/services/capabilities/registry.js` | `#53` Live Capability Registry, privacy sanitizer, intent matcher & local Hindi/Hinglish/English formatter |
| `source/electron/services/capabilities/feature-manager.js` | `#13` Feature Manager controller, reversible UI flag, strict skill toggle & lifecycle cleanup |
| `source/electron/services/capabilities/panel-{preload.js,html,css,js}` | Isolated Feature Manager desktop UI (search, filters, refresh, skill switches, classic fallback) |
| `source/electron/services/skills/library.js` | Zero-write `snapshotReadOnly()` व `resolveCanonicalReadOnly()` |
| `source/electron/main/ipc/skills-handlers.js` | Shared `setSkillsMutationListener` ताकि Skills कार्ड और Feature Manager एक ही स्थिति सिंक रखें |
| `source/electron/services/desktop-text-chat.js`, `mobile-bridge.js`, `voice-beta-manager.js` | Zero-cloud local capability answers (desktop/mobile scoped) + `syncLiveSkills` + `capability_summary` |
| `resources/jasmine-voice/{server.py,jasmine_voice/{config.py,agent.py,pipeline.py,work.py}}` | `POST /beta/skills-sync` (admin-only), `AgentBrain` live skill allowlist enforcement, व `capability_context` compact summary |
| `tests/capability-registry.test.cjs`, `tests/feature-manager.test.cjs`, `tests/capability_voice_test.py` | `T01–T12` स्वचालित परीक्षण (synthetic temp profiles, zero live profile access) |
