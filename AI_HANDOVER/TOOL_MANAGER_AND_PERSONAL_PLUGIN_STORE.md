# Tool Manager और Personal Plugin Store · v3.9.0

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) · Project Test। Plugin Store में छोटे आकार, keyboard और लंबी पंक्तियों की जाँच। असली registry पर कोई बदलाव नहीं। [ऑफ़लाइन जाँच](VERIFY.md)

[S3 सुधार](AUDIT_FIXES.md#stability-20261219) · `c84ebc5d` पर खराब JSON अपनी सूची तक सीमित है। स्वतंत्र सत्यापित टूल उपलब्ध रहते हैं। नाम और निर्भरता की पूरी जाँच होने तक नया टूल जोड़ना, स्किल बनाना और टेक्स्ट टूल हटाना रुकता है। स्किल या टेक्स्ट का नया असमर्थित schema मिलने पर लोड रुकता है।

**v3.14.0** · [Tool Update Assistant और Smart Rollback](TOOL_UPDATES_AND_SMART_ROLLBACK.md) · अपडेट का अंतर देखें और बिना आउटपुट बदले पुराना टूल बहाल करें।

**v3.13.0** · [Tool Dependency Manager और Tool Health Monitor](TOOL_DEPENDENCIES_AND_HEALTH.md) · निर्भरताएँ देखें और Check sample चलाएँ।

**v3.12.0** · [AI Tool Builder](AI_TOOL_BUILDER.md) · AI Tool Builder में JPEG कॉपी का नमूना और पैकेज देखें। मंज़ूरी के बाद My tools → Choose photos से चलाएँ। एक जैसे विकल्प पर मौजूदा टूल मिलता है।

Phase 2 की पहली रिलीज़, #42 और #50 दोनों कॉपियों में उपलब्ध हैं। दोनों में v3.10.0 से [Skill Builder और Smart Tool Selection](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) भी है। किसी काम का दूसरा नाम देने पर मौजूदा टूल दिखता है। [लाइव बिल्ड स्थिति और टेस्ट](../PROJECT_HANDOVER.md) देखें।

v3.11.0 में Tray → Tool Manager → **API costs** पर [API Cost Manager और Smart Model Router](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) भी मिलता है। यह अलग बजट सेटिंग है। नया प्लगइन जोड़ना आवश्यक नहीं है।

## अपना पहला टूल चलाएँ

1. चलती हुई Jasmine को Tray से Quit करें। Desktop से **Jasmine AI** खोलें। Tray → **Tool Manager & Personal Plugin Store** चुनें।
2. **Personal Plugin Store** में Word Count चुनें। चाहें तो नाम बदलें। **Check & add** दबाएँ। असली Desktop पुष्टि में नाम, काम, उदाहरण और अधिकार जाँचकर ही Add plugin चुनें। Cancel पर कुछ नहीं जुड़ता।
3. **My tools → Try it** में `नमस्ते Jasmine` का उत्तर `2` होगा। Try it में डाला टेक्स्ट चैट में नहीं जाता। Desktop Silent Chat में डिफ़ॉल्ट नाम का उदाहरण `/tool word-count नमस्ते Jasmine` है। हिंदी नाम रखने पर कार्ड पर दिखा हुआ पूरा कमांड इस्तेमाल करें। `Plugins dikhao` से भी स्थिति देखें।
4. जुड़ा हुआ टूल Store में देखें। v3.10.0 में दोबारा जोड़ने के बजाय उसका नाम दिखेगा। पुरानी एंट्री वैसी ही रहनी चाहिए। Disable के बाद कमांड और पुराना Voice अनुरोध रुकना चाहिए। Enable से फिर चलाएँ। Remove के लिए दूसरी पुष्टि चाहिए।
5. असली Skills के साथ परीक्षण के लिए नई नमूना Skill लें। दोनों ऐप एक ही प्रोफ़ाइल और Skills फ़ोल्डर पढ़ते हैं। पुरानी Skill हटाने पर उसका पूरा फ़ोल्डर Windows Recycle Bin में जाता है। वहाँ से उसे वापस ला सकते हैं। किसी निजी Skill को परीक्षण के लिए न हटाएँ।

## क्या उपलब्ध है

| Plugin v1.0.0 | नियम | उपलब्ध रास्ते |
|---|---|---|
| Word Count | स्पेस, टैब या नई लाइन से अलग शब्दों की संख्या | Try it, Silent Chat, वैकल्पिक Voice |
| Character Count | स्पेस सहित Unicode code points, संयुक्त अक्षर में कई हो सकते हैं | Try it, Silent Chat, वैकल्पिक Voice |
| Unique Lines | पहली प्रति रखता है, बड़े और छोटे अक्षर अलग मानता है | Try it, Silent Chat |
| Clean Spacing | शुरुआत और अंत की खाली जगह हटाता है, बीच की कई खाली जगहों को एक करता है | Try it, Silent Chat |

- Voice डिफ़ॉल्ट रूप से बंद है। दोनों गिनती वाले टूल में जोड़ते समय इसे चुन सकते हैं। अगला Voice agent session उपलब्ध जगह होने पर टूल लेता है। कुल 40 की मौजूदा सीमा है। Voice AI को काम का विवरण और संख्या मिलती है। Voice में सामान्य मॉडल और ऑडियो लागत लागू हो सकती है। निजी नाम और स्थानीय फ़ाइल का रास्ता टूल घोषणा में नहीं जाते।
- स्थानीय गणना को कोई नई API key, नेटवर्क, फ़ाइल या कमांड अधिकार नहीं मिलता। इनपुट 1 से 12,000 UTF-16 units तक है। Chat में संदेश सामान्य तरीके से सेव होते हैं। Desktop Silent Chat इस कमांड से ऑनलाइन शीर्षक नहीं बनाता और चिह्नित टूल संदेश अगली Silent Chat की मॉडल हिस्ट्री से बाहर रखता है। निजी नमूनों के लिए Try it चुनें।
- पुरानी Skills निर्देश हैं। उनके नाम, उदाहरण, समस्याएँ और वर्ज़न सूची में आते हैं। बिना घोषित वर्ज़न के स्थानीय संशोधन समय दिखता है। निर्देशों से फ़ाइल, इंस्टॉल या ऑनलाइन भेजने की नई अनुमति नहीं मिलती। नया मनमाना कोड, बाहरी marketplace, AI Tool Builder या नया routine scheduler इस रिलीज़ में नहीं है।

## Host contracts

- `source/electron/services/plugins/registry.js` में चार तय functions हैं। `personal-plugins.json` (userData, schemaVersion 1) में केवल चयन और स्थिति हैं। पढ़ने पर फ़ाइल नहीं बनती। खराब सूची पर लिखना और चलाना दोनों रुकते हैं। 64 एंट्री तक, 60 अक्षर तक का नाम, अलग ID और हर enable पर नया Voice handle मिलता है।
- जोड़ने से पहले Skills, सक्रिय session tools, आरक्षित नाम और मौजूदा plugins के साथ नाम जाँचें। स्थानीय sandbox में उसी function पर दो synthetic cases सहित पाँच अनिवार्य जाँचें होती हैं। अधूरी जाँच पर इंस्टॉल रुकता है। Desktop dialog के बाद सटीक चयन और कोड के digest पर एक बार की `install` अनुमति खर्च होती है। प्रोजेक्ट, लॉक, खाता, Stop या सूची बदलने पर पुरानी मंज़ूरी अमान्य होती है।
- `panel-manager.js`, `panel-preload.js` और `panel.html/css/js` में अलग sandboxed window है। `plugins:list`, `plugins:plan` (v3.10.0 से), `plugins:change`, `plugins:run` केवल उस पैनल के मुख्य frame से स्वीकार होते हैं। `plugins:refresh` सिर्फ़ सूचना है। `plugins:voice` मुख्य ऐप के frame से आता है। सभी invoke चैनल `preload.js` में हैं और लॉक में बंद हैं।
- `prepare` और `dispatch` में वर्तमान स्थिति जाँची जाती है। Try it का `runQueued` Emergency Stop की कतार में चलता है। बंद या हटाए टूल को पुराने काम से दोबारा नहीं चला सकते। `voice-beta-manager.js` और bundled `IEe` केवल opt-in count tools भेजते हैं। पुरानी Skills के लिए `skills-handlers.js` और Python `agent.py` आखिरी समय पर स्थिति जाँचते हैं, भले ही live sync देर से पहुँचे।
- स्थानीय plugin हटाने पर Store से दोबारा जोड़ सकते हैं। पुरानी build में लौटने के लिए [दो-चरण गाइड](../installer/UPDATE-GUIDE.md) और [लाइव लॉग](../PROJECT_HANDOVER.md) देखें। ASAR और बदली Python फ़ाइलों को एक साथ मानें। प्रोफ़ाइल वापस लिखने की ज़रूरत नहीं है।

## परीक्षण

`node --test tests/plugin-store.test.cjs`, bundled Python से `plugin_voice_test.py` और `python -B tests/plugin_panel_ui.py` चलाएँ। आखिरी जाँच में अलग अस्थायी Electron host असली Project ASAR से पैनल और sandbox पढ़ता है। Desktop पुष्टि नकली है। यह पूरी ऐप, असली प्रोफ़ाइल या माइक्रोफ़ोन का लाइव टेस्ट नहीं है। [VERIFY.md](VERIFY.md) में पूरा क्रम है।
