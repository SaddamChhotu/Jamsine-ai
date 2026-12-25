# API Cost Manager (#14) और Smart Model Router (#21)

**20 दिसंबर 2026 · Phase 3 · रिलीज़ 18** — Project Test v3.20.0 `3cb2aff4`। Installed Desktop v3.15.0 `963680b0`। MATCH=False अपेक्षित। संयुक्त Desktop अपडेट बाद में अलग अनुमति पर।

[#33 Offline Voice Commands और #29 Personal Voice Dictionary](OFFLINE_VOICE_COMMANDS.md) · चैट में **+ → Local AI → ऑफलाइन वॉइस**। पहचाने शब्द पढ़कर चलाएँ। माइक या आवाज़ उपलब्ध न हो तो टेक्स्ट इस्तेमाल करें।

[#54 Local AI Mode](LOCAL_AI_MODE.md) · चैट में **+ → Local AI** खोलें। निजी टेक्स्ट इसी पैनल में लिखें। सामान्य चैट की मॉडल पसंद बनी रहती है। v3.19 से **My PC** इस पैनल को खोलता है। नीचे के पुराने इंटरफ़ेस ऑडिट में “जुड़ा नहीं” वाला My PC विवरण v3.14 की स्थिति है। Other API अब भी कनेक्ट नहीं है।

[#46 Automation Recorder](AUTOMATION_RECORDER.md) · चैट में **+ → Task Planner → Recorder**। Jasmine की पढ़ने की सेटिंग या समर्थित Windows विंडो का लेआउट रिकॉर्ड करें। सूची जाँचकर सेव करें और एक-एक चरण की पुष्टि करें।

[#15 Task Recovery और #45 Visual Workflow Builder](TASK_RECOVERY_AND_VISUAL_WORKFLOW_BUILDER.md) · चैट चुनें → **+ → Task Planner → Workflow Builder**। अधूरे चरण पर पहले नतीजा जाँचें।

[#24 Smart Task Planner और #25 Answer Verification](SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md) · Chat में **+ → Task Planner**। बिना API के स्थानीय `/plan` और `/verify`। सामान्य Voice, Computer और ऑनलाइन चैट अपने मौजूदा शुल्क और अनुमति नियमों पर रहते हैं।

**पिछली रिलीज़ · #41** — v3.15.0 Stage 2 पूरा। [v3.15.0 का मिलान](../output/315-desktop-match.log) · 46/46 पैच फ़ाइलें और [सामान्य smoke 3/3](../output/project-smoke-20261220-181609-2092/REPORT.md)। #41 के लिए दोबारा पैच न लगाएँ।

**पिछला मिलान** · **20 दिसंबर 2026 · इंटरफ़ेस 2F · v3.14.0** — Project Test और Installed Desktop दोनों पर `661c5230`। MATCH=True। मालिक की अनुमति से Stage 2 पूरा। [मॉडल मेन्यू](../output/ui2f-provider.png) पर Other API और My PC का कनेक्शन उपलब्ध नहीं है। इनकी जानकारी देखने से provider, model या effort नहीं बदलते। Gemini सूची का सामान्य refresh पहले जैसा है। दूसरी tabs में Refresh निष्क्रिय रहता है। संदेश भेजने पर चुना Gemini मॉडल और स्तर लागू रहते हैं। सत्यापन नकली सूची पर हुआ। बिल या निजी key नहीं जाँची।

**पिछले 2D की स्थिति**

Project Test और Installed Desktop 2D `700590e8` में उत्तर नक्शा और Aa स्थानीय हैं। 2D में नक्शे के पन्ने बदलना और खोज स्थानीय हैं। Visual Hub के इनपुट में केवल टाइप करने और फ़ुलस्क्रीन करने पर नमूना जाँच में Send नहीं हुआ। Draw Live और Voice + Draw के अनुरोध अलग हैं। Web विकल्प चालू होना या स्रोतों की गिनती लागत का प्रमाण नहीं है। खोज का संकेत Gemini के उत्तर से मिलता है। मैनुअल मॉडल, स्तर और बजट की नीति यथावत।

पहला बिल्ड `1c1faf8a` · [Interface Stability](INTERFACE_AUDIT_AND_PLAN.md) में stale चयन पर provider के पहले रोक है। सहमति के दौरान खाता बदलने का नकली केस भी पास है। नेटवर्क पर भेजे जा चुके अनुरोध का खर्च हो सकता है। Retry सिर्फ सेटिंग फिर सहेजता है।

**20 दिसंबर · Stage 2 · दोनों कॉपियाँ v3.14.0** — [Chat View और AI Hub](INTERFACE_AUDIT_AND_PLAN.md) की टेक्स्ट चैट में मॉडल और स्तर मालिक चुनते हैं। Low → LOW, Balanced → MEDIUM, High → HIGH। Smart चालू हो तब भी इस रास्ते पर Lite का स्वचालित चयन, स्तर बदलना, दूसरी key या Web बंद करके fallback निष्क्रिय हैं। शीर्षक स्थानीय है। Voice, मोबाइल और दूसरी सेवाओं को इस दावे में शामिल न करें।

- Tier 1 खाते पर हर ID या हर स्तर की उपलब्धता मानकर न चलें। अलग मॉडल, टोकन और Search जैसे टूल की अलग दरें हो सकती हैं। [Google की दरें](https://aistudio.google.com/docs/pricing) व [बिलिंग](https://aistudio.google.com/docs/billing) देखें। हर स्तर की कोई तय रुपये की कीमत यहाँ नहीं दी जाती।
- जवाब में API के लौटाए कुल टोकन और उपलब्ध input/output, thinking व cached विवरण दिखते हैं। स्थानीय `/cost` और बजट रोक पहले से निर्धारित अनुमान पर चलते हैं। आधिकारिक शुल्क Google की रिपोर्ट में देखें। Stop के पहले हुआ उपयोग भी हो सकता है। नया Send या Regenerate एक नया अनुरोध हो सकता है। परीक्षण में वास्तविक key या billing खाते का इस्तेमाल नहीं हुआ।

**v3.12.0** · [AI Tool Builder](AI_TOOL_BUILDER.md) · स्थानीय नमूने और JPEG कॉपियों से Gemini अनुरोध नहीं होता। Voice से पैनल खोलने पर सामान्य Voice सेवा का खर्च हो सकता है।

v3.11.0 · [लाइव बिल्ड](../PROJECT_HANDOVER.md) · [टेस्ट](VERIFY.md)

## खर्च देखना और सीमा लगाना

1. Tray → **Tool Manager & Personal Plugin Store → API costs** खोलें। तारीख़, आज का अनुमान, बची राशि और Standard, Flash Lite व Voice के प्रयास दिखेंगे। Desktop Silent Chat में `/cost` भी स्थानीय उत्तर देता है। Chat में यह संदेश सेव होता है।
2. **Daily budget** में रुपये भरें। खाली रखने पर सीमा बंद है। **0** से नई Gemini कोशिशें रोकें। **Review settings** के बाद Desktop dialog में **Apply settings** चुनें। Cancel पर पुरानी सेटिंग रहती है।
3. शुरुआत में सीमा और वैकल्पिक Smart Model Router दोनों बंद हैं। उदाहरण के लिए Standard ₹0.10, Flash Lite ₹0.05 और Voice ₹0.50 प्रति प्रयास रखे हैं। अपनी औसत दरें भरें। नई दर आगे के प्रयासों पर लगती है। उदाहरण में ₹1 की सीमा पर एक Standard और एक Voice प्रयास के बाद ₹0.40 बचेंगे।
4. बिना लाइव API के जाँचने के लिए ₹0 लगाकर `12 + 5` और `/cost` आज़माएँ। पहले का नतीजा 17 होगा। किसी नए Gemini अनुरोध से पहले बजट की रोक लगेगी। परीक्षण के बाद अपनी पसंद की सीमा फिर सेट करें।

## किस काम को कहाँ भेजते हैं

- समय, तारीख़, आसान दो-संख्या गणना, `/tool`, `/find-tool` और `/cost` जैसे स्थानीय Desktop अनुरोध के लिए कोई Gemini कॉल नहीं चाहिए। वेब खोज या अटैचमेंट वाले सवाल साधारण गणना के रास्ते नहीं जाते। Mobile Bridge भी सादे टेक्स्ट में तय स्थानीय जवाब पहले जाँचता है।
- **Smart Model Router** का पुराना छोटा low-thinking संदेश Flash Lite पर भेजने वाला नियम केवल उन रास्तों के लिए है जो `routeChat` का उपयोग करते हैं। Project Test में `chat:send-text` इस नियम से अलग है।
- हर नए मॉडल या बैकअप कुंजी के प्रयास पर फिर जाँच होती है। Gemini विफल होने पर खोज दूसरे प्रदाता पर नहीं जाती। Computer में केवल दूसरी कुंजी सेव होने से स्क्रीन उस प्रदाता पर नहीं जाती। Studio का स्पष्ट Send और Privacy Shield अपनी जगह बने रहते हैं।

## अनुमान की सीमा

**यह स्थानीय योजना के लिए अनुमान है।** वास्तविक बिल Google के खाते में देखें। यहाँ Google की दरें, मुफ्त कोटा, टोकन, ऑडियो अवधि, टैक्स या दूसरे ऐप का उपयोग सिंक नहीं होता। असफल प्रयास भी गिने जाते हैं। एसडीके की आंतरिक नेटवर्क कोशिशें अलग नहीं गिनी जातीं। Live कनेक्शन और Python में Live speech भेजना अलग प्रयास हैं। चालू स्ट्रीम जारी रह सकती है। यह सीमा v3.11.0 में खुली नई कोशिशों पर है। पुरानी v3.10.0 कॉपी में यह सुविधा नहीं है।

## कोड और संग्रह

- `source/electron/services/api-cost.js` प्रोफ़ाइल में `api-cost-v1.sqlite` बनाती है। नीति और स्थानीय तारीख़ के अनुसार केवल श्रेणी, संख्या और अनुमानित पैसे जमा होते हैं। संदेश, आवाज़, फ़ाइलें और कुंजियाँ इस डेटाबेस में नहीं जातीं। नया दिन लैपटॉप की स्थानीय आधी रात से है।
- `INSERT INTO charges` में एक SQLite trigger शेष राशि जाँचकर उसी statement में पैसा जोड़ता है। अस्वीकृत कोशिश पर गिनती नहीं बदलती। रीड या राइट विफल हो तो नई कॉल रुकती है। `plugins:cost` केवल अधिकृत, अनलॉक पैनल से आता है। पुरानी revision की पुष्टि अमान्य है।
- `gemini-models.js`, `desktop-text-chat.js`, `web-search.js`, `mobile-bridge.js`, `studio/controller.js` और `main.js` के renderer network guard में बजट लागू होता है। Voice में `jasmine_voice/api_cost.py` और Computer में `runner.py` उसी फ़ाइल में लिखते हैं। Electron निजी स्थानीय फ़ाइल का रास्ता `JASMINE_COST_DB` से देता है।
- `tests/api-cost.test.cjs`, `tests/api_cost_test.py` और पैक किए हुए पैनल का `tests/plugin-panel-host.cjs` अस्थायी डेटा इस्तेमाल करते हैं। [वापसी और अपडेट](../installer/UPDATE-GUIDE.md) में ASAR और Python फ़ाइलें साथ जाँचें। दोनों कॉपियाँ v3.11.0 पर हैं। पिछली रिलीज़ की रिकवरी के लिए [बैकअप और लॉग](../PROJECT_HANDOVER.md) देखें। बजट रिकॉर्ड सुरक्षित रखें।
