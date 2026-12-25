# Jasmine AI v3.2.0 — Chat Continuity & Pre-Send Context Guide

20 दिसंबर · [2F · दोनों कॉपियाँ](INTERFACE_AUDIT_AND_PLAN.md) · तेज़ टाइपिंग में पुराना text लौटने से रोकने के लिए input और parent draft साथ अपडेट होते हैं। बड़े इतिहास में टाइप करने पर पुरानी तारीखों की दोबारा गणना बंद। पुराने संदेश और वर्तमान फ़ोटो में keyboard preview। Lock पर inline edit और Read हटते हैं।

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) में पहले render पर खाली इनपुट से draft मिटने का क्रम सुधारा। [दो अलग Electron प्रक्रियाओं](../output/ui2e-reopen4.log) में A/B हिंदी पाठ, खाली C और जानबूझकर मिटाने की जाँच। अलग अस्थायी प्रोफ़ाइल में renderer storage वास्तविक है। chat rows, चुनी गई चैट का सर्वर, provider और IPC नकली हैं। फ़ाइल का नाम नमूना है। attachments, caret या scroll को डिस्क से वापस लाने का दावा नहीं है। storage सीमाएँ और lock guards पहले जैसे हैं।

20 दिसंबर · [इंटरफ़ेस 2B](INTERFACE_AUDIT_AND_PLAN.md) में उत्तर नक्शा दिख रहे संदेशों पर स्थानीय रूप से चलता है। पुरानी जगह पर वापसी उसी खुले दृश्य तक है। लॉक, Notes या दूसरी चैट पर वह निशान हटता है। नक्शा खोलने और पढ़ने का रूप बदलने से ड्राफ़्ट, इतिहास या API चयन नहीं बदलते। रूप की पसंद `jasmine_chat_reading_v1` में रहती है।

20 दिसंबर · [Interface Stability](INTERFACE_AUDIT_AND_PLAN.md) में सामान्य Send पर पहला उपयोगी उत्तर आने तक history लिखना और उसी चैट का अपरिवर्तित draft साफ़ करना टाला गया। अस्वीकार होने पर cursor और attachment सहित चालू draft बचता है। यह सत्र के दौरान का व्यवहार है। कोई नया भंडारण, स्थायी फ़ाइल कॉपी या schema बदलाव नहीं।

[19 दिसंबर · चैट के UI सुधार](INTERFACE_AUDIT_AND_PLAN.md) में पुराने text, content और visible response steps का मिलान, draft, resize और scroll की जाँच है। यह storage migration नहीं है। असली Quit और restart की जाँच अलग है।

**v3.11.0** · [API Cost Manager और Smart Model Router](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) · Desktop पर `/cost` स्थानीय उत्तर देता है। समय, तारीख़ और दो संख्याओं का साधारण हिसाब बिना फ़ाइल या वेब खोज के पहले स्थानीय रूप से हल होता है। Smart Model Router वैकल्पिक है।

**v3.10.0** · [Skill Builder और Smart Tool Selection](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) · Desktop Silent Chat में `/find-tool` से स्थानीय खोज और तय उदाहरण मिलता है। केवल `/tool <id> <text>` से सेव स्किल चलती है।

**v3.9.0** · [Tool Manager & Personal Plugin Store](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · Desktop Silent Chat में `/tool` स्थानीय है। इसका संदेश और उत्तर दिखते और सेव होते हैं। दोनों को `localTool` से चिह्नित करके बाद की Silent Chat हिस्ट्री और ऑनलाइन auto-title से बाहर रखा है।

[I01–I09 सुधार](../PROJECT_HANDOVER.md#integration-fixes-20261218) · [Installed Desktop पर मिलान (`e2acf88e`)](../PROJECT_HANDOVER.md#desktop-sync-e2acf88e) · [जाँच के चरण](VERIFY.md#integration-checks-beyond-the-standard-suite)

- सफल Edit या Regenerate के बाद केवल चुने हुए Desktop के सवाल-जवाब की पुरानी IDs हटती हैं। पहले से सेव पुराने डुप्लिकेट का स्वतः सफ़ाया नहीं होता। अपने रखे नाम को देर से आने वाला Auto-Title नहीं बदलता।
- अधूरे जवाब और असफल वेब खोज की सूचना संदेश पर और Markdown में दिखती है। अगली चैट के मॉडल संदर्भ से अधूरे जवाब और त्रुटियाँ हटती हैं।
- Silent chat में **`+` Attach Popover Menu** (Upload files / Add photos & screenshots / Paste from clipboard) या Drag & Drop से 50 MiB तक की UTF-8 फ़ाइल के शुरुआती 24,000 अक्षर, zero-dependency OOXML रीडर द्वारा Word (`.docx`), Excel (`.xlsx`), व PowerPoint (`.pptx`) का पूरा पाठ, तथा 15 MiB तक के चित्र, PDF व ऑडियो (अधिकतम 5 फ़ाइलें) भेजे जा सकते हैं। रंगीन `AttachmentStrip` कार्ड्स (`PDF`/`DOCX`/`XLSX`/`PPTX`/`AUDIO`/`CODE` बैज + फ़ाइल साइज़ + `Clear all` + click-to-zoom Image Lightbox) दिखते हैं। असमर्थित बाइनरी फ़ॉर्मेट के लिए सिर्फ़ नाम का संकेत दिखता है।
- Model और Thinking की पुष्टि सफल save के बाद होती है। Voice settings बदलने पर chat controls भी बदलते हैं।
- खाली चैट पर balanced **2×2 Starter Grid** (`.jstarter-grid`) और 1-लाइन subtitle दिखता है; सक्रिय कस्टम कैरेक्टर का सीधा नाम व पूरा प्रॉम्प्ट (`characterPrompt`) Silent Text में जाता है।

> **ChatGPT / Gemini Pro Workspace Mode (`1e9815cb` — `desktop-text-chat.js` + `chat-workspace.js` + `chat-workspace.css`):**
> - **1-Click `💬 Chat View` ↔ `✦ AI Hub` Toggle + Live-Lane-Safe `🎙 Voice`:** Left Sidebar साथ रखते हुए centered `840px` wide chat column (`.jchat-scroll` + `.jcomposer-stage`), बिना duplicate expand आइकन के, और Chat View छोड़े बिना सीधे Live Voice चालू/बंद करने की सुविधा।
> - **Instant Silent Streaming Text Chat (`chat:send-text` / `chat:abort-text`):** Real Jasmine मेमोरी (`SOUL.md`, `USER.md`, `MEMORY.md` + `memoryService.recall()`), Voice Beta `msg.steps` हिस्ट्री निरंतरता, native PDF/audio/code reading (with `>4 MB` safe disk fallback), primary→backup key failover, Project context auto-injection, live **`✦ Thinking` / `🌐 Searching web…`** pulse, **`Esc` / `■ Stop`** बटन, व Drag-and-Drop file upload।
> - **Pro Controls:** Custom Dark-Cyan **Model Popover**, **Thinking Effort (`Low` / `Med` / `High` via `chat:set-thinking`)**, **Web Search Grounding (`🌐 Search` + clickable `.jsource-chip`)**, 1-click **`⬇ .md`** chat export, और fenced code block पर language header + recursive **`Copy`** (`_jcw.CodeBlock`)।
> - **Aligned Per-Message Action Bar + Meta + Smart Auto-Title (`chat:auto-title` + conditional `renameDesktopChat`):** Copy, Edit & Resend, Regenerate, auto-canceling Read Aloud (`🔊`) और समय/मॉडल/thinking टैग।
> **संबंधित दस्तावेज़:** [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md) · [CHAT_SESSION_PERSISTENCE_PLAN.md](CHAT_SESSION_PERSISTENCE_PLAN.md) · [CODE_MAP.md](CODE_MAP.md)

> **अतिरिक्त शामिल सुविधाएँ (`9ced1949`):**
> - **Built-in Safe Merge Chats (`organization:merge-chats`):** Sidebar के `⋯` मेनू से 2-step पुष्टि के साथ सारी सक्रिय चैट्स को एक चैट में (या किसी एक चैट को दूसरी चैट में) chronological order + message-ID dedup के साथ सुरक्षित मर्ज करें (archived व `jasmine-mobile-bridge` सुरक्षित)।
> - **In-Chat Date Dividers (`.jdate-divider`):** बहु-दिवसीय या मर्ज की गई चैट्स में संदेशों के बीच UI-only तारीख पट्टियाँ (`Today`, `Yesterday`, `Dec 16`) — डिस्क, मॉडल या खोज में नहीं जातीं।
> - **Local Composer Draft Recovery (`saveDraft` / `loadDraft` / `clearDraft`):** रीस्टार्ट पर अधूरा टाइप किया संदेश उसी चैट में लौटता है (7d TTL, FaceLock पर छिपा व RAM से साफ़)।
> - **FaceLock Unlock Auto-Reload & External-Merge Guards:** FaceLock अनलॉक पर चैट्स स्वतः रीलोड होती हैं और डिस्क मर्ज के बाद exit/switch पर पुराना RAM कभी डिस्क को ओवरराइट नहीं करता।

---

## 1. ये दो नई सुविधाएँ क्या करती हैं?

### A. “हम कहाँ रुके थे?” (Where We Left Off — Resume Card)
- **कहाँ दिखता है:** Left Sidebar के निचले हिस्से में compact **`↩ कहाँ रुके?`** बटन (जब खुली हुई चैट में कम से कम 1 सत्यापित visible संदेश हो और FaceLock खुला हो)।
- **क्या दिखाता है (100% प्रमाणित संदेशों से — कोई काल्पनिक दावा नहीं):**
  1. **आखिरी सवाल / अधूरा सवाल (जवाब बाकी):** चैट का सबसे ताज़ा यूज़र प्रश्न।
  2. **आखिरी निर्णय / जवाब:** सबसे ताज़ा assistant उत्तर (यदि उसमें निर्णय/समाधान वाक्य है तो वह पंक्ति, वरना उत्तर का मुख्य अंश)।
  3. **अगला काम (वैकल्पिक):** केवल तभी दिखता है जब पिछले 6 संदेशों में सच में कोई स्पष्ट `next step` / `बाकी` / `करना है` / `pending` संकेत मौजूद हो।
- **Click-to-Jump:** किसी भी पंक्ति पर क्लिक करने से चैट पैनल खुलता है और ठीक उसी मूल संदेश (`[data-jasmine-msg-id]`) पर smooth scroll + हल्का cyan highlight pulse (`jmsg-jump-highlight`, 1.8s) चलता है।
- **सफाई नियम:** `isHidden`, `isStreaming` और आंतरिक `[SYSTEM_INIT_FETCH]`/`[JASMINE_AWARENESS]` संदेश बाहर रखे जाते हैं। कोई संदेश डिलीट होते ही उसका संदर्भ तुरंत हट जाता है।

### B. “भेजने से पहले संदर्भ दिखाएँ” (Pre-Send Context Indicator)
- **कहाँ दिखता है:** Left Sidebar के footer के ठीक ऊपर एक हल्की 1-line pill (`.jctx-pill`), जिसे क्लिक करके पूरा breakdown card खोला जा सकता है।
- **क्या दिखाता है (सच्चा मॉडल संदर्भ — कोई भ्रामक दावा नहीं):**
  - सक्रिय चैट का नाम (या `Draft chat` यदि unsaved draft है)।
  - यदि चैट किसी **Project** से जुड़ी है: Project का नाम + **Custom Instructions** स्थिति व अक्षर गिनती (अधिकतम 12,000)।
  - प्रत्येक जुड़ी संदर्भ फ़ाइल की वास्तविक स्थिति (`organization:read({ fileStatus: projectId })` से):
    - **`UTF-8 excerpt`:** टेक्स्ट फ़ाइल जिसका अंश मॉडल को सच में भेजा जाएगा (≤256 KB, ≤4,000 अक्षर/फ़ाइल, ≤12,000 कुल)।
    - **`name only`:** PDF, इमेज या बाइनरी फ़ाइल — साफ़ नोट दिखता है कि प्रोजेक्ट में इसका केवल नाम जाता है; पूरा पाठ पढ़वाने के लिए चैट में सीधे भेजें।
    - **`unavailable`:** यदि डिस्क पर फ़ाइल गायब हो।

---

## 2. कोड और फ़ाइल संरचना

| फ़ाइल | भूमिका |
|---|---|
| `source/dist/chat-context-helpers.js` | शुद्ध, टेस्टेबल लॉजिक (`window.JasmineChatContext` / `module.exports`): `getVisibleMessages`, `buildWhereWeLeftOff`, `buildPreSendContext`, `classifyProjectFile`, `jumpToMessage`। |
| `source/dist/index.html` | `sidebar.js` से पहले `chat-context-helpers.js` लोड करता है। |
| `source/dist/sidebar.js` & `sidebar.css` | `useState` slots `0..11` व `effects[0]` को छुए बिना slots `17..19` में `.jctx-wrap`, `.jctx-pill`, `.jresume-btn`, `.jctx-card` व `.jresume-card` रेंडर करता है। FaceLock (`p.locked === true`) पर दोनों पूरी तरह छिप जाते हैं और state reset हो जाता है। |
| `source/dist/assets/index-DvzbtQSu.js` | `HBe` संदेश बबल के root `div` पर केवल `"data-jasmine-msg-id": x.id \|\| void 0` जोड़ा गया है ताकि click-to-jump सटीक संदेश तक जाए। |
| `tests/chat-continuity-features.test.cjs` | 4 स्वचालित यूनिट व साइडबार टेस्ट: hidden/streaming/deleted फ़िल्टर, PDF `name-only` बनाम UTF-8 excerpt सटीकता, `jumpToMessage`, FaceLock hiding और `data-jasmine-msg-id` जाँच। |

---

## 3. आगे के वैकल्पिक Section 5 आइडिया (केवल मालिक के अनुरोध पर)
- **“इसी बिंदु से बोलो”:** लंबे उत्तर के चुने हुए पैराग्राफ से TTS शुरू करना।
- **“लैपटॉप पर यहीं से जारी रखें”:** फ़ोन ↔ डेस्कटॉप 1-tap handoff।
- **स्थानीय Draft Recovery / बिखरी चैट टाइमलाइन / “यह चैट क्यों खुली?”:** पूरा विवरण [CHAT_SESSION_PERSISTENCE_PLAN.md](CHAT_SESSION_PERSISTENCE_PLAN.md) Section 5 में है।
