# Skill Builder (#27) और Smart Tool Selection (#48)

**v3.14.0** · [टूल अपडेट और वापसी](TOOL_UPDATES_AND_SMART_ROLLBACK.md) · अलग से चलने वाला टेक्स्ट टूल v1.1.0 पर जा सकता है। सेव किए और नए क्रम में मूल v1.0.0 फ़ंक्शन चलते हैं ताकि पुरानी स्किल के नतीजे स्थिर रहें।

**v3.12.0** · [AI Tool Builder](AI_TOOL_BUILDER.md) · `/find-tool` में सेव किए फ़ोटो टूल का पूरा नाम खोजें। फ़ोटो Desktop पर चुनें। टेक्स्ट वाले क्रम में फ़ोटो टूल नहीं जुड़ता।

v3.10.0 के लिए [Tool Manager](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) खोलें। कौन सी कॉपी पर यह उपलब्ध है, [लाइव स्थिति](../PROJECT_HANDOVER.md) में देखें।

## एक छोटा उदाहरण

1. Tray → Tool Manager → Personal Plugin Store में **Unique Lines** और **Word Count** देखें। जो टूल पहले से नहीं है, उसके लिए **Check & add** करें। Voice की ज़रूरत नहीं है।
2. **Skill Builder** में `duplicate lines hatao phir shabd gino` लिखें और **Find tools** दबाएँ। या क्रम से दोनों टूल चुनकर **Preview steps** दबाएँ।
3. उदाहरण की तीन पंक्तियाँ `Tea  time`, `Coffee` और `Tea  time` हैं। पहला टूल दोहराई पंक्ति हटाता है। दूसरा बची दो पंक्तियों में **3** शब्द गिनता है। हर चरण का नतीजा देखें।
4. `Study Count` नाम दें, **Check & save skill** दबाएँ और स्थानीय पुष्टि पढ़ें। **My tools → Try it** में अपने उदाहरण से जाँचें। दो बार `One two` अलग-अलग पंक्तियों में लिखने पर नतीजा **2** है।
5. Desktop chat में `/find-tool डुप्लीकेट लाइनें हटाओ फिर शब्द गिनो` इसी स्किल को खोजेगा। `/tool study-count One two` उसे चलाएगा। वास्तविक ID कार्ड पर देखें। Chat में संदेश सेव होते हैं। संवेदनशील इनपुट के लिए chat का इस्तेमाल न करें।

## चयन और सीमाएँ

- पहले नाम या ID, फिर हिंदी, Hinglish और English की तय सूची से मिलान होता है। `शब्द गिनो`, `shabd gino` और `count words` एक ही काम हैं। पहले से सेव क्रम को अलग नाम से दोबारा नहीं बनाया जाता। पुरानी `SKILL.md` स्किल के लिए सूची में केवल विवरण मिलता है।
- कोई टूल गायब या बंद हो तो Store या My tools खोलें। अस्पष्ट अनुरोध में खुद क्रम चुनें। खोज अपने आप कुछ जोड़ती, चालू या सेव नहीं करती। प्रीव्यू में तय उदाहरण ही चलता है।
- उपलब्ध चार स्थानीय टूल में से 2 या 3 अलग चरण चुनें। Unique Lines और Clean Spacing टेक्स्ट बदलते हैं। Word Count या Character Count को अंत में रखें। Clean Spacing सभी whitespace को समेटता है, इसलिए अलग-अलग पंक्तियाँ बनाए रखने के लिए पहले Unique Lines लगाएँ।
- ये स्किल Desktop तक सीमित हैं। Voice के लिए पहले से अनुमति वाले अलग काउंटर ही उपलब्ध हैं। कोई नया Python script, arbitrary code, API, mobile command या cloud permission नहीं बनती।

## कार्यान्वयन और जाँच

`source/electron/services/skills/builder.js` में नाम, क्रम और फ़ाइल की जाँच है। `services/plugins/registry.js` मौजूदा `skills/library.js` का read-only snapshot लेकर योजना बनाती है। `plugins:plan` पैनल के लिए सीमित है। Desktop chat का `/find-tool` स्थानीय है। `services/plugins/panel.*` में खोज, उदाहरण और My tools हैं।

सेव से पहले sandbox में उदाहरण और खाली इनपुट की जाँच, native confirmation, ताज़ा revision और एक बार की save अनुमति आवश्यक हैं। `userData/personal-skills.json` में schemaVersion 1 के तहत नाम, ID, enabled, activation और हर चरण का plugin ID, key और version रहता है। इनपुट और आउटपुट वहाँ नहीं लिखे जाते। यह फ़ाइल मूल plugins और पुरानी स्किल फ़ाइलों से अलग है।

हर चरण पर उपलब्धता, अनुमति और Stop की जाँच होती है। निर्भर टूल बंद करने पर स्किल रुकती है। टूल हटाने से पहले उस पर निर्भर स्किल हटाएँ। स्किल हटाने पर मूल टूल रहते हैं। v3.10.0 से यह सुविधा दोनों कॉपियों में है। पिछले वर्ज़न की रिकवरी के लिए [Stage 2 बैकअप](../PROJECT_HANDOVER.md) में ASAR और Voice फ़ाइलें साथ रखें। साझा प्रोफ़ाइल में सेव फ़ाइलें रहने दें।

`tests/plugin-store.test.cjs` चयन, अनुमतियाँ और पुराने अनुरोध जाँचता है। `tests/plugin_voice_test.py` Voice का दायरा जाँचता है। `tests/plugin_panel_ui.py` और `tests/plugin-panel-host.cjs` अस्थायी डेटा के साथ पैक किया पैनल दो आकारों पर चलाते हैं। मालिक की पुष्टि और वास्तविक माइक्रोफ़ोन की जाँच अलग है।
