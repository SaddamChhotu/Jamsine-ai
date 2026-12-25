# Jasmine AI · पूरे इंटरफ़ेस की जाँच और सुधार योजना

**20 दिसंबर 2026 · Phase 3 · रिलीज़ 18** — Project Test v3.20.0 `3cb2aff4`। Installed Desktop v3.15.0 `963680b0`। MATCH=False अपेक्षित। संयुक्त Desktop अपडेट बाद में अलग अनुमति पर।

[#33 Offline Voice Commands और #29 Personal Voice Dictionary](OFFLINE_VOICE_COMMANDS.md) · चैट में **+ → Local AI → ऑफलाइन वॉइस**। पहचाने शब्द पढ़कर चलाएँ। माइक या आवाज़ उपलब्ध न हो तो टेक्स्ट इस्तेमाल करें।

[#54 Local AI Mode](LOCAL_AI_MODE.md) · चैट में **+ → Local AI** खोलें। निजी टेक्स्ट इसी पैनल में लिखें। सामान्य चैट की मॉडल पसंद बनी रहती है। v3.19 से **My PC** इस पैनल को खोलता है। नीचे के पुराने इंटरफ़ेस ऑडिट में “जुड़ा नहीं” वाला My PC विवरण v3.14 की स्थिति है। Other API अब भी कनेक्ट नहीं है।

[#46 Automation Recorder](AUTOMATION_RECORDER.md) · चैट में **+ → Task Planner → Recorder**। Jasmine की पढ़ने की सेटिंग या समर्थित Windows विंडो का लेआउट रिकॉर्ड करें। सूची जाँचकर सेव करें और एक-एक चरण की पुष्टि करें।

[#15 Task Recovery और #45 Visual Workflow Builder](TASK_RECOVERY_AND_VISUAL_WORKFLOW_BUILDER.md) · चैट चुनें → **+ → Task Planner → Workflow Builder**। अधूरे चरण पर पहले नतीजा जाँचें।

[#24 Smart Task Planner और #25 Answer Verification](SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md) · Chat में **+ → Task Planner**। बिना API के स्थानीय `/plan` और `/verify`।

**पिछली रिलीज़ · #41** — v3.15.0 Stage 2 पूरा। [v3.15.0 का मिलान](../output/315-desktop-match.log) · 46/46 पैच फ़ाइलें और [सामान्य smoke 3/3](../output/project-smoke-20261220-181609-2092/REPORT.md)। #41 के लिए दोबारा पैच न लगाएँ।

**पिछला मिलान** · **20 दिसंबर 2026 · इंटरफ़ेस 2F · v3.14.0** — Project Test और Installed Desktop दोनों पर `661c5230`। MATCH=True। मालिक की अनुमति से Stage 2 पूरा।

[Desktop पैच 45/45](../output/ui2f-desktop-match.log) · [Installed पैक पर Chat, AI Hub और Settings](../output/ui2f-desktop-interface.log) · [सामान्य smoke 3/3](../output/project-smoke-20261220-152659-5860/REPORT.md) · [दोबारा खोलना और 44 दृश्य](../output/ui2f-desktop-reopen.log) · [तेज़ टाइपिंग 24/24](../output/ui2f-desktop-typing.log)।

[Verify-All-Tests.cmd --quiet 6/6](../output/ui2f-verify.log) · Node 363/363, Python 77/77, review 361, Documents, फ़ोन J20/J21 व reconnect, पैक Plugin, 26 Chat/Hub, 18 पैनल मामले, Floating/Visual/Gesture तीन आकारों पर, 44 सहायक दृश्य, दो Electron प्रक्रियाएँ, 6,000 संदेशों के local actions, 4,633 ASAR व Setup की 18 जाँच पास।

[पिछला 2E 6/6](../output/ui2e-verify-final.log) · Node 362/362, Python 77/77, review scan 361, दस्तावेज़, J20/J21, पैक Plugin, 13 आकारों में Chat/Hub, 18 पैनल मामले, 3 आकारों पर Floating, Visual व Gesture, 44 सहायक स्क्रीन, दो Electron प्रक्रियाएँ, Setup 4,633/18। [500 व 5,000](../output/ui2e-large-check.log) · [मिश्रित 20 चक्र](../output/ui2e-mixed-check.log)।

## अगली AI पहले यह पढ़े

### 2F · Interface Final Stability Audit

[Stage 1 smoke 3/3](../output/project-stage1-smoke-20261220-150632-32060/REPORT.md) में launcher, chat और Setup जाँचे। [पहला सामान्य smoke](../output/project-smoke-20261220-150326-12116/REPORT.md) दोनों पैक अलग होने से FAIL था। उसका मिलान नियम यथावत है। [Windows से मिले क्षेत्र](../output/ui2f-display.log) में एक मॉनिटर 1536×816 था।

[Project Test build](../output/ui2f-rebuild.log) · [चार बदली फ़ाइलों का SHA मिलान](../output/ui2f-hashes-final.log) · [वास्तविक डिवाइस की सूची](PENDING_TESTS.md) · [दोहराने की विधि](VERIFY.md)। दोनों ऐप v3.14.0 हैं। Desktop से Jasmine AI खोलें। 2F की स्थानीय रिलीज़ पूरी हुई। अलग टेस्ट प्रोफ़ाइल में उसी पैक की जाँच हुई। असली उपकरण और निजी प्रोफ़ाइल इस परिणाम में शामिल नहीं हैं।

| जाँच | समस्या | 2F सुधार और प्रमाण |
|---|---|---|
| UI-07 · तेज़ टाइपिंग | 200% पर दूसरी पंक्ति के कुछ अक्षर कभी-कभी हट जाते थे। [24 दौर](../output/ui2f-typing-before.log) में तुरंत 20 और 180 ms बाद 19 गलत। | लंबित React transition पुराने input को नए text के ऊपर लिख सकता था। अब input और parent draft साथ अपडेट होते हैं। [स्रोत पर 24/24](../output/ui2f-typing-after.log) सही। छह दौर पूरी जाँच में जोड़े। |
| UI-08 · फोटो | [740×600](../output/ui2f-photo-before.log) पर लम्बे नाम से बंद बटन का दायाँ किनारा 1,508 px पर था। Keyboard से फोटो नहीं खुलती थी। Ctrl+K ने पीछे का पैनल खोल दिया। | [उदाहरण](../output/ui2f-photo.png) · [नतीजा](../output/ui2f-photo-after.log)। अब बंद बटन 696 px के अंदर। भेजने से पहले और पुरानी बातचीत दोनों में native dialog, Tab, Esc और focus वापसी। फ़ाइल का पूरा नाम title में। |
| UI-07 · लॉक और ड्राफ़्ट | लॉक संकेत के बाद [inline edit](../output/ui2f-edit-lock.log) और preview खुले रह गए। | [जाँच](../output/ui2f-phototest2.log) में preview, Edit और Read बंद हुए। साधारण संदेश draft की अलग रिकवरी बनी रही। हिंदी composition के दौरान Ctrl+Enter से Edit नहीं भेजा। |
| UI-08 · Floating | [नकली लॉक](../output/ui2f-float-before.log) में विंडो तैयार होते समय लॉक की दूसरी जाँच छूटती थी। छोटी work area में overlay का ऊपरी किनारा बाहर जा सकता था। | [20 परीक्षण](../output/ui2f-float.log)। तीन आकारों में चार work areas, ऋणात्मक x, अलग taskbar, और मुख्य स्क्रीन पर वापसी। वास्तविक wallpaper या camera चालू नहीं किया। |
| UI-09 · बड़ी चैट | [6,000 संदेश](../output/ui2f-baseline.log) पर composer में छोटा बदलाव भी 11,999 बार दिन की गणना करता था। | [सुधार](../output/ui2f-speed2.log) में समान जाँच पर शून्य। केवल वही सामग्री दोबारा बनती है जिसकी सूची, तारीख, नाम या उत्तर handler बदला। Copy/Edit/Read अपने संदेश की स्थिति पढ़ते हैं। सभी संदेश अभी भी DOM में रहते हैं। |
| UI-09 · दोबारा खोलना | सही चैट का पाठ और उसी सत्र की फ़ाइलें अलग रखने की जरूरत। | [Electron](../output/ui2f-reopen.log) में A और B बदलने पर पाठ और फ़ाइल सही रहे। दोबारा खोलने पर पाठ लौटा। अस्थायी फ़ाइल अपने आप नहीं जुड़ी। दोनों बार native find से नमूना नाम मिला। IPC और provider नकली थे। |
| UI-08 · मोबाइल | नेटवर्क जाने पर अधूरा हिंदी संदेश सुरक्षित रहना चाहिए। | [चार tabs और चार आकार](../output/ui2f-mobile_notices.log)। नकली socket 1011 से फिर जुड़ा और पाठ बचा। 1008 पर approval वाली स्थिति रही। |
| मॉडल चयन | Other API या My PC देखने और सेवा जुड़ने के बीच भ्रम हो सकता था। | [मेन्यू](../output/ui2f-provider.png) में Gemini मौजूदा सेवा है। बाकी दोनों पर जुड़ा नहीं लिखा है। उनकी जानकारी देखते समय Refresh निष्क्रिय है। मुख्य मेन्यू खोलने पर सामान्य Gemini सूची अनुरोध बना रहता है। कोई API key, भुगतान या नया provider चालू नहीं किया। |

[पैक पर तेज़ टाइपिंग](../output/ui2f-typing-final.log) में 24/24 सही। [125%, 150% और 200%](../output/ui2f-scaling.log) पर Chat व Hub, model menu, हिंदी composition, multiline और दृश्य बदलना पास। पहले [टूर का बटन](../output/ui2f-dpr.log) समय पर स्थिर नहीं हुआ। अलग जाँच में 15 सेकंड तक प्रतीक्षा की, फिर [200% पर draft की समस्या](../output/ui2f-dpr-final.log) मिली। अंतिम पैक में उसी पाठ की दोनों जाँचें पास हुईं। [छोटी विंडो Hub](../output/ui2f-checked-2-0.png) · [Chat](../output/ui2f-checked-2-1.png)। नकली Chromium scale और CDP वाला IME असली Windows setting और keyboard से अलग है।

[500 व 5,000 संदेश](../output/ui2f-history-final.log) में हिंदी ड्राफ़्ट, स्क्रॉल, नक्शा, पिछली जगह, Aa और resize पास। 5,000 खोलने में 6.42 सेकंड, तीन टाइपिंग माप `[184, 150, 150]` ms और वापस आने पर 0 px का अंतर था। 6,000 की अलग जाँच में 8.51 सेकंड लगे। तारीख की गणना कम हुई। समय हर रन में अलग है और पूरी history अभी DOM में रहती है।

#### अगला निर्णय

1. **वास्तविक उपयोग** — दूसरे मॉनिटर पर Floating, Windows DPI, हिंदी IME, ट्रे Quit, पुराने फोटो, फोन reconnect, FaceLock और Voice पर मालिक और उपकरण की जाँच अलग है। पुराने 2E में एक बार multiline जाँच विफल हुई थी। 2F के पहले पैक `dca1c2a1` पर तेज़ टाइपिंग दोष दोहराया। [सामान्य सूट](../output/ui2f-final.log) से अलग मिले इस दोष के कारण दोबारा बिल्ड किया।
2. **लंबी चैट** — एक ही मशीन पर लम्बे समय के कई नमूने लें। पहले स्क्रीन से दूर सामग्री पर memory और धीमी प्रतिक्रिया मापें। आगे आंशिक rendering लागू करते समय नक्शा, तारीख, native find, Copy और उसी जगह वापसी सुरक्षित रखें।
3. **भविष्य के मॉडल** — दूसरी API और PC इंजन के लिए अलग credentials, उपलब्धता, capabilities और लागत जाँचे बिना उन्हें सक्रिय न दिखाएँ। भविष्य में किसी चुने मॉडल या स्तर को स्वतः बदलने से पहले स्पष्ट सहमति लें। Phase 3 इस ऑडिट में शुरू नहीं हुआ।

### 2E · पिछली रिलीज़ के प्रमाण

### 2E · Desktop के बाद स्थिति और अगला काम

[Installed ASAR से 26 दृश्य और पैनल](../output/ui2e-desktop-interface.log) · [Desktop 45/45](../output/ui2e-desktop-match.log) · [smoke 3/3](../output/project-smoke-20261220-143219-6588/REPORT.md) · [Electron दो बार और 44 स्क्रीन](../output/ui2e-desktop-reopen.log) · [स्केलिंग](../output/ui2e-desktop-dpr.log) · [लंबी चैट](../output/ui2e-desktop-history.log)।

- **पहले वास्तविक उपयोग की जाँच** — ट्रे से Quit, ऐप फिर खोलना, असली हिंदी IME, दो चैट, Settings, draft और चुना मॉडल व स्तर। पहले एक multiline परीक्षण विफल हुआ था। नई जाँच में दो बार अलग Electron प्रक्रियाओं में A/B का पाठ वापस मिला और C खाली रही। संगठन, खाते और provider नकली थे।
- **छोटी विंडो और डिस्प्ले** — Installed ASAR से 125% पर 1536×816, 150% पर 1280×680 और 200% पर 960×600 में Chat व Hub, इनपुट, मॉडल मेन्यू, Shift+Enter और Chromium में हिंदी composition पास। [150% Hub](../output/ui2e-desktop-1.5-0.png) · [150% Chat](../output/ui2e-desktop-1.5-1.png)। Windows display settings, दूसरे मॉनिटर और Floating की असली विंडो की जाँच अलग है।
- **गति** — 500 और 5,000 नमूना संदेश खुलने में क्रम से 2.87 और 5.71 सेकंड। 5,000 पर इनपुट और दो फ़्रेम का समय 105/107/114 ms, नक्शा 172 ms, उसी जगह लौटने में 0 px अंतर। JS heap का आखिरी नमूना 136 MiB था। पहले समान भार पर बार-बार मापें। अगला सुधार स्क्रीन से दूर संदेशों का काम कम करना है। नक्शा, खोज, Copy और वापसी के स्थान की जाँच साथ रखें।
- **असली उपकरण** — फ़ोटो, असली पुराना इतिहास, Voice, FaceLock, Gesture और फ़ोन reconnect के लिए मालिक के उपकरण पर जाँच बाकी है। नया paid अनुरोध, live Worker या 4h/24h रन नहीं हुआ। अलग निर्णय पर ही आगे बढ़ें।

### 2E · Project Test के समय की जाँच

[बिल्ड](../output/ui2e-build-final.log) · [सभी बदली हुई फ़ाइलें](../output/ui2e-compare-final.log) · [मालिक की सूची](PENDING_TESTS.md) · [टेस्ट विधि](VERIFY.md)। बीच का `e4b732e3` दुबारा न लगाएँ। खाली input से स्थानीय ड्राफ़्ट मिटने की समस्या उसी में पकड़ी गई थी।

| क्षेत्र | समस्या और सुधार | प्रमाण |
|---|---|---|
| Chat History, System Logs | इतिहास में छिपा सारांश आ सकता था। अब Sidebar और History एक ही visible preview लेते हैं। चैट खोलने और हटाने के अलग बटन हैं। खाली Logs में सूचना मिलती है। Esc से शुरू के बटन पर लौटें। | [History पहले](../output/ui2e-Viewhistory-before.png) · [अब](../output/ui2e-Viewhistory-packed.png) · [Logs](../output/ui2e-Systemlogs-packed.png) |
| Sidebar | संकरी विंडो में drawer को शीर्ष बार के नीचे रखा। Ctrl+K दबाएँ, चैट के तीन बिंदु खोलें। तीर, Home और End से विकल्प बदलें। Esc से पहले विकल्प बटन और फिर drawer के बटन पर लौटें। | [पहले](../output/ui2e-menu-before.png) · [अब](../output/ui2e-menu-packed.png) |
| Tray और Login | लंबे नाम व पथ, header और button का wrap, इनपुट के नाम, Tab focus व filters सुधारे। Documents का स्कैन क्षेत्र और Permissions में हटाने के लिए जगह बनाई। Login में वैकल्पिक विवरण खोलकर जाँचे। | [पहले](../output/ui2e-aux-before.log) · [अब](../output/ui2e-aux-packed.log) · [Documents](../output/ui2e-packed-documents480.png) · [Permissions](../output/ui2e-packed-permissions480.png) · [Login](../output/ui2e-packed-login480.png) |
| त्रुटियाँ | Actions, Capabilities, Permissions, Preview, Sandbox और Updater के खाली व असफल load। चार में Refresh भी। असफल retry पर Preview और Sandbox में सूचना गायब होती थी। Updater की विफलता भी सँभाली। | [पहले 5 निष्कर्ष](../output/ui2e-retry-before.log) · [सुधार](../output/ui2e-retry.log) · [Preview](../output/ui2e-packed-preview480.png) · [Updater](../output/ui2e-packed-updater480.png) |
| Gesture Guide | 740×600 पर नीचे का हिस्सा 126 px बाहर था। अब ? से गाइड खोलें। निर्देशों के अंदर स्क्रॉल, End से अंतिम पंक्ति और Esc से वापस जाएँ। समस्या आने पर offline और error एक साथ नहीं दिखते। | [पहले](../output/ui2e-gesture-packed.png) · [बंद](../output/ui2e-gesture-idle.png) · [आखिरी निर्देश](../output/ui2e-gesture-end.png) |
| Quit और draft | पहले save effect खाली string भेजता था। अब एक चैट के पहले खाली render पर उसकी सहेजी हुई पंक्ति पढ़ते हैं। टाइप करते हुए बदलाव और उपयोगकर्ता का clear बाद में लागू होते हैं। | [विफल जाँच](../output/ui2e-reopen3.log) · [स्रोत में सुधार](../output/ui2e-reopen4.log) · [नीति](CHAT_CONTINUITY_FEATURES.md) |

**जाँच की सीमा** — 10 पैनल व Login में 1100×780, 740×600, 480×470 और 360×500 पर चौड़ाई, छोटे बटन, सुलभ नाम और Tab देखा। 22 चित्र 480 और 1100 पर रखे। नकली loader, local file और Playwright context उपयोग किए। किसी निजी प्रोजेक्ट को rename या delete नहीं किया। 4 मोबाइल आकारों पर चार tabs, चैट input व भेजने के बटन की पहुँच देखी। [छोटा फ़ोन](../output/ui2e-mobile-320.png) और [landscape](../output/ui2e-mobile-740.png)। Worker या APK नहीं बदला।

**दो प्रक्रियाएँ** — अलग फ़ोल्डर में प्रोजेक्ट का Electron, सीमित renderer और fake IPC। पहली प्रक्रिया में A और B में हिंदी ड्राफ़्ट, B पर नकली Helium व Balanced चुने। जाँच होस्ट ने storage flush करके विंडो बंद की। दूसरी प्रक्रिया में B, फिर खाली C, फिर A और A को जानबूझकर साफ़ करने के बाद फिर B/A देखा। Draft का असली localStorage और चयन का नकली provider अलग हैं। पूरे ऐप के tray Quit, account, permission, असली attachment या scroll की disk से वापसी का प्रमाण नहीं है।

#### ड्राफ़्ट, गति और जाँच की सीमाएँ

[एक पूरे रन](../output/ui2e-verify.log) में दृश्य बदलने पर दो पंक्तियों वाला पाठ अपेक्षा से अलग मिला। उस समय टाइप करते ही क्या लिखा था, यह दर्ज नहीं था। अलग जाँच में 10 बार और [मॉडल मेन्यू बंद करके 12 बार](../output/ui2e-caret.log) दोहराया। हर बार दोनों पंक्तियाँ बनी रहीं। कारण स्पष्ट नहीं है। `tests/interface_ui.py` में अब End दबाकर कर्सर की जगह तय करते हैं और Shift+Enter के बाद दृश्य बदलने से पहले और बाद का पाठ अलग जाँचते हैं। Windows IME में दोहराना बाकी है।

[सामान्य लंबे इतिहास](../output/ui2e-large-check.log) में 500 और 5,000 पर नक्शे से लौटने के बाद मापा अंतर 0 px था। 5,000 पर खोलने में 7.57 सेकंड, तीन बार टाइप करने में 179/189/214 ms और नक्शा 271 ms रहा। यह पिछले 2D के एक माप से धीमा है। मशीन का भार समान रखकर तुलना नहीं हुई। यह गति बढ़ने का प्रमाण नहीं है। [पहला रन](../output/ui2e-large.log) बीच में renderer बदलने के कारण रोका गया था।

#### 2E में मिश्रित चैट पर दोहराई गई जाँच

[माप](../output/ui2e-mixed-check.log) · अलग-अलग समय, लंबे हिंदी अनुच्छेद, फ़ाइल नाम, code blocks, सूचियाँ और response steps। 1366×768 पर अभ्यास-दौर के बाद और फिर 10 व 20 बार दृश्य बदलने तथा उतनी ही बार Settings या Feedback खोलने के बाद मापे। हर बार Chromium में कचरा संग्रह के बाद JS heap देखा। इस दौरान दूसरी जाँच भी चल रही थी। समय की तुलना के लिए इन परिणामों को इस्तेमाल न करें।

| संदेश | JS heap MiB, शुरुआत → 10 → 20 | DOM nodes | Event listeners | JS timers |
|---|---|---|---|---|
| 500 | 36.97 → 37.21 → 37.39 | 13,535 | 1,653 | 7 → 6 → 6 |
| 5,000 | 70.97 → 71.24 → 71.41 | 126,781 | 13,465 | 7 → 6 → 6 |

Draft सुरक्षित रहा। हर आकार में DOM और listener की गिनती स्थिर थी। JS heap लगभग 0.4 MiB बढ़ा। यह संक्षिप्त नमूना है। बहुत लंबे सत्र, वास्तविक चित्र और सिस्टम RAM अलग जाँचें। बहुत पुरानी चैट के सभी संदेश अभी DOM में रहते हैं।

### 2D · लंबी चैट, Floating और Visual Hub

**Project Test और Installed Desktop v3.14.0 · `700590e8`**। [मिलान 45/45](../output/desktop-2d-match.log) · [smoke 3/3](../output/project-smoke-20261220-130806-32528/REPORT.md) · [बिल्ड](../output/ui2d-build.log) · [अंतिम 6/6](../output/ui2d-final.log) · [मालिक की सूची](PENDING_TESTS.md) · [टेस्ट विधि](VERIFY.md)। [Floating पहले](../output/ui2d-floating-before.png) और [अब](../output/ui2d-floating.png) · [Draw पहले](../output/ui2d-draw-before.png) और [अब](../output/ui2d-visual.png) · [फ़ुलस्क्रीन](../output/ui2d-expanded.png) · [1366×768](../output/ui2d-hub.png)। आखिरी चित्रों में नए पैक के renderer को केवल नमूना डेटा के साथ चलाया है।

1. **Floating** — 740×600 पर 360 px चौड़ा मेन्यू खुलने पर बाईं तरफ़ करीब 29 px कटते थे। अब खुलने और आकार बदलने पर दोनों किनारों में जगह रखते हैं। पहले switch पर focus जाता है। Esc से बटन पर वापसी होती है। Tab से बाहर जाने या बाहर क्लिक करने पर मेन्यू बंद होता है। परीक्षण में desktop presence या wallpaper चालू नहीं किया गया।
2. **Visual Hub** — खाली Hub में + Draw Live मौजूदा इनपुट पर लाता है। पहले दूसरा फ़ॉर्म खुल जाता था। किसी विज़ुअल के खुले होने पर छोटा फ़ॉर्म उपलब्ध है। सामान्य और फ़ुलस्क्रीन दृश्य एक अस्थायी विषय साझा करते हैं। Esc से लौटने पर विषय बचता है और expand बटन पर फ़ोकस मिलता है। lock संकेत पर विषय साफ़ होता है। असली chat input का ड्राफ़्ट अलग है। कोई चित्र, आवाज़ या बिल योग्य अनुरोध नहीं भेजा गया।
3. **लंबी चैट** — 240 तक पुराना लेआउट। इसके ऊपर हर 24 संदेश एक समूह में रहते हैं। इससे Chromium स्क्रीन से बाहर की सामग्री का लेआउट टाल सकता है। पूरे इतिहास में खोज और उत्तर नक्शे की सुविधा बनी रहती है। नमूने में सभी संदेश DOM में गिने गए। बड़े इतिहास में अभी भी memory लगती है।
4. **स्क्रॉल** — पहले [अंतिम शीर्षक की जाँच](../output/ui2d-extended.log) असफल हुई। 21 px और छोटी विंडो पर अनुमानित ऊँचाई बदलने से लक्ष्य नीचे चला गया था। अब नक्शे से सीधे जाने या वापस आने पर अधिकतम तीन फ़्रेम तक लक्ष्य की जगह मिलाई जाती है। टाइपिंग, पहिया, touch, click या lock पर सुधार रुकता है। ऊपर के समूहों की वास्तविक ऊँचाई बदलने पर कुल scrollTop बदल सकता है। जाँच उसी संदेश की ID और स्क्रीन पर ऊपरी किनारे का अंतर मापती है। सीमा 3 px से कम है। [दोबारा जाँच](../output/ui2d-anchor.log) दोनों आकारों में सफल।

#### एक ही मशीन पर माप

| संदेश | पहली बार खोलना, सेकंड | पहली टाइपिंग, ms | नक्शा, ms | वापस लौटने पर उसी संदेश का अंतर |
|---|---|---|---|---|
| 500 | 2.88 → 2.89 | 119 → 51 | 97 → 97 | 0.5 px |
| 5,000 | 10.99 → 3.89 | 1,177 → 71 | 1,295 → 164 | 0.125 px |

[पिछला 2C](../output/ui2c-large-final.log) → [नया 2D](../output/ui2d-large.log)। Playwright, headless Chromium, 1366×768, काल्पनिक हिंदी सवाल और शीर्षक। समय में automation शामिल है। टाइपिंग का माप टेक्स्ट डालने से दो फ़्रेम तक है। 2D में लगातार तीन माप 500 पर 51/47/50 और 5,000 पर 71/86/86 ms हैं। नक्शे के 61–120 परिणाम, आखिरी और बीच के शीर्षक, पहला सवाल, वापसी, Aa में 21 px, 740×600 और आखिरी शीर्षक पर Enter भी जाँचे गए। यह एक स्थानीय नमूना है।

**सीमा** — अंत में JS heap का नमूना 500/5,000 पर 68/136 MiB था। 2C में 62/85 MiB था। इस बार दो अतिरिक्त इनपुट, फ़ॉन्ट और resize की जाँच भी हुई। ये अलग बिंदुओं पर बिना तय garbage collection के माप हैं। इनके आधार पर memory leak या कुल RAM का निष्कर्ष न निकालें।

[एक संदेश पर अलग 20 चक्र](../output/ui2d-cycles.log) में 20 दृश्य परिवर्तन और 20 बार Settings या Feedback खोलने के बाद 341 listener व 954 DOM nodes स्थिर थे। JS timers 7/7/6 और garbage collection के बाद JS heap 32.40/32.72/32.88 MiB दिखा। यह 5,000 वाली जाँच से अलग था।

**2D के समय बाकी** — इसके बाद के UI-08 और UI-09 के परिणाम ऊपर 2E में देखें। Windows DPI, दूसरा मॉनिटर, असली संवाद और उपकरण अलग हैं।

### 2C · Project Test में पैनल और लंबी बातचीत

**[अंतिम जाँच 6/6 पास](../output/ui2c-final.log)** · [टेस्ट दोहराएँ](VERIFY.md) · [मालिक सूची](PENDING_TESTS.md)

**देखें** — [Settings पहले](../output/ui2c-tiny-settings.png) · [Settings अब](../output/ui2c-settings-740.png) · [1366 पर Settings](../output/ui2c-settings-1366.png) · [Skills](../output/ui2c-skills-740.png) · [Feedback](../output/ui2c-feedback-740.png) · [Character](../output/ui2c-character-740.png) · [Memory offline](../output/ui2c-memory-740.png) · [Theme](../output/ui2c-theme-1366.png)। चित्रों में परीक्षण डेटा है।

1. **छह पैनल** — 1366×768, 960×640, 740×600 पर ऊपर के बार से दूरी, बंद करने वाले बटन की पहुँच, Tab और Shift+Tab, Ctrl+K, मुख्य चैट का ड्राफ़्ट और फ़ोकस की वापसी जाँची। 740 पर Settings की Profile, AI Engine, Jasmine Remote, Tutorials और Support टैब खोलीं। छोटे आकार में टैब की पट्टी अलग स्क्रॉल होती है। Feedback में तारे के नाम और पाठ का लेबल जोड़ा। उदाहरण लिखकर Esc दबाने पर पाठ बचा और बंद करने का संकेत आया। कोई Feedback भेजा या सेटिंग सेव नहीं की। Theme में End और Esc। Character और उपलब्ध Memory का मौजूदा Esc रास्ता सुरक्षित है। Memory का offline दृश्य ही जाँचा।
2. **उत्तर नक्शा** — पूरे इतिहास से सवाल व उत्तर के शीर्षक लेकर 60 नतीजों का पन्ना दिखता है। खोज बदलने पर पहला पन्ना, Enter पर दिख रहा पहला नतीजा, पिछले/अगले बटन से पन्ना बदलता है। फ़िल्टर चित्र, अटैचमेंट या हर अनुच्छेद का पूर्ण पाठ नहीं खोजता। 500 और 5,000 में 61–120, अंतिम शीर्षक, बीच का शीर्षक, शुरू का सवाल, मूल स्क्रॉल स्थिति (अंतर <10 px), हिंदी ड्राफ़्ट और बिना Send की जाँच पास हुई।
3. **देरी** — समय व तारीख के फ़ॉर्मैटर और पुराने संदेश के callback बार-बार बनाने का खर्च घटाया। 240 से बड़ी चैट में Chromium को स्क्रीन से बाहर का लेआउट टालने देते हैं। पूरा संदेश इतिहास अभी DOM में है। रिकॉर्ड, prompt, model/effort, billing और IPC में बदलाव नहीं है।

| नकली संदेश | पहली बार खुलना | अक्षर डालने से दो फ़्रेम तक | नक्शा खुलना | नक्शे की पंक्तियाँ |
|---|---|---|---|---|
| 500 | 3.60 → 2.85 सेकंड | 191 → 75 ms | 204 → 103 ms | 500 → 60 |
| 5,000 | 17.35 → 10.44 सेकंड | 3,056 → 1,249 ms | 3,341 → 1,275 ms | 5,000 → 60 |

**20 बार खोलना** — [खाली और एक संदेश की जाँच](../output/ui2c-cycles-clean.log) में एक warm-up जोड़ी के बाद 20 view switch और 20 बार Settings या Feedback खुले। ड्राफ़्ट बचा। पहले DevTools console में बंद बटन के संदर्भ रह गए थे। उन्हें हटाकर और DOM handle की जगह boolean से focus देखने पर warm-up, 10 और 20 के बाद क्रम से 339/339/339 listeners, 954/954/954 DOM nodes, 7/7/6 JS timers और 32.38/32.67/32.86 MiB JS heap दिखे। नमूना छोटा है। दूसरी विंडो या लंबे उपयोग में memory leak का निर्णय इससे नहीं किया। यह पहला माप 2C `4c447833` का है। [अंतिम 8916cefc पर दोबारा](../output/ui2c-cycles-final.log) भी 339 listeners, 954 nodes स्थिर, timers 7/7/6, heap 32.39/32.67/32.85 MiB। दोनों 2C बिल्ड में केवल छोटी विंडो पर Feedback की CSS का अंतर है। 740×600 में फ़ॉर्म अब 478 px ऊँचा है और अंतिम बटन तक पहुँचने के लिए 38 px स्क्रॉल हट गया। चित्र में Cloud Mode का संदेश नकली offline सेवा की वजह से है।

[पहला source माप](../output/ui2c-large-before.log) और [पहला 2C packed माप](../output/ui2c-large-packed.log) एक ही मशीन पर अलग समय के एक-एक headless Chromium रन हैं। खुलने में परीक्षण पेज और tour भी शामिल हैं। गति की गारंटी नहीं है। JS heap का एक नमूना 62 और 76 MiB था। इसे कुल RAM या leak का निष्कर्ष न मानें। [Source UI](../output/ui2c-source-ready.log) में पहले focus को 230 ms बाद मान लेने की जगह वास्तविक focused बटन का इंतज़ार किया।

**[अंतिम बिल्ड 8916cefc पर दोहराव](../output/ui2c-large-final.log)** — दोनों आकारों पर खोज, ड्राफ़्ट और वापसी पास। 500 में 2.88 सेकंड, 119 ms और 97 ms। 5,000 में 10.99 सेकंड, 1,177 ms और 1,295 ms। क्रम वही है जो तालिका में है। JS heap नमूना क्रमशः 62 और 85 MiB। टाइपिंग की देरी अभी साफ़ महसूस हो सकती है।

**2C के समय तय क्रम · ताज़ा स्थिति ऊपर 2D में देखें**

1. 2C पर [मालिक की सूची](PENDING_TESTS.md) चलाएँ। वास्तविक Windows snap, DPI और पुरानी चैट में बिना भेजे scroll और टाइपिंग देखें। Quit और फिर खोलने की जाँच अलग रखें।
2. UI-09 के लिए 5,000 पर कई बार latency मापें। आंशिक rendering अपनाने से पहले पुराने सवाल पर jump, Aa, browser search, copy, streaming, date divider, बदलती ऊँचाई और पुराने स्क्रॉल की वापसी के परीक्षण तय करें।
3. UI-08 में Floating, tray के सहायक पैनल, Visual Hub और FaceLock के सुरक्षित नमूनों से आगे बढ़ें। Voice, वास्तविक खाते और मोबाइल की डिवाइस जाँच अलग रखें। कोई paid अनुरोध अपेक्षित नहीं। Desktop पर 2C के लिए नई अनुमति चाहिए।

### 2B · स्वीकृत प्रीव्यू से Project Test तक

[Modern](../output/ui2b-chat.png) · [Classic](../output/ui2b-classic.png) · [AI Hub](../output/ui2b-hub.png) · [नक्शा](../output/ui2b-map.png) · [Aa](../output/ui2b-reading.png) · [मॉडल](../output/ui2b-models.png)। [छोटी विंडो](../output/ui2b-compact.png) · [740×600](../output/ui2b-mini.png) · [बड़ा Hub](../output/ui2b-wide-hub.png) · [Wide](../output/ui2b-wide-chat.png)। ये पैक किए गए renderer में काल्पनिक संदेश हैं। [पहला डिज़ाइन](../output/Jasmine-Interface-2A.html) और [2A किट](../output/Jasmine-Interface-2A-Kit.zip) तुलना के लिए ही हैं।

- **Modern** शुरू में चुना है। 840 px तक केंद्रित चैट, साफ़ शीर्षक, सूची, जवाब का निशान, अलग सवाल, सरल साइडबार और कंपोज़र। **Classic** से पुराना रंग, ग्रिड और जवाब के बॉक्स वापस आते हैं। दोनों में मौजूदा Chat, Notes, Projects, World, Voice, Visual Hub, फ़ाइलें, संपादन और वास्तविक नियंत्रण इस्तेमाल हुए हैं।
- **Aa** से रूप, 15/17/19/21 px, Wide (1120 px), Compact और Reset। छोटे पैनल में रूप चुनने के लिए Aa खोलें। Reset पढ़ने की सेटिंग बदलता है, रूप बचता है। यह अवतार के ऊपर वाले new/classic स्विच से अलग है। शैली स्थानीय `jasmine_chat_reading_v1` में है।
- **उत्तर नक्शा** इसी चैट के स्क्रीन पर बने सवाल, शीर्षक, बोल्ड सूची नाम और बिना शीर्षक के उत्तरों के पहले अंश पर चलता है। 140 अक्षर तक का लेबल। खोजें और Enter या क्लिक से जाएँ। नक्शा फिर खोलकर पिछली जगह लौटें। पुराना स्थान इसी दृश्य के लिए है। बदलती चैट, Notes और लॉक पर साफ़ होता है। मॉडल कॉल, चैट का पुनर्लेखन या अलग खोज डेटाबेस नहीं है।
- **मॉडल और Web** उत्तर के ऊपर उपलब्ध मॉडल व स्तर रहते हैं, नीचे समय, प्राप्त टोकन और स्रोत। नया Web संकेत तीन अलग बातें दिखाता है। विकल्प चालू होना, provider से खोज का प्रमाण और स्रोतों की उपलब्धता। `collectGrounding` केवल गैर-खाली `webSearchQueries` का संकेत `searchUsed` रखता है। खोज का वाक्य ऐप को नहीं लौटाता। पुरानी चैट में अनुपलब्ध सूचना का अनुमान नहीं लगता। मॉडल सूची हर स्तर, फ़ाइल या Web सुविधा की गारंटी नहीं देती। Other API और My PC अभी सूचना हैं। मैनुअल चयन और खर्च की नीति यथावत।
- **जाँच** फ़ॉन्ट बदलने के बाद नीचे 14 px बचे तो नए जवाब के पहले दो भागों में स्क्रॉल रुक गया। `readingStyle` अब नीचे या पढ़ी जा रही पंक्ति को सँभालता है। [पहला परिणाम](../output/ui2b-ui.log) · [सुधरा source](../output/ui2b-source.log) · [पैक किया परीक्षण](../output/ui2b-final.log) · [लाइव स्थिति](../PROJECT_HANDOVER.md)।
- **आगे** [मालिक की सूची](PENDING_TESTS.md) में DPI, वास्तविक बड़ी history, Voice और पैनलों का व्यवहार जाँचें। 2B में पूरे Settings, Memory, Character, Skills या अन्य सेवाओं का पुनर्निर्माण शामिल नहीं है। 2B के लिए मिली अनुमति पर Desktop अपडेट पूरा है।

### केवल पहला चरण · मॉडल, ड्राफ़्ट और Settings

1. सामान्य Gemini खाते में Settings → Brain और Chat View / AI Hub एक ही मॉडल सूची और पुष्टि पढ़ते हैं। Chat का Refresh दोनों को अपडेट करता है। Settings में Medium और Chat में Balanced का सहेजा मान `medium` है। Low व High यथावत। चयन बदलने से Auto या दूसरी key पर fallback शुरू नहीं होता। अलग पुराने Voice-only खाते और दूसरे provider की जाँच उनके मूल रास्ते पर रहती है।
2. मुख्य प्रक्रिया चयन और खाते के क्रमांक भेजती है। पुराने model, thinking और config संदेश नया चयन नहीं पलटते। बदलकर वापस पहले वाला मॉडल चुनने पर भी पहले का अनुरोध अमान्य रहता है। पुरानी सेटिंग के साथ लिखने या अनुरोध करने पर Refresh और नया Send चाहिए। Privacy preview के बाद paid अनुरोध से पहले दोबारा मिलान होता है। सेटिंग विफल होने पर Settings और Chat में Retry और Cancel हैं।
3. लिखे हुए संदेश और फ़ाइलें पहले उपयोगी जवाब तक बॉक्स में रहती हैं। खाली अस्वीकृति पर कोई अतिरिक्त सवाल या त्रुटि वाली पंक्ति history में नहीं जुड़ती। जवाब आने पर केवल उसी चैट का अपरिवर्तित draft साफ़ होता है। बीच में किया नया बदलाव बचता है। अधूरा उत्तर मिल चुका हो तो उसे पहले की तरह अधूरा चिह्नित किया जाता है। असफल Edit मूल संदेश सुरक्षित रखता है।
4. [पहले](../output/ui20-before.log) छह नए केस विफल। [केंद्रित टेस्ट](../output/ui20-unit.log) में 66 पास। [UI परीक्षण](../output/ui20-source.log) और [पूरी जाँच](../output/ui20-full.log) देखें। इन जाँचों में निजी खाते या वास्तविक paid API का इस्तेमाल नहीं हुआ। यह बदलाव चालू सत्र की सुरक्षा है। फ़ाइलों को ऐप बंद करने के बाद सहेजने का नया प्रावधान नहीं बनाया गया।

**अलग काम** — हर मॉडल की क्षमताओं की पुष्टि, बाकी पैनल, बड़ी history की गति, हार्डवेयर, दूसरी API और PC इंजन बाकी हैं। नीचे 0cd9280e की समीक्षा में लिखे मॉडल चयन और अस्वीकृत Send के पुराने परिणाम ऊपर के बदलावों से पहले के हैं।

### पिछली तुलना · 0cd9280e पर मिली कमियाँ

[चुना नमूना](../output/Jasmine-Chat.png) · [पैक की गई चैट](../output/models-chat.png) · [मूल योजना `5](../output/Jasmine-Model-Plan.md) · [बचे परीक्षण](PENDING_TESTS.md)। तकनीकी योजना के चरण और Desktop के Stage 1/2 अलग हैं। पुराने ऑडिट के मूल माप और प्रस्ताव इतिहास हैं। उनमें लिखी हर कमी अभी खुली नहीं है।

| हिस्सा | अभी क्या है | अगला काम |
|---|---|---|
| चैट और AI Hub, UI-01 से UI-07 | Markdown, फ़ॉन्ट, चैट की चौड़ाई, छोटे आकार में Hub, scroll, Jump, कीबोर्ड, एक input में मॉडल, स्तर, Web, Voice और Send/Stop। Aa में आकार, Wide, Compact और Reset। | असली DPI, हिंदी IME, फ़ाइल संवाद, Voice, देर से आते चित्र, snap और दो मॉनिटर की जाँच। प्रीव्यू जैसा सादा केंद्रित दृश्य, उसके अलग sidebar शॉर्टकट और उत्तर के ऊपर मॉडल दिखाना वैकल्पिक डिज़ाइन हैं। मौजूदा ऐप में मॉडल जवाब के नीचे है। |
| मॉडल योजना 1 और 2 | खोज, Refresh, Custom, खाते के आधार पर cache और manual-only अनुरोध। सेव लंबित हो तो Send रुकता है। | नीचे दिए तीन देर से आए event के केस पहले ठीक करें। Settings और Chat में एक ही सूची, account और selection की पुष्टि चाहिए। अभी Python और Electron की खोज अलग है। पुराने Auto/Lite व्यवहार को वापस न जोड़ें। |
| मॉडल योजना 3 | Chat View और AI Hub एक composer इस्तेमाल करते हैं। मॉडल, माँगा स्तर, उपलब्ध usage व मिले Web लिंक दिखते हैं। | चुने मॉडल में Web, फ़ाइल और स्तर की उपलब्धता पहले दिखाएँ। अज्ञात स्थिति में स्पष्ट चेतावनी दें। Web चालू होना और स्रोत मिलना अलग दिखाएँ। प्रदाता का वास्तविक version मिले तो माँगी गई ID से अलग रखें। |
| UI-08 से UI-10 | 2E में Tray पैनल, Login, Sidebar, History और अलग Electron प्रक्रियाओं में draft जाँचे। | पूरी ऐप में पुरानी history व restart, वास्तविक DPI, Floating window, Voice, FaceLock और फ़ोन पर मालिक की जाँच। |
| मॉडल योजना 4 और 5 | Other API और My PC अभी सूचनाएँ हैं। | पहले एक नकली दूसरे प्रदाता पर साझा interface जाँचें। दूसरी कंपनी का चयन, अलग नई चैट और पुराना डेटा भेजने पर रोक अलग मंज़ूरी से। स्थानीय टेक्स्ट v3.19.0 #54, offline voice v3.20.0 #33/#29। पूरे ऐप में बाहरी अनुरोध शून्य होने की जाँच अलग है। |

**पहला सुधार · देर से आया चयन और अस्वीकृत Send** — मूल `source/dist/chat-workspace.js` के `registerHandlers`, `commitChoice` और `sendSilentText` को वास्तविक `desktop-text-chat.js` सेवा से जोड़ा। नकली IPC, सेटिंग, चैट, attachment और provider इस्तेमाल किए। यह जानबूझकर बदले क्रम का परीक्षण है। असली Windows सत्र में ऐसा क्रम आने की आवृत्ति अज्ञात है।

1. Hydrogen / Low के बाद Helium / High की पुष्टि करें। अलग-अलग रन में पुरानी `chat:model-changed`, `chat:thinking-changed` या `voice-beta:config` सूचना भेजें।
2. स्क्रीन की स्थिति क्रमशः Hydrogen / High, Helium / Low, Hydrogen / Low हुई। Send पर तीनों में `staleSelection`, provider calls 0, `clearComposer` एक बार और त्रुटि की एक पंक्ति मिली। Refresh से Helium / High फिर सही हुआ। नमूना टेक्स्ट और attachment का संदर्भ चैट में रहे। इसे स्थायी डेटा हानि या गलत बिलिंग का प्रमाण न मानें।
3. इन मामलों के सुधार और स्थायी परीक्षण ऊपर की वर्तमान स्थिति में हैं।

### 19 दिसंबर · Project Test में लागू · Gemini टेक्स्ट चैट

[Chat View](../output/models-chat.png) · [AI Hub में मॉडल चुनें](../output/models-hub-menu.png) · [स्तर चुनें](../output/models-levels.png) · [छोटी विंडो](../output/models-hub-compact.png) · [6/6 रिपोर्ट](../output/models-full.log)। चित्रों में मॉडल, समय और टोकन नकली परीक्षण डेटा हैं।

**मालिक का निर्णय** — Gemini की paid API में भेजी गई टेक्स्ट चैट के लिए चुना मॉडल और चुना स्तर ही माँगा जाए। Auto का विकल्प नहीं है। Balanced का अर्थ Medium है।

| बटन | सहेजा मान | SDK में `thinkingConfig.thinkingLevel` |
|---|---|---|
| Low | `low` | `LOW` |
| Balanced | `medium` | `MEDIUM` |
| High | `high` | `HIGH` |

- मॉडल मेनू में Gemini ID या नाम से खोजें। Refresh से सूची फिर माँगें। मॉडल और स्तर की बचत पूरी होने तक लिख सकते हैं, Enter और Send रुकते हैं। विफलता पर दोबारा कोशिश या रद्द करें। सफलता के बाद भी खुद Send करें। पुष्टि के बिना draft अपने आप नहीं भेजा जाता।
- `chat:send-text` में सहेजे मॉडल और स्तर से मिलान होता है। पुराना चुनाव मिलने पर रुकें। Smart Router या Lite के पुराने नियमों से स्तर या मॉडल नहीं बदले जाते। API मना करे तो ऐप अपने आप दूसरी key, दूसरा मॉडल, कम स्तर या Web बंद करके अनुरोध नहीं दोहराता। शीर्षक स्थानीय बनता है। पहले से स्थानीय सरल उत्तर व कमांड स्थानीय रहते हैं।
- जवाब की पंक्ति में अनुरोध का मॉडल, स्तर और जहाँ उपलब्ध हो `usageMetadata` से टोकन देखें। नाम से सर्वर के अंतर्गत version की पुष्टि नहीं होती। टोकन का कोई नकली मूल्य न जोड़ें। [बजट और वास्तविक बिल](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) अलग हैं।
- उसी बॉक्स में फ़ाइल, मॉडल, स्तर, Web, Voice और Send/Stop हैं। मॉडल → Aa से 15/17/19/21, Compact, Wide और Reset देखें। मौजूदा थीम, Hub, पुरानी चैट और ड्राफ्ट रखें।

**मॉडल सूची कैसे बनती है**

1. शुरुआती सूची स्थानीय है। मेनू खोलने पर मुख्य प्रक्रिया पहले उपलब्ध Gemini key से [ListModels](https://aistudio.google.com/api-reference/models/list-models) पढ़ती है। 100 प्रति पृष्ठ, अधिकतम 20 पृष्ठ, पूरे अनुरोध के लिए 12 सेकंड। अधूरा परिणाम स्वीकार नहीं होता। कुंजी renderer में नहीं जाती।
2. `generateContent`, उपलब्ध होने पर text output, और सामान्य Gemini chat ID देखें। Helium जैसे नाम में version संख्या ज़रूरी नहीं। विशेष Live, TTS, image, embedding और पुराने 1.x/2.x मॉडल इस स्तर आधारित सूची से बाहर हैं। उपलब्धता और समर्थित स्तर का अंतिम निर्णय प्रदाता का है। नई ID अपने आप default नहीं बनती।
3. उसी session में key के अनुसार 24 घंटे का memory cache है। विफलता पर 60 सेकंड के लिए स्वतः पुनः जाँच रोकें। Refresh से तुरंत कोशिश कर सकते हैं। पुरानी सफल सूची पर stale संकेत, अन्यथा स्थानीय सुझाव। Custom array और `{gemini:[...]}` दोनों पढ़ें। चुनी या कस्टम ID प्रदाता की सूची में न मिले तो उसे पहचानें। Settings के Python फ़िल्टर को भी सुधारा है। उस समय दोनों सेवाओं का cache अलग था। अब सामान्य Gemini खाते में ऊपर वर्णित साझा सूची लागू है।
4. यह Chat View और AI Hub की डेस्कटॉप टेक्स्ट चैट के लिए है। Voice, मोबाइल, PC संचालन और अन्य सेवाओं का routing अलग है। Other API और My PC जानकारी के टैब हैं। भविष्य में #54 व #33/#29 के लिए अलग provider, अलग गोपनीयता सीमा, नई चैट का चुनाव और लोकल मोड में cloud fallback रोकने के परीक्षण रखें। अभी कोई नया प्रदाता जुड़ा नहीं है।

**जाँच** — [पहले छह असफल केस](../output/models-before.log) → [केंद्रित 34/34](../output/models-core.log) → पूरा Node 352/352, Python 77/77, समीक्षा 354 फ़ाइलें, Playwright और Setup पास। 26 आकार/दृश्य संयोजनों के अलावा नियंत्रित जाँच में Helium + Balanced + Web का payload `gemini-helium / medium / true` और नकली उत्तर में 128 टोकन देखे। वास्तविक खाते की सूची, paid generation, बिल, Windows scaling और डिवाइस [अलग जाँचें](PENDING_TESTS.md)। नीचे पुराने निष्कर्ष और पहला डिज़ाइन इतिहास के लिए हैं।

### 19 दिसंबर · ऐतिहासिक इंटरैक्टिव प्रीव्यू

[HTML खोलें](../output/Jasmine-Model-Preview.html) · [तकनीकी योजना और स्वीकृति परीक्षण](../output/Jasmine-Model-Plan.md) · [पोर्टेबल ZIP](../output/Jasmine-Model-Preview-Kit.zip) · [नया मॉडल मेनू](../output/Jasmine-Models.png)

यह उस समय का अलग डिज़ाइन प्रस्ताव है। एक साझा सूची और provider के अनुसार अलग backend रखना प्रस्ताव है। दूसरी कंपनी या My PC पर अलग चैट का डिफ़ॉल्ट पुरानी history, draft व attachment अपने आप बाहर जाने से बचाता है। My PC में क्लाउड fallback बंद रहेगा। पूरा offline ऐप बनने के लिए title, web, sync, remote, voice व background सेवाओं की भी अलग जाँच होगी।

11 आकारों में ऑफलाइन Chromium जाँच पास हुई। 7 फ़ाइलों वाला प्रीव्यू ZIP वर्तमान Review ZIP से अलग है। Gemini का लागू हिस्सा ऊपर देखें। मूल roadmap में #54 और #33/#29 का क्रम यथावत रखें।

### 19 दिसंबर · Gemini मॉडल कहाँ से आते हैं · बदलाव से पहले की जाँच

[Google की 18 दिसंबर 2026 की घोषणा](https://aistudio.google.com/docs/changelog#12-18-2026) के अनुसार Gemini Helium का API नाम `gemini-helium` है। यह Free व Paid पर `generateContent` और Interactions के लिए जारी हुआ। [मॉडल सूची](https://aistudio.google.com/docs/models) में भी यही ID है। [Gemini Live 1](https://aistudio.google.com/docs/models/gemini-live-1) अलग audio/video मॉडल है। किसी निजी key से पात्रता या वास्तविक उत्तर नहीं जाँचा।

| रास्ता | अभी क्या होता है | नकली प्रयोग |
|---|---|---|
| नीचे का चैट मेनू | `source/dist/chat-workspace.js` में `refreshModels` → `chat:get-models` → `source/electron/main.js` → `desktop-text-chat.js` में `getModels`। `CURATED_MODELS` में Hydrogen, Carbon, 3.8 Flash और 3.5 Flash Lite। सहेजा चयन और मान्य Custom array मिलते हैं। | बिना config चार। पहले से चुना Helium या flat array में वही ID देने पर पाँच। यह Google से live सूची माँगने का रास्ता नहीं है। |
| Settings में Gemini जाँच | `voice-beta-manager.js` में `checkProvider` → `/beta/models` → `resources/jasmine-voice/jasmine_voice/providers.py` में `_gemini_models`। Google की सूची के बाद `generateContent` और `_is_gemini_brain` दोनों ज़रूरी। | नाम का नियम version वाले नाम और कुछ latest aliases लेता है। `gemini-helium` अस्वीकृत। Hydrogen, Carbon, Neon, Argon, 3.8 Flash, 3.5 Flash Lite स्वीकार। Live 1 और 4 Live सही रूप से अलग रहे। |
| Custom | `main.js` का साझा डिफ़ॉल्ट provider के हिसाब से object है। चैट का reader सीधे array देखता है। | `{gemini:['gemini-helium']}` अनदेखा हुआ। मालिक की निजी फ़ाइल का प्रारूप अज्ञात। |
| चयन बनाम उपयोग | `gemini-models.js` में `routeChat` व fallback क्रम, `desktop-text-chat.js` में वास्तविक मॉडल। | Smart या fallback की वजह से प्राथमिकता बदल सकती है। यह मॉडल के सूची में न दिखने से अलग है। |

**मूल सुझाव, वर्तमान दायरा ऊपर है।** [Google के ListModels](https://aistudio.google.com/api-reference/models/list-models) की सभी pages से उपलब्ध मॉडल लें। `generateContent` और पाठ के लिए उपयुक्त क्षमता देखें। Live, TTS, image-only और embeddings अलग रखें। केवल नाम की संख्या से फ़िल्टर न करें। Settings और chat के लिए एक सूची, Refresh, अंतिम सफल समय, offline cache, सुरक्षित Custom merge, चयन और वास्तविक मॉडल का अलग संकेत रखें। कुंजी backend तक सीमित रहे। अकाउंट बदलने पर पिछली सूची लीक न हो। नया मॉडल खुद से default न चुनें। पुराने और नए thinking स्तर की संगतता देखें। मेनू में नया नाम दिखना वास्तविक API सफलता का प्रमाण नहीं है।

### 19 दिसंबर · नीचे की मॉडल पट्टी की समीक्षा · बदलाव से पहले के निष्कर्ष

`e963d586` पर `tests/interface_ui.py` का packed renderer, अस्थायी नकली IPC, दो नकली चैट और अलग Chromium इस्तेमाल किए। किसी वास्तविक प्रोफ़ाइल, माइक, फ़ाइल, मॉडल सेवा या API से परीक्षण नहीं किया। नीचे के प्रयोग एक बार चलाए गए। इन्हें पुराने 6/6 का हिस्सा न मानें।

[मौजूदा मेनू](../output/ui-bar-menu.png) · [लंबा ड्राफ़्ट](../output/ui-bar-draft.png) · [जवाब आते समय](../output/ui-bar-stop.png) · [लंबे कस्टम नाम](../output/ui-bar-custom.png) · [सेव विफल](../output/ui-bar-failure.png) · [चौड़ी चैट और खोज की सूचना](../output/ui-bar-wide.png) · [माप](../output/ui-bar-checks.json)

**पहले गलत सेटिंग से संदेश जाने का जोखिम हटाएँ।** `chat:set-model` की सफलता और बदलाव की सूचना देर से मिलने का नकली केस बनाया। Hydrogen से 3.8 Flash चुना, पुष्टि से पहले Enter दबाया। `chat:send-text` में Hydrogen गया। पुष्टि मिलने पर पट्टी में 3.8 Flash था, उत्तर की पंक्ति में 4 Hydrogen था। अलग प्रयोग में Low से High चुनकर पुष्टि से पहले Send क्लिक किया। अनुरोध में Low गया और बाद में पट्टी पर High आया। वास्तविक मशीन पर यह कितनी बार होता है, पता नहीं। यह Smart routing से अलग स्थिति है।

1. **सेव और Send** — `source/dist/chat-workspace.js` के `selectModel`, `selectThinking` और `sendSilentText` तथा `source/electron/main.js` के बदलाव events जाँचें। सेव लंबित होने पर चुना विकल्प और “सेव हो रहा है…” दिखाएँ। Enter और Send दोनों रोकें, Shift+Enter व टाइपिंग जारी रहें। असफलता पर पुराना चयन, draft व attachment सुरक्षित रहें और Retry मिले। पुराने या उलटे क्रम में आए परिणाम नया चयन न बदलें। बिना नए Send के कोई अनुरोध अपने आप न जाए।
2. **वास्तविक सेटिंग** — `source/electron/services/gemini-models.js` में Flash Lite पर ऐप Low/Med/High को क्रम से minimal/low/medium में बदलता है। यह ऐप की मैपिंग है। `desktop-text-chat.js` उत्तर में माँगा स्तर भेजता है। वर्तमान टैग आम तौर पर Low छोड़ देता है। मेनू में “तेज़ / संतुलित / गहन” के साथ वास्तविक मैपिंग दिखाएँ। Smart नीति, कम Lite दर, छोटी पहली Low चैट, बिना search और attachment वाले नमूने में `routeChat` ने Lite पहले रखा। Smart बंद करने पर चुना मॉडल पहले रहा। इसीलिए चयन और उत्तर में इस्तेमाल मॉडल अलग दिखाएँ। कारण दर्ज हो तभी उसे Smart या fallback कहें। स्थानीय कमांड को cloud model न दिखाएँ। इस UI काम में routing, दरें या सीमाएँ न बदलें।
3. **स्थिर जगह** — AI Hub में 1920×1020, 1366×768, 1280×720, 1024×700 और 960×640 पर सामान्य व Search ON पट्टी 39px ऊँची थी। Lite + High + Search ON के साथ जवाब आने पर 960 व 1280 में ऊँचाई 75px हुई। Voice और Stop नीचे गए पर दोनों के केंद्र पहुँच में थे। 1366 और 1920 में 39px ही रही। मॉडल सेव विफल होने पर 960 में 72px हुई। सुझाव है कि मैसेज बॉक्स के दाएँ Send की जगह ही Stop आए। Voice एक स्थान पर रहे। संकरी जगह में Low/Med/High को एक चयन में समेटें। मेनू खुलने पर विकल्प छिपें नहीं। लंबा ड्राफ़्ट भेजने पर textarea का स्वाभाविक छोटा होना अलग मापें।
4. **नाम और सूचना** — 960 में आठ नकली Custom मॉडल नामों का अंतर अंतिम अंक में था। नाम कटकर एक जैसे दिखे। End से अंतिम विकल्प पहुँचा। विकल्प को दो लाइन, अलग पहचान का अंतिम भाग तथा hover और keyboard focus पर पूरा नाम दें। मेनू में एक छोटी उपयोग पंक्ति और चयन का निशान रखें। Default और चयन को अलग रखें। Search ON अगले अनुरोध की पसंद है। नकली खोज विफलता पर उत्तर में पूरा संदेश दिखा पर पट्टी पर वही संदेश अधूरा था। उत्तर पर स्थायी “बिना वेब खोज” रखें और पट्टी पर दोहरी चेतावनी हटाने पर विचार करें। सेव विफलता में पूरा संदेश और Retry सुलभ हों।
5. **स्वीकृति** — धीमी सफलता, विफलता, timeout, तेज़ दो चयन, चैट बदलना, देर का event, Enter/Send/Retry, menu Tab व Escape, लंबे नाम, Search fallback, Voice और Stop जाँचें। 960, 1024, 1279/1280/1281, 1366, 1920 पर दोनों व्यू में पहले और बाद के y/height और hit tests मिलाएँ। किसी नई नेटवर्क कॉल की ज़रूरत नहीं। बिना अनुमति नया फीचर या Desktop अपडेट शुरू न करें।


**19 दिसंबर · पहला कदम** — पुराने बिल्ड `63c10431` पर [Node में 2 विफलताएँ](../output/ui-step1-before-node.log) और [मेनू के 8 विफल मामले](../output/ui-step1-before-packed.log) दोहराए। इस चरण में केवल नीचे के पहले दो सुधार लिए हैं।

1. **UI-07 · कीबोर्ड** — `closeOnFocusExit` अब पूरे Model या Attachment नियंत्रण से बाहर जाने पर संबंधित मेनू बंद करता है। Tab और Shift+Tab पर अगला फ़ोकस ब्राउज़र चुनता है। Escape पर फ़ोकस उसी बटन पर लौटता है। अंदर तीर, Home, End और माउस क्लिक से विकल्प इस्तेमाल कर सकते हैं। 960×640 व 1920×1020 पर दोनों दिशाओं की जाँच `tests/interface_ui.py` में जोड़ी है।
2. **UI-01 · मिले-जुले जवाब** — `formatReply` अलग-अलग पंक्तियाँ जाँचता है। उदाहरण में `1. **पहला**: - बात 2. **दूसरा**: - अगली बात` के बाद अगली लाइन का निष्कर्ष सूची से बाहर रहना चाहिए। `expandReplyLine` केवल स्पष्ट क्रम वाले खंड अलग करता है। पुराने संदेश, user का मूल पाठ, code fences, inline code, tables, साधारण गद्य और CRLF सुरक्षित रखने के टेस्ट हैं। अस्पष्ट स्वरूप के लिए अनुमान नहीं लगाया जाता।
3. **UI-09 · चैट बदलना** — सही नकली organization IPC के साथ दो चैट में अलग draft और देर से आए chunk की जाँच पास। इन मामलों को स्थायी पैकेज टेस्ट में जोड़ें। Quit/restart और बड़ी history का render समय अभी अलग जाँचना है।
4. **वैकल्पिक** — मौजूदा डिफ़ॉल्ट रखते हुए टेक्स्ट आकार, पंक्ति दूरी और पढ़ने की चौड़ाई के विकल्प तथा Reset पर विचार करें।

मालिक पहले Chat View और AI Hub को पढ़ने और इस्तेमाल करने में आसान बनाना चाहते हैं। दोनों में वही बातचीत है। मुख्य काम उत्तर की संरचना, स्क्रीन की जगह, छोटे आकार में नियंत्रण, सही कॉपी, स्क्रॉल और टाइपिंग है। काली पृष्ठभूमि, Cyan रंग, Jasmine का चित्र और Visual Hub बनाए रखें। इस योजना में MIS को कोई अलग उत्पाद नहीं माना गया है। मालिक ने पूरे इंटरफ़ेस का संदर्भ दिया है। अलग MIS मॉड्यूल की पुष्टि नहीं हुई।

- पहले `AGENTS.md`, `AI_INSTRUCTIONS.md`, `PROJECT_HANDOVER.md` और [START_HERE](START_HERE.md) में वर्तमान निर्देश और इस दस्तावेज़ में UI-01 से UI-10 देखें। चरण बदलने और रुकने पर तारीख़, हिस्सा, सबूत, विफलता और अगला कदम केवल लाइव लॉग में लिखें। इस दस्तावेज़ में स्वीकृति की शर्तें रखें।
- सबसे पहले नीचे की नयी तालिका में बची हुई जाँच देखें। अनुभाग 1–3 में पुराने बिल्ड पर मिले दोष और मूल स्वीकृति शर्तें हैं। इन्हें नए बिल्ड के खुले दोष न समझें। मूल रोडमैप की गिनती नहीं बदली है।
- पहली जाँच का आधार Project Test v3.14.0 `c84ebc5d982a866dec5203f5e06ec8e44ac060450189503206ad6ba6cbbddfe3` है। Installed Desktop v3.12.0 `56770b849bd845ad725bc0f0b1fdfd2e1d416f5228737ad4a2932abcd3bb1092` है। `MATCH=False` अपेक्षित है। पिछले S1–S3 हल हैं। इस UI जाँच को पुराने 6/6 रन का हिस्सा न गिनें।
- **रोक** — मालिक की निजी चैट, फ़ाइल, clipboard, माइक, चेहरे का डेटा, खाते, API कॉल, live Voice या Desktop इंस्टॉल को परीक्षण का साधन न बनाएँ। नया UI केवल Project Test में जाए। मालिक के डेमो और अलग अनुमति तक Desktop और Phase 3 रुके रहें।

## पिछले बिल्ड e963d586 में क्या बदला

[पिछला बिल्ड e963d586 · 6/6 पास](../output/ui-step1-final.log) · Node 345/345, Python 76/76, 352 review files, चार UI जाँचें और Setup 4,633/18 पास। [नए बिल्ड का कृत्रिम हिंदी उदाहरण](../output/ui-step1-answer.png) · [पिछले बिल्ड की रिपोर्ट](../output/ui-project-final.log)। नीचे के मूल layout चित्र पिछली जाँच के हैं।

[Chat View का नमूना](../output/ui-preview-chat.png) · [AI Hub का नमूना](../output/ui-preview-hub.png) · [960×640 पर AI Hub](../output/ui-fixed-hub960x640.png) · [960×640 पर Chat View](../output/ui-fixed-chat960x640.png)

चित्र कृत्रिम बातचीत से बने हैं। पहले दो नमूने सोर्स के हैं। छोटे आकार की छवियाँ पैकेज की UI जाँच से आती हैं। मूल दोनों निजी स्क्रीनशॉट या मालिक की चैट इस रिपोर्ट में नहीं हैं।

| दृश्य | पुरानी जगह | नई जगह | माप |
|---|---:|---:|---|
| Chat View 1920×1020 | 786 | 946 | उत्तर की अंदरूनी चौड़ाई, CSS px |
| AI Hub 1920×1020 | 544 | 653 | उत्तर की अंदरूनी चौड़ाई |
| AI Hub 960×640 | 200 | 480 | पूरा चैट पैनल |
| AI Hub 960×640 | 114 | 396 | उत्तर की अंदरूनी चौड़ाई |
| AI Hub 960×640 | 78 | 342 | टाइपिंग की जगह |

| हिस्सा | इस चरण का परिणाम | सीमा और अगली जाँच |
|---|---|---|
| UI-01 | [14 नमूने](../output/ui-fixed-format.json) दोनों रास्तों पर देखे। शीर्षक, असली पैराग्राफ, एकल newline, सूची, टेबल और code की जाँच हुई। एक पंक्ति में दो स्पष्ट क्रमांकित बोल्ड शीर्षक और उनके बाद डैश हों तो सूची बनती है। दिखाई दे रहे response steps से Copy, Read, export, preview और search को पाठ मिलता है। | बिना स्पष्ट निशान वाले वाक्य का अर्थ अनुमान से नहीं बदलता। मूल चैट रिकॉर्ड जस के तस हैं। नए उत्तरों के लिए साफ़ Markdown का निर्देश दिया है। असली मॉडल का परिणाम नहीं मापा। |
| UI-02 | हल्का सामान्य टेक्स्ट, 17/16px, हिंदी fallback, अलग heading, bullet, पैराग्राफ की दूरी और साफ़ action रंग। | Windows पर अलग फ़ॉन्ट, High Contrast और असली scaling देखें। |
| UI-03–05 | Chat View का कॉलम अधिकतम 1000px, Hub में दोनों पैनल उपलब्ध जगह के अनुसार। मध्य में कम जगह होने पर चित्र और Visual Hub का prompt अलग पंक्तियों में आते हैं। header के नियंत्रण छोटी जगह में भी पहुँच में हैं। | 13 आकारों पर दोनों दृश्य। 960×640 से छोटे आकार अतिरिक्त दबाव की जाँच हैं। snap, दो मॉनिटर और पुरानी drag preferences असली विंडो में देखें। |
| UI-06 | अंत पर resize का अंतर 0px रहा। 28 और 38 अनुच्छेद के बाद ऊपर पढ़ते समय 52 और अंतिम 55 तक अपने आप नीचे नहीं गया। Jump फिर अंत पर गया। | [अलग प्रयोग](../output/ui-fixed-anchor.json) में छह माप, 20 बार view switch और 20 बार menu खोलने के बाद पैराग्राफ 13 का offset 0px रहा। असली चित्र देर से लोड होने और window restore पर जाँचें। |
| UI-07 | Shift+Enter, composing Enter, लंबा draft, दृश्य बदलने पर टेक्स्ट, keyboard menu, Escape, Copy और नकली speech। Send, Voice और attachment के केंद्र पर hit test। | असली हिंदी IME, फ़ाइल picker, live mic और फ़ोन अलग हैं। |
| UI-08 | Ctrl+K, हिंदी खोज, पुराना सारांश छिपा रहना, Chats, Projects, World और Notes से Chat पर वापसी। | नीचे दी गई modal/focus, floating और अलग विंडो वाली सूची अभी मैनुअल है। असली कैमरा या बाहरी संदेश नहीं भेजे। |
| UI-09 | 0/1/500/5000 नकली संदेशों में export गिनती व मूल JSON के समान रहने की जाँच। J34 की अलग विफलता का कारण `window` था। `globalThis` पर पुराना टेस्ट बिना छेड़े पास हुआ। | यह वास्तविक app restart, 5000 संदेशों की render गति या memory leak की जाँच का प्रमाण नहीं है। |
| UI-10 | `tests/interface-layout.test.cjs` और `tests/interface_ui.py --packed` अब `Verify-All-Tests.cmd --quiet` में आते हैं। | [बाकी परीक्षण](PENDING_TESTS.md) और अलग Desktop अनुमति। |

**दोहराने की विधि** — प्रोजेक्ट रूट में `node --test tests/interface-layout.test.cjs` और `python -B -X utf8 tests/interface_ui.py --packed` चलाएँ। PowerShell में वैकल्पिक `$env:JASMINE_UI_SHOTS='1'` से PNG बनते हैं। [पुराना परिणाम](../output/ui-baseline.log) और [नए रन का लॉग](../output/ui-step1-final.log) में क्रम से दृश्य, उत्तर की चौड़ाई, textarea की चौड़ाई और अंत से दूरी है। tests में ASAR से पढ़ी UI फ़ाइलें source से मिलती हैं। Chromium में केवल टेस्ट के लिए mount और IPC नकली हैं। उत्पादन का splash, login और device startup अलग जाँचना है।

## 1. पहली जाँच का तरीका और प्रमाण

मालिक की तस्वीर `214303` में Chat View, `214254` में AI Hub और दाईं तरफ वही लंबा उत्तर है। दोनों में शीर्षक और क्रमांक सामान्य वाक्य से जुड़े हैं। लंबे नाम कई पंक्तियों पर जाते हैं। Chat View में बगल की जगह बहुत बड़ी है। Hub में वही टेक्स्ट घना है और सबसे ऊपर आंशिक पंक्ति दिखती है। यह पंक्ति केवल स्क्रॉल की स्थिति से भी दिख सकती है। मूल बातचीत की जानकारी और तस्वीरें इस योजना में कॉपी नहीं की गईं।

**चलाकर जाँचा** — Playwright के अलग Chromium में `source/dist` के वर्तमान React, CSS, sidebar व chat-workspace चलाए। सिर्फ़ स्मृति में टेस्ट के लिए मुख्य स्क्रीन का घटक `Qq` और अलग से चैट घटक `vze` माउंट किए। असली startup, खाते, Electron IPC, माइक और नेटवर्क की जगह नकली डेटा व स्थानीय जवाब थे। स्थानीय टेस्ट origin से केवल अपनी static files मिलीं। बाहरी अनुरोध और WebSocket बंद रखे। Windows की सेटिंग और ऐप की मूल फ़ाइलें नहीं बदलीं। परीक्षण में HTML शैली, आकार, केंद्र पर क्लिक पहुँच, नकली क्लिक और स्क्रीनशॉट अलग-अलग जाँचे गए।

**सीमा** — मालिक का Gemini उत्तर किस चरण में जुड़ा, निजी रिकॉर्ड पढ़े बिना तय नहीं होता। इस जाँच ने प्रस्तुतिकरण की खामियाँ और सुधार की दिशा साबित की। वास्तविक Windows scaling, Electron फ्रेम, DPI, IME, वास्तविक GPU, फ़ाइल संवाद, माइक्रोफ़ोन, लॉगिन और दूसरी स्क्रीन अलग जाँचें हैं। पूर्ण ऐप चलाकर डिवाइस स्वीकृति का दावा नहीं है। टेबल में CSS px हैं। 1920×1020 से Windows टास्कबार के ऊपर का क्षेत्र दर्शाया। 960×640 मुख्य BrowserWindow की न्यूनतम सीमा है। उससे छोटे आकार केवल अतिरिक्त जाँच हैं।

| स्थानीय प्रमाण | कैसे पढ़ें |
|---|---|
| [लेआउट](../output/ui19-layout.json) · [नई विंडो से तुलना](../output/ui19-cold.json) | दोनों व्यू में 11 अलग आकार और फिर मूल आकार पर वापसी। प्रत्येक तत्व में x, y, चौड़ाई, ऊँचाई, अंदर की अतिरिक्त चौड़ाई और केंद्र पर क्लिक पहुँच 1/0 है। null का मतलब उस लेआउट में बॉक्स नहीं मिला। |
| [टेक्स्ट के 14 मामले](../output/ui19-format.json) · [एक्शन](../output/ui19-actions.json) | दोनों संदेश प्रकारों पर सात नमूने। असमान text और steps जानबूझकर दिए। Copy और Read के लिए नकली clipboard और speech का उपयोग हुआ। |
| [स्क्रॉल व टाइपिंग](../output/ui19-controls.json) · [नेविगेशन](../output/ui19-extra.json) · [मॉडल](../output/ui19-menu.json) | असफल नकली सेटिंग सेव और सफल नकली सेव अलग रन हैं। Notes की पहली खोज असफल थी। दूसरी में सीधे सही बटन से खुला। |
| [Visual Hub](../output/ui19-visual.json) · [अन्य पैनल](../output/ui19-hub-checks.json) · [अलग खोलकर दोबारा](../output/ui19-hub-isolated.json) | केवल UI। समय सीमा ख़त्म होने को असफल उत्पाद परीक्षण मानने से पहले अलग रन जाँचें। |
| Chat View [1920](../output/ui19-chat-1920.png) · [1366](../output/ui19-chat-1366.png) · [960](../output/ui19-chat-960.png) | कृत्रिम लंबे जवाब के साथ पुनरुत्पादन। |
| AI Hub [1920](../output/ui19-hub-1920.png) · [1366](../output/ui19-hub-1366.png) · [960](../output/ui19-hub-960.png) · [मॉडल मेनू 960](../output/ui19-model960.png) | चित्र में टेस्ट डेटा है। मॉडल के नाम और मोड मालिक की तस्वीर से भिन्न हो सकते हैं। |

ये प्रमाण स्थानीय `output/` में हैं। Review ZIP में मूल तस्वीरें या स्थानीय रन नहीं डालें। नीचे दोहराने के निर्देश दिए हैं।

## 2. आकार बदलने पर क्या हुआ

| उपलब्ध क्षेत्र | Hub में चैट पैनल | उत्तर का अंदरूनी भाग | टाइप करने की जगह | Chat View में उत्तर | खास बात |
|---|---:|---:|---:|---:|---|
| 1920×1020 | 630 | 544 | 492 | 786 | Sidebar अंदर 398, चित्र 420। Chat View पैनल 1472 में मैसेज और composer की सीमा 840। |
| 1920×1080 | 630 | 544 | 492 | 786 | चित्र 447। ऊँचाई मिलने पर बढ़ता है। |
| 1600×900 | 630 | 544 | 492 | 786 | Visual Hub इनपुट मात्र 31px। |
| 1536×816 | 630 | 544 | 492 | 786 | चित्र 322 और Visual इनपुट 161। |
| 1366×768 | 506 | 420 | 368 | 786 | Resize के बाद अंत तक 234px का फ़ासला। |
| 1280×720 | 420 | 334 | 282 | 786 | Visual इनपुट पहले नीचे था। स्क्रॉल से मिला। |
| 1024×700 | 224 | 138 | 86 | 786 | Sidebar ड्रॉअर। ऊपर .md निर्यात, व्यू बदलना और कई बटन पहुँच से बाहर। |
| 960×640 | 200 | 114 | 78 | 786 | चित्र 380। Visual Hub के अंदर स्क्रॉल क्षेत्र की ऊँचाई 46। मेनू का दायाँ सिरा खिड़की से बाहर। |
| 800×650 / 768×640 | 200 | 114 | 78 | 682 / 650 | अतिरिक्त परीक्षण। |
| 740×600 | — | — | — | — | `hidden md:flex` की सीमा के नीचे चैट क्षेत्र नहीं मिला। सामान्य Windows न्यूनतम सीमा के बाहर। |

**मतलब** — छोटे आकार पर समस्या सिर्फ़ अक्षरों की नहीं है। 960 पर 200 की चैट में सजावट और padding के बाद 114 बचते हैं। टेक्स्ट छोटा करके यह हल नहीं होगा। बड़े आकार पर पूरी खाली जगह भरने से भी बहुत लंबी लाइनें बनेंगी। पहले पैनल में जगह बाँटें, फिर पठन चौड़ाई तय करें।

## 3. क्या मिला और ठीक करने का क्रम

**P0** में ज़रूरी काम रुकता है या गलत टेक्स्ट मिल सकता है। **P1** में पढ़ना और नियमित काम कठिन होता है। **P2** में अतिरिक्त सुविधा आती है। ये प्राथमिकताएँ इस समीक्षा की सिफ़ारिश हैं। नीचे लिखे माप स्वीकृति के प्रस्ताव हैं। मालिक के ऐप पर लागू परिणाम ऊपर के माप हैं।

### UI-01 · उत्तर, Markdown और सही सामग्री · P0

**देखा** — साधारण `text` व `steps[].content` दोनों में सही नमूना `H2, DIV, DIV, OL, UL` बना और 4 सूची आइटम मिले। एक ही पंक्ति में `1. **शीर्षक**: - बात 2. ...` देने पर एक DIV और शून्य सूची आइटम। एक सामान्य newline स्पेस में सिमटती है। दो trailing spaces वाली hard break से एक BR और blank line से अलग पैराग्राफ मिला। CRLF, हिंदी, दशमलव, वर्ज़न, टेबल, लंबा URL और fenced code भी जाँचे। लंबे code में स्थानीय horizontal scroll की गुंजाइश 450/470px थी, पूरे उत्तर में अतिरिक्त चौड़ाई 0 थी।

**दूसरी खामी** — कृत्रिम संदेश का `text` “एक छोटा उदाहरण” और response step “दो बातें” था। दिखाई दिया step, जबकि नकली Copy और Read को `text` मिला। अलग [export प्रयोग](../output/ui19-stream.json) में भी `summary-A` आया, `visible-B` नहीं। असली चैट में ये फ़ील्ड हमेशा भिन्न हैं, ऐसा प्रमाण नहीं है। यह अंतर मिले तो उपयोगकर्ता को गलत जवाब कॉपी होने का जोखिम है।

**कहाँ काम करें**

1. `source/dist/assets/index-DvzbtQSu.js` में `data-jasmine-msg-id`, `type: response`, `markdown-container`, `jinline-code` और `MessageActionBar` खोजें। इस बिल्ड में `HBe/iBe`, `xre`, `xBe/nBe` उपयोगी संकेत हैं। अगली bundling में नाम बदल सकते हैं। पहले देखें क्या मूल editable component उपलब्ध है। बड़े minified bundle को अपने आप दोबारा format न करें।
2. `source/dist/chat-workspace.js` के `getMessageText`, `copyMessage`, `toggleReadAloud`, `formatChatMarkdown` और streaming update की तुलना करें। `source/electron/services/desktop-text-chat.js` में delta जोड़ने से final reply तक, फिर save, reload, Voice response steps और mobile merge में कृत्रिम newline counts मिलाएँ। सिर्फ़ synthetic IDs, lengths और assertion रखें। असली जवाब लॉग न करें।
3. एक ही उत्तर का display, Copy, Read, regenerate context और .md का आधार तय करें। जब स्क्रीन response steps दिखाती है, केवल दिखने वाले उत्तर-अंश उसी क्रम में लें। चरण अनुपलब्ध हों तो विश्वसनीय text/content fallback लें। शब्द दो बार न जोड़ें। tool call, hidden message, system, निजी reasoning या अस्थायी status को कभी उत्तर में न मिलाएँ। Read के लिए उसी आधार पर code और Markdown के मौजूदा सफ़ाई नियम रखें। Export में hidden और अधूरी stream वाले संदेशों के मौजूदा फ़िल्टर सुरक्षित रहें।
4. पहले पता लगाएँ कि नई लाइन कहाँ खोई। सही Markdown पहले ही काम करता है। स्क्रीन पर जुड़ी संख्या देखकर सभी अंकों और डैश से पहले newline डालना गलत होगा। यदि मूल उत्तर ही सपाट है तो आगे के लंबे उत्तर के निर्देश में अलग headings, blank lines और सूचियाँ माँगें। पुराने संदेश के लिए केवल सुरक्षित प्रस्तुति परत पर विचार करें। CSS से एक पंक्ति के अंदर अर्थ निकालना संभव नहीं। कोई history migration नहीं।
5. टूल वाले और साधारण जवाब में एक ही spacing अनुबंध रखें। इस बिल्ड में paragraph renderer DIV देता है। केवल `.markdown-container p` बदलने पर असर छूटेगा। अलग semantic paragraph या स्पष्ट paragraph class जाँचें। nested list, table, link, copy-code और streaming cursor सुरक्षित रखें।

**पास** — स्क्रीन, clipboard और .md में एक ही उत्तर का सही क्रम और सामग्री। Read में वही अर्थ। अलग शीर्षक, सूची, nested bullets और पैराग्राफ दिखें। `3.14`, `v3.14.0`, तारीख़, फ़ाइल पथ, `-I -S`, URL, गणित, code और डैश वाले नाम न टूटें। चलती स्ट्रीम, पूरी स्ट्रीम और सहेजने के बाद फिर खोलने के परिणाम मिलें। पुराने डेटा की सामग्री अपरिवर्तित रहे।

### UI-02 · फ़ॉन्ट, दूरी और कॉन्ट्रास्ट · P1

- साधारण उत्तर का computed font 19px / 30.875px और step उत्तर 18px / 29.25px है। दोनों का computed weight 400 मिला। paragraph margin 12px और 10px था। इसलिए तस्वीर में भारी दिखने वाले सभी अक्षरों को `font-weight:bold` मानना ठीक नहीं। Windows में लोड हुआ वास्तविक font face, हिंदी fallback, synthetic bold, अक्षर-spacing और अलग themes पर भी जाँचें।
- `source/dist/chat-workspace.css` में `.jmsg-actions` की सामान्य opacity 0.52 है। `.jact-btn` 11px, समय 10.5px और सोच के विकल्प 10.5px हैं। अनुमानित `#0b141a` पृष्ठभूमि पर `#8eb4c9` को 52% मिलाने से लगभग 3.1:1 बनता है। यह अनुमान है। असली gradient, hover, disabled, timestamps और प्रत्येक theme में final composited रंग मापें।
- शुरुआत के लिए 16–17px body, 1.55–1.65 line height, 400–450 सामान्य weight, 600–700 emphasis, 20–22px मुख्य शीर्षक, 18–19px उपशीर्षक, 14–15px inline code, 13–14px पढ़ने योग्य controls, 14px sidebar नाम, 12–13px preview। पैराग्राफ 12–16px, शीर्षक के पहले 18–24px, बाद में 8–12px, सूची 6–8px। बहुत छोटा उत्तर अनावश्यक खाली जगह न ले। हिंदी में ि, ी, ु, ् और संयुक्ताक्षर न कटें।
- प्रस्तावित लक्ष्य सक्रिय छोटे टेक्स्ट पर कम से कम 4.5:1 और बड़े अक्षर, focus तथा आवश्यक आइकन पर 3:1। hover के बिना बटन पहचान में आएँ। disabled स्थिति रंग के साथ आइकन/लेबल से अलग हो। keyboard focus स्पष्ट रहे। ऐप-व्यापी text scale विकल्प बाद का वैकल्पिक काम है।

### UI-03 · Chat View की चौड़ाई और sidebar · P1

- `chat-workspace.css` में `.jchat-wide .jchat-stage-inner`, `.jcomposer-stage` और `.jchat-scroll > *` की 840px सीमा है। 1920 पर 1472 में 840 बचते हैं, लगभग 316px प्रति तरफ़। फ़ोटो में करीब 816px का कार्ड, अंदर 786px और 840px सीमा अलग-अलग माप हैं।
- पहले एक साझा content width से उत्तर, तारीख, टूल स्टेप, स्रोत, footer और composer को align करें। बड़े मॉनिटर पर 960 और 1040px विकल्प की तुलना करें। लंबी गद्य पंक्तियों को अलग अधिकतम सीमा देकर हिंदी/अंग्रेज़ी पढ़ने का परीक्षण करें। छोटे आकार में उपलब्ध चौड़ाई घटाकर दोनों तरफ़ 12–24px सुरक्षित जगह रखें। छोटे संदेश को जबरन पूरी चौड़ाई न दें।
- `sidebar.js` और `sidebar.css` में पहले से `.jresize`, collapse rail और 1280 से नीचे drawer है। दोनों divider drag दोहराए। बायाँ अंदर 398 से 340 और दायाँ 630 से 717px हुआ। दूसरी drag प्रणाली न जोड़ें। 280–600 की मौजूदा सीमा, कम जगह में वापसी, double-click reset, keyboard विकल्प, प्राथमिकता सहेजना और वापस खोलना जाँचें। हिंदी नाम, लंबा प्रोजेक्ट और खोज के दौरान मेनू तथा समय न छिपें।

### UI-04 · AI Hub, चित्र और Visual Hub · P0

- 960 पर 380px का चित्र और 200px चैट पैनल असंतुलित हैं। 1600 पर Visual Hub का prompt केवल 31px चौड़ा रहा। अलग-अलग आकार में 6/6 बार सीधे क्लिक या आवश्यक scroll के बाद कृत्रिम हिंदी टेक्स्ट भर सका। इसीलिए समस्या प्रभावी जगह और आसानी से ढूँढ पाने की है। 960 पर Visual Hub की 46px आंतरिक ऊँचाई में महत्वपूर्ण सामग्री शुरू में बाहर रही।
- समाधान की प्राथमिकता CHAT व Chat View वापसी, संदेश लिखना, Voice और START AI, फिर चित्र। Memory, Skills, Character और Settings भी उपलब्ध रहें। चित्र का aspect ratio और बटन की जगह अलग रखें। उपलब्ध जगह घटते ही compact hero, छोटा चित्र और Visual Hub के लिए एक स्पष्ट खुलने-बंद होने वाला भाग आज़माएँ। बटन और फ़ोकस चित्र के नीचे न छिपें। पर्दे का आकार बदलने पर कोई Voice या gesture काम अपने आप शुरू न हो।
- Visual prompt और Draw Live / Voice + Draw एक साथ न समाएँ तो इनपुट अलग पूरी पंक्ति पर और बटन अगली पर ले जाएँ। लगभग 200px उपयोगी prompt चौड़ाई लक्ष्य। prompt और multiline हिंदी टाइपिंग के बीच suggestion, Library और expand तक पहुँच बनी रहे। 1366 और नीचे wheel व keyboard से रास्ता जाँचें।

### UI-05 · Resize, छोटी विंडो और Windows scaling · P0

- `source/electron/main.js` में `minWidth: 960` और `minHeight: 640` हैं। renderer में `currentLeftWidth`, `currentRightWidth`, `startResizingRight`, `jchat-wide`, `data-tour=right-panel` और `md:flex` देखें। मौजूदा गणना में लगभग 800px आरक्षित रखने का संकेत है। runtime में उपलब्ध पैनल की वास्तविक चौड़ाई पर निर्णय करें।
- 1024 पर System logs, export, Chat View और Hide panel की केंद्र पहुँच विफल थी। 960 पर History भी पहुँचा नहीं। मॉडल मेनू x=770 से 998 तक गया, अर्थात 38px स्क्रीन से बाहर। दाएँ किनारे का hit test विफल हुआ। `+` के तीन आइटम की DOM सीमा x=608–876 में थी। DOM के अंदर होने के बाद भी parent clipping और click अलग जाँचें।
- सुझाया नियम — सामान्य तीन कॉलम तभी जब ड्रॉअर/साइडबार, केंद्र और दायाँ चैट बजट साथ समाएँ। चैट 420–480px से नीचे पहुँचने लगे तो केंद्र compact करें। फिर भी कम हो तो एक समय में Chat या Hub का पूरा पैनल और हमेशा दिखता switch रखें। 960×640 पर Chat View से वापसी बिना resize संभव हो। 1280 के आसपास 1279/1280/1281 अलग जाँचें। किसी उपयोगकर्ता की स्थायी पसंद को अस्थायी resize से न लिखें।
- Header में प्राथमिक बटन रखें और बाकी सुलभ More मेनू में दें। मेनू को viewport की ऊपरी, निचली और दोनों पार्श्व सीमाओं के अंदर position करें। `min-width:0`, `min-height:0` और scroll owner तय करें। केवल overflow छिपाना सुधार नहीं है।
- पूरी matrix को 100%, 125%, 150%, 200% पर Windows में, अलग DPI वाले दो मॉनिटर पर, maximize/restore और snap में जाँचें। उपलब्ध CSS width व height भी लिखें। Chromium का बदला viewport Windows scaling का प्रमाण नहीं है।

### UI-06 · Scroll और जवाब का स्थान · P0

- [नकली स्ट्रीम](../output/ui19-stream.json) में 28 और 38 अनुच्छेद तक अंत का फ़ासला शून्य रहा। 600px ऊपर पढ़ते समय scrollTop 1064 था, 52 और अंतिम 55 अनुच्छेद पर भी 1064 रहा। New messages क्लिक करने के बाद 4px बचे। इस व्यवहार को बनाए रखें।
- वही लंबे संदेश resize करते समय Hub में अंत का फ़ासला 1366 पर 234px, 1280 पर 549px और 960 पर 3716px हुआ। कोई नया संदेश नहीं जोड़ा था, फिर भी New messages आया। Jump के बाद शून्य। ऊपर स्क्रॉल करने पर तारीख और पहला संदेश header के नीचे सही दिखे। मूल तस्वीर में ऊपर की कटी पंक्ति को स्थायी clipping मानने का प्रमाण नहीं है।
- Hub → Chat View में scrollTop 640 ही रहा पर अगले heading का सापेक्ष स्थान 351 से 293px हुआ। लौटने पर 351px। सिर्फ़ समान scrollTop को समान पढ़ने की जगह न मानें। 
- `.jchat-scroll` का एक मालिक रखें। resize, दृश्य बदलने, sidebar खोलने, चित्र लोड होने और composer की ऊँचाई बदलने से पहले माप लें। पहले अंत पर हो तो layout स्थिर होने के बाद अंत ±8px रखें। ऊपर पढ़ रहे हों तो संदेश ID और उसी उत्तर में निकटतम block व उसका viewport offset बचाएँ। हर token पर smooth scroll न करें। नई सामग्री और केवल reflow के लिए अलग स्थिति रखें।
- पास होने के लिए wheel, touchpad, PageUp/Down, Home/End, Shift+Tab, jump, scrollbar drag, thread बदलना, खाली और 500 संदेश तथा table/code को जाँचें। नया जवाब पढ़ने के बीच ऊपर से नीचे न खींचे। jump, footer या composer किसी पंक्ति का एकमात्र दृश्य भाग स्थायी रूप से न ढके। अलग चैट में पुराना anchor न पहुँचे।

### UI-07 · टाइपिंग, एक्शन और keyboard · P0/P1

| मामला | इस जाँच में क्या हुआ | आगे पास होने की शर्त |
|---|---|---|
| हिंदी टाइपिंग और Send | Shift+Enter से दूसरी लाइन बनी। व्यू बदलने पर दोनों लाइनें बचीं। Enter ने नकली `chat:send-text` बुलाया। | Windows हिंदी IME में candidate चुनने वाला Enter संदेश न भेजे। compositionend के बाद एक बार ही send हो। खाली और केवल space पर send बंद हो। |
| लंबा draft | 25 लाइनों में अंदर 781px, दिखने में 200px। Tab से Add और Shift+Tab से Voice मिला। | 960×640 में भी typing caret, आखिरी लाइन, +, Send/Stop और chat का उपयोगी भाग साथ मिलें। बड़े paste, undo, Esc और focus वापसी जाँचें। |
| फ़ाइलें | `+` में Upload, Photos और Clipboard दिखे। Esc से बंद हुआ। | असली निजी फ़ाइल न चुनें। कृत्रिम 0/1/5/6 फ़ाइलें, लागू आकार सीमा से कम/बराबर/अधिक, दुहराए नाम, unsupported format, cancel, remove, preview, drag/drop और error के बाद draft बचना जाँचें। |
| मॉडल, Low/Med/High और Search | नकली save असफल होने पर पिछली setting रही। सफल प्रतिक्रिया पर तीनों विकल्प और Gemini 3.8 Flash चुने। Search off → on → off हुआ। | menu 960 पर पूरा दिखे। keyboard, reload और असफल save पर सही label रहे। UI चयन को असली API कॉल का प्रमाण न मानें। |
| Copy, Edit, Read, Regenerate | Edit में Save & Resend और Cancel मिले। Regenerate ने नकली नया heading और सूची दिखाई। नकली Read और Copy का अंतर UI-01 में है। | सही user/assistant जोड़ी, केवल एक अनुरोध, old reply सुरक्षित, अधूरा संदेश और retry जाँचें। नकली speech में Stop और दूसरी चैट पर cancel जाँचें। |
| बटन | Copy 42×21, Regenerate 84×21, Read 59×21, logs 18×18, मॉडल 138×24, विकल्प लगभग 33–37×18, + 34×34, Send 36×36 थे। | नियमित controls 32px या अधिक प्रभावी ऊँचाई, छोटे आइकन का कम से कम 24×24 उपयोगी क्षेत्र लक्ष्य। क्लिक क्षेत्र पड़ोसी पर न चढ़े। नाम, tooltip, फ्रेम के drag क्षेत्र, focus और हर अवस्था में hit test जाँचें। |
| Voice और Stop | Voice बटन का स्थान और Tab पहुँच देखी। इस रन में असली Voice, भुगतान या रिकॉर्डिंग शुरू नहीं हुई। | नकली delayed request पर Stop, repeated click, offline, mic denied, reconnect, permission change, lock और conversation switch अलग परीक्षण हों। वास्तविक माइक मालिक के डेमो पर। |

### UI-08 · पूरा इंटरफ़ेस और आसपास की विंडो · P1

| क्षेत्र | प्रमाण और शेष जाँच |
|---|---|
| बायाँ पैनल | Chats, Projects और World खोले। खोज में मिलान और खाली परिणाम आए। Collapse और Expand चला। Ctrl+K, हिंदी खोज, pin/archive, context menu, project rename, drawer outside click, Esc और focus वापसी अलग जाँचें। मौजूदा sidebar hook क्रम 0–11 और `tests/phase4-existing.test.cjs` बनाए रखें। |
| शीर्ष बार और chat header | Notes टैब खोलकर Chat पर वापस आए। नकली खाते में Notes का sign-in संकेत आया। Theme, Explore और Feedback खुले। वास्तविक feedback नहीं भेजा। New session, History, System logs, .md, Floating, Awareness, Support, window controls और keyboard नाम हर आकार पर जाँचें। बाहरी सेवाएँ mock रखें। |
| Memory, Skills, Character, Setting | 2C में सूची, Settings tabs, Skills, offline Memory, Feedback और Theme के Esc/बंद, Tab और focus पर जाँच। Character का अपना Back और वास्तविक Memory का मूल नियंत्रण सुरक्षित रखा। Live data, submit/save, edit discard, nested prompts, busy और backdrop की जाँच अलग है। |
| Voice व Visual | New/Classic, Start AI, Gesture, Visual, Draw Live, Voice + Draw, Library और full screen के लिए idle, busy, error और offline अवस्था देखें। Gesture का offline दृश्य खोला। कैमरा या कंप्यूटर नियंत्रण सक्रिय नहीं किया। अंगूठे/माउस के संकेत, consent और Stop का परीक्षण अलग स्वीकृत वातावरण में हो। |
| Tray व सहायक पैनल | `source/electron/services/` में `plugins`, `capabilities`, `actions`, `permissions`, `preview`, `sandbox`, `health`, `updater` के `panel.html` और `documents`, `studio` के `index.html` देखें। हर पैनल पर लंबा हिंदी नाम, empty/error, scroll, छिपे Apply/Cancel, keyboard और 125–200% जाँचें। मौजूदा plugin व document automation को सभी पैनलों की स्वीकृति न मानें। |
| Login, FaceLock, onboarding, desktop presence | असली लॉगिन/चेहरा इस्तेमाल नहीं किया। `source/electron/login.html`, `source/dist/facelock/` और tour की offline स्थितियाँ, locked state में चैट छिपना, keyboard, छोटे पर्दे, tray से वापस आना और floating window अलग जाँचें। कोई अनुमति या IPC guard ढीला न करें। |
| Mobile और पुराने काम | `source/electron/pwa/` की मौजूदा notices जाँच अलग है। फ़ोन पर keyboard inset, portrait/landscape, shared history, retry, voice mute, दोबारा जुड़ना और एक ही thread में सही जवाब देखें। Desktop UI के लिए अपने आप PWA, Worker, relay या इंस्टॉलर बदलना शामिल नहीं है। |

### UI-09 · नया और पुराना डेटा · P0

1. एक disposable प्रोफ़ाइल में A/B/C चैट बनाएँ। एक में हिंदी text, दूसरी में tool steps व file names, तीसरी में लंबा जवाब व streaming रखें। एक को प्रोजेक्ट से लिंक करें। sample फ़ाइलों के पहले और बाद के hash दर्ज करें। 
2. पुराने `text`, `content`, response-only steps, दोनों समान/भिन्न, tool-only, hidden, aborted, sources व अधूरे step का परीक्षण करें। निजी कॉल या छिपी सामग्री Copy, Read, Export या sidebar preview में न आए। एक फ़ाइल में त्रुटि पर शेष history बची रहे।
3. चैट बदलते समय late chunk, draft, scroll anchor, सक्रिय selection, pin, archive और project संदर्भ जाँचें। app Quit → फिर खोलना अलग परीक्षण है। केवल renderer refresh को restart न लिखें। `schemaVersion: 1` और पुरानी IDs न बदलें। 
4. 0, 1, 500 और 5000 संदेश वाली synthetic history में startup, switching, typing और resize का समय उसी मशीन पर पहले और बाद में मापें। 20 बार view switch और 20 बार modal खोलने के बाद listener, timer और memory गिनें। पूरी history को हर resize पर फिर parse न करें। 
5. [Chat persistence](CHAT_SESSION_PERSISTENCE_PLAN.md), [continuity controls](CHAT_CONTINUITY_FEATURES.md) और [VERIFY में D01–R04](VERIFY.md) साथ पढ़ें। permission epoch, FaceLock, IPC allowlist, emergency stop, पुराने voice handle और S1–S3 को सुरक्षित रखें।

### UI-10 · टेस्ट दोहराना, बिल्ड और स्वीकृति

**पुराने बिल्ड की जाँच का परिणाम** — [19 दिसंबर का पूरा रन](../output/ui19-verify.log) exit 0, 6/6। Node 340/340, विफल 0, छोड़े 0। Python 76/76। Review allowlist के 349 स्रोतों पर scanner में 0 निष्कर्ष। Playwright documents, mobile J20/J21, packed Electron plugin panel सहित S1–S3 और Setup 4,633 प्रविष्टियाँ / 18 checks पास। इस रन में नये UI-01–09 प्रयोग अभी स्थायी tests नहीं हैं। इनके खुले दोष अगले परिवर्तन की सूची हैं।

**अगली AI के लिए पुनरुत्पादन**

1. पहले `source/dist/index.html` का load order मिलाएँ। `chat-workspace.js`, `sidebar.js`, React bundle, मुख्य CSS, `sidebar.css` व `chat-workspace.css` साथ लोड हों। आगामी implementation में temporary profile, fixture IPC और असली packaged component वाली अलग test harness रखें। `tests/plugin_panel_ui.py`, `tests/plugin-panel-host.cjs` और `tests/documents_ui.py` में अलग profile के उदाहरण हैं। मालिक के ऐप को सीधे चलाकर नकली क्लिक न भेजें।
2. टेस्ट इनपुट A नीचे है। B इसी टेक्स्ट को एक पंक्ति में, C केवल single newline, D hard break, E CRLF, F code/लंबा path/URL और table, G दशमलव व वर्ज़न है। दोनों `text` और `steps: [{type: "response", content: ...}]` में चलाएँ। H के लिए एक ही मैसेज में `text = "summary-A"` और `response.content = "visible-B"` रखें और आउटपुट मिलाएँ।

```text
## विषय

पहली बात और **मुख्य शब्द**।

दूसरी बात।

1. एक
2. दो

- A
- B
```

3. लेआउट के लिए एक सवाल और एक step reply में चार बार लंबे नमूने का उपयोग करें। हर खंड में दो heading, दो पैराग्राफ, nested सूची, फ़ाइल नाम, `https://example.invalid/` के बाद 105 अक्षर, दो कॉलम टेबल और 150 अक्षर की code line रखें। `[data-jasmine-msg-id] .markdown-container`, `.jchat-scroll`, `.jcomposer-stage`, `[data-tour=voice-card]`, `[data-tour=right-panel]` और inputs के bounding boxes मापें। Tab reach और center/किनारे पर `elementFromPoint` से भी जाँचें। नई विंडो और उसी विंडो को resize करना अलग-अलग चलाएँ। फ़ॉन्ट लोड और animation के स्थिर होने की प्रतीक्षा करें।
4. `chat:text-chunk` में समान कृत्रिम requestId और chatId के साथ 28, 38, 52 अनुच्छेद भेजें। 38 के बाद 600px ऊपर scroll करें। 55 पर final दें। ऊपर पढ़ने, अंत पर होने और jump के परिणाम दर्ज करें। scrollTop 640px पर view बदलकर उसी heading या paragraph को मापें। नया chunk भेजे बिना resize भी करें।
5. वर्तमान `tests/chat-workspace.test.cjs`, `tests/workspace-integration.test.cjs` और `tests/phase4-existing.test.cjs` के साथ स्थायी UI परीक्षण जोड़ें। प्रस्तावित नए नाम `tests/interface-layout.test.cjs` और `tests/interface_ui.py` हैं। अभी ये बने नहीं हैं। स्वीकृत implementation में छह चरणों के UI चरण में नई जाँच जोड़ें। Menu, keyboard, resize, dark theme और Hindi के before/after प्रमाण रखें।

## 4. मूल कार्यक्रम और स्वीकृति की शर्तें

| क्रम | कौन सा काम और जगह | काम पूरा मानने की शर्त |
|---|---|---|
| 1 | UI-01, UI-05, UI-09 के पहले असफल होने वाले synthetic tests | text/steps भिन्नता, 960 पर switch/menu और resize पर झूठी सूचना अलग दोहरें। मूल hash और fixture रिकॉर्ड करें। |
| 2 | UI-01 और UI-02 में उत्तर का आधार तथा typography | सभी 14 नमूनों के साथ असमान fields और streaming की जाँच। Copy, Read और export सही। सहेजी सामग्री जस की तस। |
| 3 | UI-03, UI-04 और UI-05 में sidebar, chat और Visual Hub | सभी 11 आकार में कोई ज़रूरी control पहुँच से बाहर न हो। menu screen के अंदर हो। अस्थायी compact mode पसंद को न मिटाए। |
| 4 | UI-06 और UI-07 में scroll, typing, header और actions | ज़रूरी text/selection/focus न खोएँ। बिना नए संदेश झूठी सूचना नहीं। लंबा draft और फ़ाइल त्रुटि सुरक्षित। |
| 5 | UI-08 और UI-09 में शेष पैनल, history और डेटा | वास्तविक जाँच की अलग तालिका। हर छोड़े हुए मामले में कारण और अगली जाँच। पुराने feature tests सुरक्षित। |
| 6 | UI-10 में Project Test, डेमो और निर्णय | नवीनतम hash, नया 6/6, नए UI tests, screenshot तुलना और मालिक का परिणाम साथ दर्ज हो। |

**हर implementation पड़ाव पर** — मालिक की अनुमति के बाद ही कोड बदलें। `.\Rebuild-Project-Test-App.bat --quiet` से पहले Project Test बनाएँ। सोर्स, गिनती, SHA-256 और बैकअप सत्यापित करें। Setup के pinned inputs में केवल जाँचे हुए बदलाव लें। `.\Verify-All-Tests.cmd --quiet` चलाएँ। नया फीचर या स्थायी टेस्ट जुड़े तो उसके docs और review सूची भी मिलाएँ। [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md) में बदली हुई फ़ाइलें, आखिरी सफल कदम, असफलता, उसी मशीन पर पुनरुत्पादन, मालिक द्वारा छोड़ी गई जाँच, दोनों hashes, Worker और ZIP लिखें। अगली AI को इसी से शुरुआती बिंदु मिले।

**मालिक का डेमो** — `Open Jasmine AI - Project Test.lnk` से खोलें। एक गैर-निजी हिंदी प्रश्न से चार शीर्षक और सूची बनवाएँ। उत्तर पढ़ें, कॉपी मिलाएँ और ऊपर scroll करें। 1920 से 1366, फिर 960 पर जाएँ और वापस आएँ। Chat View और Hub दोनों दिशाओं में बदलें। प्रोजेक्ट, टाइप किया draft, फ़ोटो जोड़ने का menu, model, Voice, Stop, Notes और keyboard जाँचें। Quit के बाद फिर उसी चैट पर लौटें। दो मॉनिटर, माइक और वास्तविक फ़ोन न मिले तो उनसे संबंधित परिणाम खुला दर्ज करें। पुराने अधूरे 24 घंटे के रन को अलग रखें।

**वापसी** — यदि किसी पड़ाव में संदेश बदल जाए, नियंत्रण गायब हो या नया टेस्ट असफल हो तो उसका वितरण रोकें। उसी काम के सीमित बदलाव और सत्यापित Project backup से पिछले जाँचे हुए बिल्ड पर लौटने की योजना बनाएँ। प्रोफ़ाइल, पुराने चैट रिकॉर्ड या Installed को rollback प्रयोग के लिए न छुएँ। Desktop की अलग स्वीकृति मिलने पर ही अधिकृत दो-चरण प्रक्रिया अपनाएँ। Phase 3 और Final Stable के निर्णय मालिक के हैं।

## 5. अगले सत्र में देने योग्य छोटा निर्देश

> लाइव लॉग से दोनों 2F `661c5230` मिलाएँ। [मालिक की सूची](PENDING_TESTS.md) पर वास्तविक परिणाम दर्ज करें। Desktop अपडेट पूरा है।
