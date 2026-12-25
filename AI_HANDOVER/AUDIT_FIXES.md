# Jasmine AI · स्थिरता ऑडिट और पिछले सुधार

**UI सुधार** — [19 दिसंबर का इंटरफ़ेस परिणाम](INTERFACE_AUDIT_AND_PLAN.md) 20 दिसंबर से Project Test और Installed Desktop दोनों में है (`0cd9280e`)। पुराने S1–S3 के साथ J34 का मूल search टेस्ट पास है। नीचे `c84ebc5d` उस समय का बिल्ड है।

<a id="stability-20261219"></a>

## 19 दिसंबर 2026 · Phase 1 और Phase 2 की जाँच

**19 दिसंबर का रिकॉर्ड** — S1–S3 सुधार Stage 1 में `c84ebc5d` पर 6/6 पास। [तत्कालीन रन](../output/v3140-s123-project-final.log) · [20 दिसंबर को Desktop से पहले का सत्यापन](../output/desktop-314-precheck.log)।

### तीन मामले (अब `c84ebc5d` Project Test में सुधारित — 5/5 नए regression टेस्ट PASS)

कृत्रिम प्रोफ़ाइल में एक Word Count और एक 50 KiB JPEG प्रीसेट जोड़ा। शुरू में तीन निजी Voice कमांड थीं, जिनमें फ़ोटो बिल्डर भी शामिल था। यहाँ Voice की गिनती केवल इस प्लगइन सूची की है। नीचे के प्रयोग के लिए निजी ऐप फ़ाइल, असली लाइब्रेरी या मालिक का डेटा कभी न हटाएँ।

| मामला और प्राथमिकता | दोहराने का तरीका और देखा गया असर | सुधार के बाद पास होने की शर्त |
|---|---|---|
| **S1 · उच्च · असफल नमूने के बाद स्विच** | केवल टेस्ट प्रक्रिया में JPEG वर्कर से त्रुटि लौटाई। Check sample असफल हुआ। प्रीसेट बंद हुआ और Voice संख्या 3 से 2 हुई। Disable → Enable से बिना सफल नमूने के `usable=true` और फिर 3 कमांड दिखीं। उसी वर्कर पर दोबारा जाँच फिर असफल हुई। [लॉग](../output/stability-tools-1943.log) | उसी टूल और वर्ज़न पर विफलता का रिकॉर्ड स्विच बदलने के बावजूद बचे। खराब टूल से रन, नया या पुराना Voice अनुरोध और फ़ाइल चयन रुकें। वर्कर बहाल करके सफल Check sample के बाद ही इस्तेमाल हो। दूसरा ठीक टूल चलता रहे। |
| **S2 · मध्यम · गलत तैयार स्थिति** | टेस्ट में फ़ोटो runtime का रास्ता खाली अस्थायी फ़ोल्डर पर रखा। Tool Manager ने कमी बताई, फ़ोटो प्रीसेट रुका, Voice से फ़ोटो हटे और काउंटर सही चला। जबरन रीफ़्रेश के बावजूद Desktop की क्षमता सूची में `builtin:photo_builder` का `status=ready`, `usable=true` और `reasonCode=ok` था। [स्थिति](../output/stability-readiness-1943.log) | क्षमता सूची, पैनल और Voice की उपलब्धता एक जैसी हो। स्पष्ट कारण और दोबारा जाँच का रास्ता मिले। प्रीसेट को बंद करना और हटाना उपलब्ध रहे। runtime बहाल करके फिर जाँचें। |
| **S3 · उच्च · एक पूरी सूची खराब होने का असर** | अलग-अलग बार `personal-skills.json` और `personal-plugins.json` में अधूरा कृत्रिम JSON दिया। सूची पढ़ना असफल हुआ, निजी Voice कमांड 0, फ़ोटो टूल और Word Count अनुपलब्ध। खराब फ़ाइल जस की तस रही। सही प्रति लौटाने पर 3 कमांड वापस आईं। इसके उलट खराब `photo-tools-v1.json` में टेक्स्ट काउंटर चलता रहा। [तुलना](../output/stability-isolation-1943.log) | खराब सूची को अलग रखें और उस पर लिखना रोकें। स्वतंत्र, सत्यापित टूल उपलब्ध रहें। जिस नाम, निर्भरता या अनुमति की पुष्टि संभव न हो उसे रोकें। पुरानी फ़ाइल अपने आप खाली या ओवरराइट न हो। एक खराब पंक्ति और पूरी खराब फ़ाइल अलग-अलग जाँचें। |

**सुधार के बाद कोड कहाँ देखें**

- S1 में [ToolHealth](../source/electron/services/plugins/tool-health.js) नमूने का परिणाम मौजूदा पैकेज के digest से इसी सत्र में जोड़ता है। [PhotoBuilder](../source/electron/services/plugins/photo-builder.js) स्विच बदलने पर पुराना Voice हैंडल रद्द करता है। विफल नमूने के बाद सफल Check sample से ही दोबारा चालू करें।
- S2 में [PluginRegistry.snapshot](../source/electron/services/plugins/registry.js) `photoRegistryReady` और `photoReady` अलग रखता है। [CapabilityRegistry](../source/electron/services/capabilities/registry.js) और [पैनल](../source/electron/services/plugins/panel.js) अब गायब runtime पर निर्माण रोकते हैं। पढ़ने योग्य प्रीसेट बंद कर सकते हैं।
- S3 में [PluginRegistry._load](../source/electron/services/plugins/registry.js) क्षतिग्रस्त सूची अलग रखता है। उसके बिना भी सत्यापित स्वतंत्र टूल चल सकते हैं। अधूरी सूची में नाम वाले नए इंस्टॉल और निर्भरता वाले बदलाव रुकते हैं। टेक्स्ट या स्किल की भविष्य की schemaVersion पर लोड सुरक्षित रूप से रुकता है।

### 12 रिलीज़ और 22 फ़ीचर

हर पंक्ति के लिए [रोडमैप](ROADMAP/README.md) की शर्त को मौजूदा बिल्ड के संबंधित टेस्ट से मिलाया। नीचे फ़ाइलें `tests/` में हैं। सभी पुराने वर्ज़न अलग-अलग चलाने का दावा नहीं है। पहले 10 अपडेट Desktop पर हैं। अंतिम दो केवल Project Test पर हैं।

| वर्ज़न और फ़ीचर | स्वचालित जाँच का दायरा | शेष या सीमा |
|---|---|---|
| v3.3.0 · #53 क्षमता सूची, #13 फ़ीचर मैनेजर | `capability-registry`, `feature-manager`, `capability_voice_test` में केवल पढ़ना, स्विच, सत्र, डिवाइस के अधिकार और पुराने अनुरोध | बाद में जुड़े फ़ोटो बिल्डर पर S2। असली फ़ोन और वॉइस की पुष्टि बाकी। |
| v3.4.0 · #6 अनुमति, #5 गोपनीयता | `permissions-privacy` में प्रोजेक्ट, लॉक, सीमित मंज़ूरी और निजी नमूने | वास्तविक लॉक, अनलॉक और प्रोजेक्ट बदलकर देखें। |
| v3.5.0 · #20 Stop, #16 इतिहास | `emergency-stop-history` और `emergency_stop_voice_test` में आगे का काम रोकना और परिणाम दर्ज करना | वास्तविक बाधा और पहले ही भेजा काम अलग देखें। |
| v3.6.0 · #51 प्रीव्यू, #17 Undo | `preview-undo` में बाद के बदलाव बचाना और वापसी की सीमा | असली संवाद में चेतावनी और Cancel जाँचें। |
| v3.7.0 · #18 Sandbox, #10 स्वतः परीक्षण | `sandbox-testing` और पैक पैनल में अलग रन और अधूरी जाँच पर रोक | भरोसेमंद स्थानीय टेम्पलेट तक सीमित। |
| v3.8.0 · #19 अपडेट मैनेजर | `update-manager`, इंस्टॉलर जाँच और पुराने पैच का मिलान | साफ़ अलग Windows मशीन पर बाधित इंस्टॉल और रिकवरी बाकी। |
| v3.9.0 · #42 Tool Manager, #50 निजी स्टोर | `plugin-store` और पैक पैनल में नाम, बंद करना, दोबारा खोलना, हटाना | पूरी टेक्स्ट सूची पर S3। |
| v3.10.0 · #27 स्किल बनाना, #48 सही टूल चुनना | `plugin-store`, `plugin_voice_test` में हिंदी और Hinglish खोज, संयोजन और दोबारा इस्तेमाल | पूरी स्किल सूची पर S3। वास्तविक अगली कॉल बाकी। |
| v3.11.0 · #14 API बजट, #21 मॉडल चयन | `api-cost` और `api_cost_test` में सीमा, रोक और चयन। साझा खाते का अलग प्रयोग नीचे है। | स्थानीय अनुमान हैं। लाइव बिल और भुगतान वाली कॉल नहीं जाँची। |
| v3.12.0 · #43 फ़ोटो टूल बनाना | `photo-builder` में अनुमति, नमूना, नाम टकराव, Stop, कॉपी और मूल सुरक्षित रहना | 1–20 PNG/JPEG इनपुट और JPEG कॉपी। असली Voice से मंज़ूरी और अगली कॉल बाकी। |
| v3.13.0 · #47 निर्भरता, #49 स्वास्थ्य | `photo-builder` में गायब Pillow, एक खराब रिकॉर्ड और ताज़ा नमूना | S1–S3 `c84ebc5d` में सुधारित (5/5 regression पास)। तय Python और Pillow की जाँच है। बाहरी लाइब्रेरी की स्वचालित स्थापना शामिल नहीं है। |
| v3.14.0 · #52 टूल अपडेट, #11 वापसी | `plugin-store` और `photo-builder` में असफल अपडेट, पुरानी मंज़ूरी, आउटपुट और पिछला संस्करण | चार टेक्स्ट टूल और JPEG प्रीसेट का एक पिछला वर्ज़न। असली संवाद में Cancel और Restore बाकी। |

### पुराने काम और अतिरिक्त जाँच

[सुधार से पहले का रन](../output/v3140-stability-audit-1943.log) · `Verify-All-Tests.cmd --quiet` का परिणाम 6/6। लॉन्चर और वर्ज़न सही। Node 335/335, विफल 0, छोड़े 0। Python 76/76। Review सूची 349, स्कैन में 0 समस्या। Playwright दस्तावेज़ और मोबाइल सूचनाएँ, अलग Electron पैनल और Setup 4,633 प्रविष्टियाँ व 18 जाँचें पास। नीचे के अतिरिक्त प्रयोग इस गिनती से अलग हैं।

| पुराना काम | क्या देखा | किसका प्रमाण अभी बाकी है |
|---|---|---|
| चैट, प्रोजेक्ट और पिछली बातचीत | [100 चक्र](../output/stability-chat-1943.log) में तीन कृत्रिम चैट, असली organization और chat-store मॉड्यूल को डिस्क से फिर बनाया। सक्रिय चैट, प्रोजेक्ट लिंक, `schemaVersion: 1`, नकली वॉइस संदेश और देर से आए सेव सही रहे। दूसरे पुराने स्टोर का सेव अस्वीकार हुआ, नया संदेश बचा। | 100 बार पूरा ऐप नहीं खोला। वास्तविक Quit, दोबारा खोलना और बिजली बाधित होने पर रिकवरी अलग जाँचें। |
| Sidebar, History, Memory और बैकअप | `phase4-existing`, `sidebar-projects`, `chat-session-persistence`, `quality-storage`, `quality-memory`, `selective-recovery` व `continuity` के परीक्षण पास। | बड़ी हिस्ट्री, डिस्क भरना, अलग खाते में सुरक्षित स्टोरेज और बैकअप से पूरी वापसी। |
| वॉइस, मालिक की पहचान, जागने का शब्द, Studio और कंप्यूटर | Node व Python में owner voice, wake word import, Studio, स्क्रीन, फ़ाइल, Stop और पुराने निर्देशों के परीक्षण पास। अनुरोधों के अधिकार, IPC, FaceLock और पुराने इंटरफ़ेस के स्वचालित टेस्ट शामिल। | असली माइक, Bluetooth टूटना, लॉक, भाव और आवाज़, स्ट्रीम के बीच में रुकना, दो मॉनिटर और अलग-अलग DPI। |
| मोबाइल और दस्तावेज़ | J20/J21 में 3 असफल सेव, फिर कोशिश, ऑफलाइन ड्राफ़्ट, चार टैब और डुप्लीकेट रोकना पास। दस्तावेज़ में चित्र, PDF, पेज चयन और चेहरे वाले नमूने पास। | भौतिक फ़ोन, बाहरी नेटवर्क, कॉल दोबारा जोड़ना, कैमरा और वास्तविक प्रिंट/फ़ाइल संवाद। |
| दोनों पैक पैनल | वर्तमान v3.14.0 और [Desktop v3.12.0](../output/stability-desktop-panel-1943.log) में अलग अस्थायी प्रोफ़ाइल, दो चौड़ाइयाँ, IPC और सैंडबॉक्स पास। पुराने संस्करण के जाँचे हुए ZIP से उसी का होस्ट लिया और पैक सेवाएँ Installed ASAR से पढ़ीं। | मुख्य Desktop ऐप, मालिक की निजी प्रोफ़ाइल और वास्तविक मंज़ूरी नहीं चलाई। v3.12.0 में नए स्वास्थ्य और वापसी फ़ीचर नहीं हैं। |
| बजट का साझा उपयोग | [दो प्रक्रियाएँ](../output/stability-mixed-1943.log) एक ही अस्थायी SQLite पर। Node और Python ने 100–100 बार 10 पैसे माँगे। 41 और 59 स्वीकृत। कुल 1,000 पैसे, शेष 0। कोई बाहरी कॉल नहीं। | दिन बदलना और असली बिल से दरों का मिलान अलग हैं। 41/59 का अनुपात तय नहीं है। |
| फ़ोटो, सीमा और वापसी | [21 इनपुट](../output/stability-tools-1943.log) पहले ही रोके, आउटपुट 0। 20 कृत्रिम कॉपियाँ 7.479 सेकंड में बनीं, 0 छूटीं, मूल सुरक्षित। v1.0.0 → v1.1.0 → v1.0.0 के बाद सभी आउटपुट बाइट वही। | एक ही नमूने की प्रतियाँ थीं। PDF में 100 फ़ोटो और 50 KB का उदाहरण अलग है। 50 KiB = 51,200 बाइट। |
| स्थिति पढ़ने की गति | [101 रीफ़्रेश](../output/stability-isolation-1943.log) में स्थानीय प्लगइन प्रदाता के साथ मध्य मान 12.61 ms और 95वाँ प्रतिशतक 17.23 ms। टेस्ट फ़ोल्डर के सीधे बच्चों का संशोधन समय वही रहा। | यह पूरे ऐप की स्टार्टअप गति, ऑडियो या 24 घंटे का परीक्षण नहीं है। |

**पहले ऐप बंद होने की जाँच** — 17 दिसंबर से इस ऑडिट तक Windows Application लॉग में event 1000, 1001, 1002 और 1026 के 315 रिकॉर्ड देखे। Jasmine AI.exe या Jasmine के ऐप पथ से मेल 0। कारण अनिश्चित है। दोबारा ऐसा हो तो समय, कौन सा शॉर्टकट, आखिरी क्रिया, Tray में ऐप बचा था या नहीं और उसी समय का स्थानीय लॉग मिलाएँ। [18 दिसंबर के रोके गए रन](../output/soak-20261218-072341/samples.jsonl) में चार नमूने हैं। अंतिम चक्र 36 था। इसे 24 घंटे का PASS न गिनें। रन दोबारा शुरू नहीं किया।

### पैकेज, बैकअप और स्रोत

- [स्थानीय रिकॉर्ड](../output/stability-history-1943.log) में v3.12.0 से v3.2.0 के `e2acf88e` तक उल्टे क्रम में 11 पैच जर्नल जाँचे। हर चरण में अगली फ़ाइल का हैश और बदली फ़ाइल की पुरानी प्रति जहाँ लागू हो, दोनों मिले। कोई पैच लगाया या वापस नहीं लिया। v3.8.0 का `509690ab` उसी पुराने पड़ाव पर सही है। उपलब्ध सात Review ZIP की अंदरूनी हैश सूची और चार मूल रोडमैप फ़ाइलें सही मिलीं। ये ऑडिट से पहले के स्नैपशॉट हैं।
- v3.14.0 Project Test `858e8f2d` और v3.12.0 Installed `56770b84` के पूरे हैश [डैशबोर्ड](../PROJECT_HANDOVER.md) में हैं। ASAR की 4,633 और 4,631 प्रविष्टियाँ पढ़ीं। Project में `node_modules` के बाहर 366/366 ऐप फ़ाइलें सोर्स से मिलीं। 15 ऐप पथ अलग हैं, जिनमें दो नए हैं। मुख्य EXE, पाँच नेटिव मॉड्यूल और Setup के EXE, ASAR व APK पिन सही।
- Project Test `858e8f2d` और Installed `56770b84` में मूल ऑडिट के समय 15 अलग ASAR पथ थे। S1–S3 के बाद `c84ebc5d` पर 17 थे। [वर्तमान Project Test](../PROJECT_HANDOVER.md) `e963d586` और उसी Desktop में 23 अलग पथ हैं। 4,633 और 4,631 प्रविष्टियों की जाँच हुई। Project की सभी 366 ऐप फ़ाइलें सोर्स से मिलीं।
- `app.asar.unpacked` के साझा 134 पथ समान हैं। Project में `screenshot-desktop/lib/linux/index.js` और `lib/darwin/index.js` अतिरिक्त हैं। Windows का चयन `lib/win32` है। यह अंतर रिकॉर्ड में रखें। इसे पूरा फ़ोल्डर समान होने का प्रमाण न मानें।

### स्थिर घोषित करने से पहले

1. **पूरा** — [पहले 0/5](../output/v3140-s123-before.log), [सुधार के बाद 5/5](../output/v3140-s123-after.log), [संबंधित 39/39](../output/v3140-s123-focused-final.log), [पूरी जाँच 6/6](../output/v3140-s123-project-final.log) और [दोबारा 5/5](../output/v3140-s123-resume-2149.log)। अगले कदम वास्तविक डिवाइस पर हैं।
2. मालिक के साथ गैर-निजी उदाहरण पर चैट और प्रोजेक्ट दोबारा खोलें। माइक, लॉक, मोबाइल कॉल, बजट रोकना, फ़ोटो Cancel, चयन, Stop, अपडेट और वापसी देखें। [19 पुराने मामले D01–D05, U01–U03, V01–V05, M01–M02, R01–R04](VERIFY.md) एवं [T01–T12](ROADMAP/Jasmine-v3.3.0-Antigravity-Neon.md) के पास, असफल और छोड़े हुए परिणाम अलग दर्ज करें। पुराने J01–J36, C/H और I01–I09 के ऐतिहासिक रिकॉर्ड सभी वास्तविक डिवाइस जाँचों की जगह नहीं लेते।
3. लंबे रन और अलग मशीन में Setup व बैकअप रिकवरी के प्रमाण या बची सीमाएँ मालिक के साथ दर्ज करें। Desktop की अलग स्वीकृति पर ही वही जाँचा हुआ बिल्ड लगाएँ। ASAR और पैच के सभी पथों का मिलान करें। तब स्थिर संस्करण का निर्णय लें। Phase 3 के लिए मालिक के अगले निर्देश की प्रतीक्षा करें।

---

## Jasmine AI 3.2.0 के 36 सुधारों की जाँच

**J07–J09, 18 दिसंबर** — Chrome के वास्तविक frame timestamp से सुनने की जाँच पहले फ्रेम पर रुकती थी। पुराने नकली frame callback में timestamp नहीं जाता था। [दोनों कॉपियों के PWA v9](../PROJECT_HANDOVER.md#desktop-sync-0c880dc2) में frame और background timer अलग हैं। [जाँच के परिणाम](../PROJECT_HANDOVER.md#mobile-call-20261218) देखें।

मूल ऑडिट में 4 सबसे गंभीर, 22 उच्च और 10 सामान्य प्राथमिकता वाले मामले थे। नीचे हर ID के साथ बदला व्यवहार और जाँच का दायरा है। [लाइव लॉग](../PROJECT_HANDOVER.md) में मौजूदा बिल्ड, हैश, रन के परिणाम और बाकी जाँचें हैं।

पहले **Project Test** की जाँच करें। दोनों ऐप एक प्रोफ़ाइल इस्तेमाल करते हैं। ट्रे से चलती कॉपी Quit करें और `Open Jasmine AI - Project Test.lnk` खोलें। नकली चैट और नमूना फ़ाइलों का ही इस्तेमाल करें।

## P0 · सबसे गंभीर

| ID और मूल समस्या | अब क्या बदला | जाँच और सीमा |
|---|---|---|
| **J01** · पुरानी सेव लिस्ट से फ़ोन की नई चैट हट गई | पुरानी डेस्कटॉप सूची को ताज़ा डिस्क डेटा से मिलाते हैं। केवल स्पष्ट Delete की ID हटती है। | फ़ोन पर नई चैट और सवाल बनाने के बाद पुरानी सूची सेव की। जवाब भी उसी चैट में मिला। पुरानी सेव हटाई हुई चैट को वापस नहीं लाई। |
| **J02** · सवाल A का था, निर्देश प्रोजेक्ट B के लगे | सवाल के साथ चैट, प्रोजेक्ट के निर्देश, फ़ाइल अंश और पुराना संवाद तय करते हैं। बदलाव पकड़ने के लिए चयन और संगठन का क्रम नंबर जाँचते हैं। | A का सवाल स्वीकार कर B खोला। मॉडल को A मिला। फ़ोन से पुराना क्रम नंबर आने पर भेजना रुका। |
| **J07** · कॉल समाप्त करने के बाद भी ऑडियो भेजने की कोशिश | कॉल, रिकॉर्डिंग और कनेक्शन की पहचान एन्कोडिंग के बाद दोबारा मिलती है। | End, Mute, नया टर्न और कनेक्शन बदलने पर पुराने ऑडियो की भेजी गई संख्या शून्य रही। |
| **J10** · कॉल बंद होने पर भी स्क्रीन का फ़्रेम वापस आया | कॉल बंद, लॉक, स्लीप या Live Watch बंद होने पर चल रही स्क्रीन कैप्चर अमान्य होती है। | कैप्चर शुरू करके कॉल बंद और फिर चालू की। पुराना फ़्रेम नहीं लौटा। |

## P1 · उच्च प्राथमिकता

| ID और मूल समस्या | अब क्या बदला | जाँच और सीमा |
|---|---|---|
| **J03** · प्रोजेक्ट से जुड़ने में विफलता पर भी सफलता | पहले प्रोजेक्ट की जाँच और लिंक आरक्षित करते हैं। सेव के बाद लिंक की पुष्टि होती है। | गायब प्रोजेक्ट, विफल आरक्षण और अधूरे लिंक में सफलता नहीं मिली। अधूरा लिंक होने पर उसी ID को अगली शुरुआत में मिलाने का रास्ता है। |
| **J04** · फ़ोन के शीर्षक और सेव की जगह में अंतर | शीर्षक, हिस्ट्री और सेव का लक्ष्य एक ही फ़ंक्शन चुनता है। | केवल बहुत पुरानी चैट होने पर अगला सवाल Mobile Shared Thread में गया। यही नाम हेडर में मिलता है। |
| **J05** · फ़ोन पर स्विच करने से लैपटॉप का अगला स्विच रुका | फ़ोन और डेस्कटॉप के चयन एक कतार से गुजरते हैं। डेस्कटॉप की खुली चैट का अलग रिकॉर्ड रहता है ताकि लिखता हुआ ड्राफ्ट न बदले। | A → फ़ोन B → डेस्कटॉप A सफल। पुराने क्रम नंबर की दोबारा जाँच हुई। |
| **J06** · चुनी चैट की जगह रिफ्रेश पर सभी चैट दिखीं | रिफ्रेश पर चुनी चैट के 80 तक दिखाई देने वाले संदेश मिलते हैं। दूसरी चैट के देर से आए जवाब अलग रहते हैं। | दो चैट की हिस्ट्री अलग मिली। पुराने सवाल का जवाब उसी जगह सेव हुआ। |
| **J08** · कॉल शुरू न होने पर माइक्रोफ़ोन खुला रह सकता है | स्टार्ट पर मिले ट्रैक और ऑडियो संसाधन तुरंत दर्ज होते हैं। अधूरा स्टार्ट रद्द होने पर उन्हें छोड़ते हैं। | माइक्रोफ़ोन मिलने के बाद नकली ऑडियो त्रुटि और देर से मिली अनुमति में ट्रैक बंद हुआ। |
| **J09** · चुप्पी के बाद Listening दिखता है पर रिकॉर्डिंग बंद | खामोशी पर रिकॉर्डर बंद होते ही इंतज़ार दिखता है। अगला चक्र वास्तविक रिकॉर्डर की स्थिति जाँचता है। | 25 सेकंड की खामोशी और बहुत छोटे क्लिप के बाद एक नया रिकॉर्डर चालू हुआ। |
| **J11** · नई विंडो के नाम के साथ पुरानी तस्वीर | ऐप, शीर्षक, प्रक्रिया और डिस्प्ले बदलने पर पुरानी तस्वीर छोड़ते हैं। | नकली विंडो बदलने पर पुराना कैश और चल रही कैप्चर दोनों हटे। असली दो मॉनिटर की जाँच अलग है। |
| **J12** · असफल या रोका काम भी फ़ोन पर पूरा बताया जाता है | सफल, रुका और त्रुटि वाले काम की सूचनाएँ अलग हैं। खाली प्रक्रिया बंद होना सफल काम नहीं गिना जाता। | एक ही ID पर दोहराई सूचना एक बार आई। केवल सफलता पर बोलने का संकेत गया। |
| **J13** · फ़ोन का वॉइस जवाब अधूरा हो तो चैट स्विच अटकता है | हर लाइव जवाब की turnId मिलाते हैं। खाली जवाब, रद्द, त्रुटि, डिस्कनेक्ट और 90 सेकंड की सीमा पर प्रतीक्षा हटती है। | देर से लौटी दूसरी ID को छोड़ा। नकली खाली और रद्द जवाब ने स्लॉट छोड़ा। असली ऑडियो सेवा का लंबा सत्र बाकी है। |
| **J14** · बार-बार 429 पर एक अनुरोध की प्रतीक्षा 390 सेकंड तक | मॉडल और कुंजियों के सभी प्रयासों के लिए स्ट्रीम खुलने तक कुल 65 सेकंड की सीमा और सीमित पुनः प्रयास हैं। | नकली 429 और 503 के साथ साझा 11 सेकंड का छोटा टेस्ट बजट जाँचा। अगले प्रयास पर सफल जवाब भी जाँचा। |
| **J16** · फ़ोन का 8,000 अक्षर वाला संदेश सिर्फ 3,500 तक गया | 3,500 से लंबे मोबाइल संदेश को पूरा सामान्य टेक्स्ट रास्ते से भेजते हैं। | 8,000 अक्षर पूरे मिले और लाइव रास्ते पर कोई दूसरा अनुरोध नहीं गया। |
| **J17** · फ़ोन पर लंबे प्रोजेक्ट निर्देश आधे रह जाते हैं | मोबाइल और वॉइस के लिए एक ही प्रोजेक्ट संदर्भ बनता है। 12,000 निर्देश अक्षर और उपलब्ध फ़ाइल अंश शामिल होते हैं। | अंतिम निर्देश और 4,000 अक्षर वाले अंश की अंतिम पंक्ति मॉडल इनपुट में मिली। |
| **J18** · लंबी TXT फ़ाइल की अंतिम पंक्तियाँ बिना चेतावनी छूटीं | सीधे भेजी टेक्स्ट फ़ाइल के लिए UTF-8 और 24,000 की सीमा है। ज़्यादा होने पर फ़ाइल बाँटने का स्पष्ट संदेश दिखता है। | 24,001 अक्षर और खराब UTF-8 पर मॉडल अनुरोध रुका। बड़े टेक्स्ट को स्वतः भागों में नहीं पढ़ते। |
| **J19** · टास्क बदलने पर 28 सेकंड की बेवजह प्रतीक्षा | अनुरोध ID और टास्क ID अलग हैं। त्रुटि या कनेक्शन टूटने पर प्रतीक्षा तुरंत खत्म होती है। फ़ोन अंतिम स्थिति भेजता है। | टास्क, चैट स्विच, त्रुटि और डिस्कनेक्ट के बाद प्रतीक्षा सूची खाली मिली। |
| **J20** · सेव विफल होने पर टाइप किया टेक्स्ट मिटता है और त्रुटि छिपती है | Control में हर फ़ॉर्म के नीचे अलग त्रुटि दिखती है। सेव चलने तक उसी बटन को रोकते हैं। सफलता पर केवल पहले वाला ड्राफ्ट साफ़ होता है। | Chrome में तीनों फ़ॉर्म पर असफल सेव, कनेक्शन कटना और फिर सफल सेव पास। Node में दोहरा सबमिट रुका और सेव के बीच लिखा नया टेक्स्ट बचा। |
| **J21** · रिमाइंडर दूसरे टैब पर छिपता है | चारों टैब के ऊपर रिमाइंडर रहते हैं। हर एक अलग हटता है। बोलना Voice Reply और चालू कॉल पर निर्भर है। | Chrome में एक ID दो बार भेजने पर एक सूचना मिली। दो अलग सूचनाएँ साथ दिखीं। आवाज़ बंद और चालू होने पर क्रमशः 0 और 1 अनुरोध मिला। [असली फ़ोन और आवाज़](PENDING_TESTS.md) बाकी है। |
| **J23** · गलत तारीख दूसरे दिन के वैध वादे में बदल जाती है | तारीख बनने के बाद दिन, माह, साल और समय मूल इनपुट से मिलते हैं। दिन के नाम निश्चित हैं। | 31 अप्रैल, गलत लीप दिन और money अस्वीकार हुए। 29 फरवरी 2028 और Monday स्वीकार हुए। |
| **J24** · अनजान फ़िल्टर मिलने पर सभी नोट चुने जा सकते हैं | बदलाव से पहले फ़िल्टर का प्रकार, कॉलम और मान जाँचते हैं। खाली चयन पर लिखना बंद रहता है। | अमान्य फ़िल्टर से नोट या टास्क बदलने और हटाने की कोशिश रुकी। |
| **J25** · मौजूदा संस्करण से नया पूरा Setup नहीं बन सकता | CLI और Inno Setup एक ही जाँची गई हैश सूची पढ़ते हैं। पुराने स्वीकृत आधार अलग सुरक्षित हैं। | असली आर्काइव की 4,574 एंट्री और 18 प्रोग्राम फ़ाइल जाँचें पास हुईं। Setup बनाना और इंस्टॉल करना इस चरण से बाहर हैं। |
| **J27** · पैच बीच में विफल हो तो आधा अपडेट बच सकता है | पैच से पहले जगह, फ़ाइलें और बैकअप जाँचते हैं। सभी हैश मिलने पर काम पूरा होता है। गलती पर बदलाव उलटे क्रम में लौटते हैं। | नकली फ़ोल्डर में बीच की त्रुटि पर पुरानी फ़ाइलें मिलीं। बिजली जाने या वास्तविक Windows इंस्टॉल की जाँच अलग है। |
| **J28** · अधूरी कॉपी को भी सफल बैकअप बताया जा सकता है | ऐप बंद होने पर निजी ZIP बनती है। हर फ़ाइल का आकार और SHA-256, स्रोत की दूसरी जाँच और अलग कॉपी में SQLite quick_check होता है। | अमान्य फ़ोल्डर और खराब डेटाबेस पर सफल ZIP नहीं बनी। असफल प्रयास की आंशिक फ़ाइल निजी रखें। |
| **J29** · एक-क्लिक ZIP में अलग जगह की मेमोरी शामिल नहीं | मुख्य प्रोफ़ाइल के साथ अलग फ़ाइल मेमोरी और Documents की उपलब्ध SOUL.md, USER.md, MEMORY.md शामिल हैं। | तीन स्थानों की आठ नकली फ़ाइलों और पूरे ZIP का हैश मिला। कैश और नेटवर्क डेटा बाहर रहे। |

## P2 · सामान्य प्राथमिकता

| ID और मूल समस्या | अब क्या बदला | जाँच और सीमा |
|---|---|---|
| **J15** · अंतिम त्रुटि की जगह पहले मॉडल की त्रुटि मिली | जिस अंतिम त्रुटि से काम रुकता है वही वापस जाती है। | पहले 404 और फिर 400 मिलने पर 400 का कारण आया। |
| **J22** · टास्क दोबारा खोलने का वैकल्पिक रास्ता गलत परिणाम देता है | पुराने रिकॉर्ड में मिलाने से पहले बदले हुए फ़ील्ड तय होते हैं। पूरा होने का समय भी साथ बदलता है। | टास्क दोबारा खोला, फिर पूरा किया। वैकल्पिक शीर्षक और नोट की सामग्री अपडेट हुई। |
| **J26** · सभी टेस्ट पास होने पर भी Setup की विफलता छूटती है | एक-क्लिक जाँच में दस्तावेज़ UI और असली Setup preflight भी शामिल हैं। | हर चरण की विफलता पर स्क्रिप्ट रुकती है। अंतिम रन का परिणाम लाइव लॉग में है। |
| **J30** · साइडबार रिकवरी में प्रोजेक्ट फ़ाइल का रिकॉर्ड है, सामग्री नहीं | नई साइडबार रिकवरी में एन्क्रिप्टेड इंडेक्स और उससे जुड़ी .bin.parts फ़ाइलें हैं। दोनों साथ रखें। | रिस्टोर के बाद फ़ाइल के बाइट्स मिले। खराब हिस्सा रिस्टोर से पहले पकड़ा गया। पुराने केवल-रिकॉर्ड बैकअप में सामग्री जोड़ना संभव नहीं। |
| **J31** · पुराने ISO समय वाले संदेश नए बनकर दिख सकते हैं | मिलीसेकंड और ISO समय एक ही तरह से पढ़ते हैं। गायब समय पर हर बार वर्तमान समय नहीं लगाया जाता। | अलग फ़ॉर्मेट वाले संदेश समय के सही क्रम में मिले। |
| **J32** · समान जवाबों में दूसरी रिकॉर्डिंग पहले वाले से जुड़ी | पुराना ऑडियो केवल उसी चैट की स्थिर संदेश ID पर जुड़ता है। | एक ही जवाब के दो अलग क्लिप सही क्रम में मिले। नए तीसरे जवाब पर कोई पुराना क्लिप नहीं लगा। |
| **J33** · ऑफ़लाइन गुणा का अंतिम अंक गलत | सुरक्षित पूर्णांक को सीधे स्ट्रिंग में बदलते हैं। | 90000001 × 90000001 का उत्तर 8100000180000001 मिला। दशमलव गणना अभी JavaScript की सटीकता पर निर्भर है। |
| **J34** · चैट में मौजूद कुछ उत्तर खोज से छूटते हैं | खोज में दिखाई देने वाला text, content और response step शामिल है। छिपे संदेश व आंतरिक विचार बाहर रहते हैं। | खाली text वाले उत्तर और response मिले। छिपे उत्तर और विचार नहीं मिले। |
| **J35** · प्रोजेक्ट में जोड़ी हर फ़ाइल का पूरा पाठ उपलब्ध नहीं | प्रोजेक्ट फ़ाइल कॉपी असिंक्रोनस है। पूरा टेक्स्ट, अंश, केवल नाम, गायब फ़ाइल या छोड़ी गई फ़ाइलों की संख्या दिखती है। | UTF-8 फ़ाइल और उसका दर्जा जाँचा। 256 KB तक की टेक्स्ट फ़ाइलों के अंश, अधिकतम 4,000 प्रति फ़ाइल और 12,000 कुल। प्रोजेक्ट PDF और चित्र के लिए केवल नाम मिलता है। PDF सीधे चैट में भेजें। |
| **J36** · नई मोबाइल कैश सक्रिय होने पर दूसरे कैश भी हटते हैं | नया कैश सभी ज़रूरी फ़ाइलें मिलने पर सक्रिय होता है। केवल पुराने Jasmine Remote संस्करण हटते हैं। | दूसरा कैश सुरक्षित रहा और गायब फ़ाइल पर नया कैश सक्रिय नहीं हुआ। |

## जाँच के स्रोत

- [मोबाइल, स्क्रीन, कॉल, नोट्स और खोज](../tests/audit-regression.test.cjs), [चैट हिस्ट्री](../tests/mobile-chat-history.test.cjs) और [प्रोजेक्ट रिस्टोर](../tests/sidebar-projects.test.cjs)
- [Chrome में J20 और J21 की जाँच](../tests/mobile_notices_ui.py)
- [मॉडल रीट्राई और वॉइस](../tests/audit_relay_test.py)
- [पैच और बैकअप](../tests/audit-install.test.cjs), [Setup](../installer/test-full-320.cjs) और [पूरी जाँच](VERIFY.md)

## मालिक की जाँच

1. दो नमूना प्रोजेक्ट में अलग निर्देश रखें। फ़ोन पर चैट बदलें और लैपटॉप पर पहले से खुला ड्राफ्ट जाँचें। सवाल भेजें, वापस जाएँ और रिफ्रेश करें।
2. कॉल में 25 सेकंड चुप रहें। फिर बोलें। Mute और End के बाद रिकॉर्डिंग व स्क्रीन देखना रुकना चाहिए। Bluetooth बदलकर भी जाँचें।
3. फ़ोन पर नोट सेव करते समय कनेक्शन काटें। ड्राफ्ट रहना चाहिए। दोबारा जोड़कर रिमाइंडर को आवाज़ चालू और बंद दोनों स्थितियों में जाँचें।
4. [24 घंटे के परीक्षण की स्थिति देखें](PENDING_TESTS.md)। Setup और Windows की वापसी वाली जाँच केवल अलग अस्थायी मशीन पर नकली डेटा से करें।

---

## Deep Audit Pass 2 (C1–C9 Critical & H1–H23 High Fixes — 17 Dec 2026, Stage 1 & Stage 2 Live · `8adda93b` · `MATCH=True`)

J01–J36 के बाद किए गए पूरे कोडबेस के गहरे ऑडिट में मिले सभी **9 Critical (C1–C9)**, **23 High (H1–H23)** और संबंधित Medium बग्स को ठीक कर Project Test और Installed Desktop दोनों में अपडेट किया गया (`43/43` staged फ़ाइलें व `15/15` प्रमुख ASAR/Python फ़ाइलें `MATCH=True`, Node `217/217`, Python `61/61`, `6/6` automated चरण पास):

| श्रेणी | प्रमुख सुधार | सत्यापन स्रोत |
|---|---|---|
| **C1, C5, H4, M1–M7** · Auth, FaceLock, IPC व Local Tools | Signed-out पर `mainWindow` `about:blank` पर unload + central IPC/Tray/Hotkey sign-in व FaceLock gating; bundled Studio / Documents / Health / Login को `isLocalAppUrl` allowlist; `/__jasmine_internal/*` lock/sign-in चेक; `desktop-google-auth:bridge-qr` केवल `loginWindow` तक सीमित (केवल `qrDataUrl`); WebView loopback/private IP guard। | `tests/deep-audit-fixes.test.cjs` |
| **C2, H1–H3** · Path, Shell व Network सुरक्षा | पूरा `userData`/`Jasmine AI` tree व `google_account.json` सुरक्षित; `allowUserAttachments` read-only exception; ancestor destructive block; `system-open` में `//` UNC व executable/script ब्लॉक; `http-fetch` TLS SNI (`servername`) pinning; encoded PowerShell colon/quote regex; `kill-process` fail-closed। | `tests/deep-audit-fixes.test.cjs` |
| **C3, C4, H15–H17** · Memory & File-Memory Privacy | `FileMemory.writeNote`/`bulkWrite` secret redaction + ReDoS guard + Windows `EPERM`/`EBUSY` retry; `MemoryStore.forgetMemory({ hard: true })` से `episodes`, empty-quote turns और `memory_events` (`target_kind='memory'`) scrub; `exportAll` में forgotten/retracted बहिष्कृत; `selective.js` false-positive (`123456`, `"password manager"`, `"पता है"`) सुधार; character isolation। | `tests/deep-audit-fixes.test.cjs`, `tests/selective-recovery.test.cjs` |
| **C6, C7, H7–H14, M2.4** · Voice, Wake Word, Screen, Awareness & Presence | `wake_word_bg.py` में `[Console]::WriteLine` व lazy imports; `work.py` में `Desk.starting` property; STT/TTS/Relay/WebSearch में primary→backup Gemini key failover; TTS 10.5s deadline; `win_tools.py`/`hands.py`/`runner.py` में password-manager/security process-name detection + private clipboard block + multi-monitor snapping; `screen.py` post-action `_look()` failure पर `ACTION ALREADY EXECUTED` (कभी `NOT DONE:` नहीं); `AwarenessManager` Live Watch power listeners & lock cleanup; `DesktopPresence` FaceLock/OS-Lock gating; `runner.py` OCR re-patch व `_explain_error` fix। | `tests/deep_audit_fixes_test.py`, `tests/quality_screen_test.py` |
| **C8, C9, H6** · Desktop UI, Sidebar Modal & Flow Rename | `onSaveCity` में `updProf("location", city)` व `UTe` fallback में `onUpdateProfile`; `handleRenameChatFn` केवल title patch करता है; `bY` `jasmine-mobile-bridge` skip करता है; `mobile-bridge:chat-synced` synchronous merge; `sidebar.js` में `projectModalEl` `<aside className="jbox">` के बाहर रेंडर (`useState` slots `0..11` सुरक्षित); `flow-main.js` `holdUntil` चेक व `mobileBridge.renameDesktopChat` serialization। | `tests/deep-audit-fixes.test.cjs`, `tests/phase4-existing.test.cjs` |
| **H5, H18–H20** · Skills, Docs, Studio, World & Media | `SkillsLibrary.ensurePlugin` supporting files sync व symlink guard; `document-commands.js` decimal `cm`/`mm`, DPI व हिंदी phrases (`प्रीव्यू बनाएं`, `नई कॉपी सेव`); `media-browser.js` lock-first check; `media-finder.js` `dai.ly`/Instagram/Facebook/DuckDuckGo सुधार; Studio/World/Weather timeout व backoff सुधार। | `tests/deep-audit-fixes.test.cjs`, `tests/documents_ui.py` |
| **H10, H21–H23, M10** · Mobile Bridge, PWA & Worker | `mobile-bridge.js` `_runGeminiChat` backup-key failover, `_synthesizeLiveSpeech` `setupComplete` race fix, `_sendScreenInput` trackpad tap-to-click (omitted coords), `win_d` native `keybd_event`, non-text clipboard safety, long voice-call TTS trimming; PWA में Blob URL audio unlock (CSP safe), hidden-tab `setInterval` Pocket Mode VAD, `token_revoked`/`server_shutdown` handlers, inline `style=` हटाया, `sw.js` 5xx cache fallback, `"orientation": "any"`; Worker 4xxx close-code forwarding (local only)। | `tests/deep-audit-fixes.test.cjs`, `remote/jasmine-remote/worker.test.mjs`, `tests/mobile_notices_ui.py` |

---

## Chat Session Persistence & Continuity (Phases 0–6 — 17 Dec 2026, Stage 1 & Stage 2 Live · `198084e3` · `MATCH=True`)

[CHAT_SESSION_PERSISTENCE_PLAN.md](CHAT_SESSION_PERSISTENCE_PLAN.md) के सभी 6 चरण Project Test व Installed Desktop दोनों में अपडेट और सत्यापित हैं (`4,576` ASAR entries, `43/43` staged फ़ाइलें `MATCH=True`, Node `230/230`, Python `61/61`, `6/6` automated चरण पास):

| क्षेत्र | प्रमुख सुधार | सत्यापन स्रोत |
|---|---|---|
| **Safe Chat Merge & Dedup** | `source/electron/services/chat-merge.js`: stale autosave से नए Desktop/voice संदेश सुरक्षित, duplicate message IDs एक canonical एंट्री में collapse, distinct IDs वाले identical text सुरक्षित, confirmed rename (`titleUpdatedAt`) stale autosave से सुरक्षित, ISO व numeric timestamps सही parse। | `tests/chat-session-persistence.test.cjs` (T02, T03, T04, T07, T11) |
| **Durable Selection (`chat-selection.json`)** | `source/electron/services/chat-selection.js` + `flow-main.js` (`organization:selection`): profile-scoped atomic selection metadata (0 संदेश/सीक्रेट), 1-time safe legacy `localStorage` migration, `.corrupt-*` recovery, FaceLock guard, startup पर archived chat कभी auto-reopen नहीं। | `tests/chat-session-persistence.test.cjs` (T01, T09, T10, T12, T13) |
| **Explicit New Chat, Character Switch & Drafts** | `switch.js` + `index-DvzbtQSu.js`: `Jasmine ↔ Jarvis` switch पर नई chat नहीं बनती (केवल `betaSession` reset), `F4e` में ISO timestamp + dedup, fresh/all-archived startup व आखिरी chat delete पर डिस्क पर फालतू खाली `"New Chat"` नहीं बनती (`_unsavedDraft` पहले असली संदेश पर ही सेव)। | `tests/chat-session-persistence.test.cjs` (T04, T05, T08) |
| **Sidebar Previews, Midnight Regrouping & Phone Sync** | `sidebar.js` + `sidebar.css` + `mobile-bridge.js`: हर चैट के नीचे 1-line last-message preview (`.jpreview`), midnight/focus पर auto-regrouping, `Ctrl+K` में `Archived` badge + 1-click `Restore`, first-save race fix (`onChatsSaved`), `bootstrapBridgeSelection()` से >12h बाद भी confirmed Desktop chat पर फ़ोन routing व archived chat पर फ़ोन write block। | `tests/chat-session-persistence.test.cjs` (T04, T06, T09, T11), `tests/phase4-existing.test.cjs` |
| **External Disk Merge, Atomic Merge UI, Date Dividers, Drafts & FaceLock Reload (`9ced1949` Live) + PowerShell BOM/Single-Object Guard (`c616e863` Stage 1)** | `chat-store.js` + `chat-merge.js` + `organization.js` + `flow-main.js` + `mobile-bridge.js` + `main.js` + `preload.js` + `sidebar.js` + `chat-context-helpers.js` + `index-DvzbtQSu.js`: SHA-256/`stat` disk fingerprint, `writeAtomic`/`flushSync` external-change abort, `save-chats` व `organization:select` stale-RAM rejection, live `watchExternalChanges()`, built-in atomic `organization:merge-chats` (Sidebar `⋯` 2-step confirmation), UI-only in-chat `.jdate-divider`, local composer draft recovery (7d TTL, FaceLock-hidden), FaceLock unlock auto-reload (`loadChatsFromDisk`), व UTF-8 BOM + PowerShell 1-object `{ id, messages }` normalization (`T19`)। | `tests/chat-session-persistence.test.cjs` (T14–T19), `tests/chat-continuity-features.test.cjs` |
