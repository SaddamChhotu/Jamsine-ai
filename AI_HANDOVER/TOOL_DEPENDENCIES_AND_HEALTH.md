# Tool Dependency Manager और Tool Health Monitor · #47 और #49

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) · Project Test। Health panel पर keyboard और संकीर्ण खिड़की की जाँच। इसमें निर्भरता डाउनलोड या बदलना शामिल नहीं है। [ऑफ़लाइन जाँच](VERIFY.md)

20 दिसंबर · यह सुविधा v3.14.0 में Project Test और Installed Desktop दोनों पर है। [पैच की पुष्टि](../PROJECT_HANDOVER.md) और [मालिक के बचे परीक्षण](PENDING_TESTS.md) देखें।

[स्थिरता ऑडिट](AUDIT_FIXES.md#stability-20261219) के **S1–S3 सुधार Stage 1 Project Test (`c84ebc5d`) में लागू और 6/6 पास हैं** (Disable → Enable से असफल Check sample नहीं हटता, क्षमता सूची runtime कमी दिखाती है, और एक खराब सूची स्वतंत्र टूल नहीं रोकती)।

## v3.13.0 से उपलब्ध जाँच

v3.14.0 में पढ़ने योग्य सूची के अंदर खराब टेक्स्ट रिकॉर्ड भी अलग रखे जाते हैं। सही टूल चलने और अपडेट होने के बाद भी खराब रिकॉर्ड रहता है ताकि बाद में उसकी जाँच हो सके। अगर पूरी JSON क्षतिग्रस्त हो तो रजिस्टर लिखना बंद रहता है। [टूल की वापसी](TOOL_UPDATES_AND_SMART_ROLLBACK.md) देखें।

Tray → Tool Manager → **My tools** में Tool health देखें। Refresh से अभी जाँचें। पैनल खुला और खाली होने पर My tools में हर 30 सेकंड में जाँच होती है। टूल पर काम करते समय यह रीफ़्रेश रुकता है।

- Store में जोड़ने से पहले JavaScript और Node का संस्करण दिखता है। तय टेक्स्ट फ़ंक्शन हर बार नए सीमित JS context में अधिकतम 12,000 अक्षरों पर चलते हैं। इन फ़ंक्शन का स्रोत केवल ऐप से आता है। ये अलग OS प्रोसेस नहीं हैं। स्थानीय स्किल अपनी हर ज़रूरी स्टेप और उसके वर्ज़न की जाँच करती है।
- AI Tool Builder में Python 3.11.15 और Pillow 12.3.0 चाहिए। ये ऐप में पहले से हैं। नया डाउनलोड, अतिरिक्त अनुमति या Gemini अनुरोध नहीं है। केवल चुने हुए runtime घटकों के हैश और version metadata जाँचे जाते हैं। अलग प्रक्रिया में sandbox योजना और अलग Python वर्कर में JPEG बनती है।
- फ़ोटो टूल पर **Check sample** दबाएँ। यह कृत्रिम फ़ोटो पर उसकी योजना और JPEG वर्कर चलाता है। ताज़ा नतीजा और समय उसी टूल पर दिखते हैं। विफल जाँच उस प्रीसेट को रोकती है। `c84ebc5d` पर इसी सत्र में Disable करने के बाद भी असफल परिणाम उसी पैकेज से जुड़ा रहता है। सफल नमूने के बाद ही Enable उपलब्ध होगा। कारण ठीक करने के बाद सफल Check sample से पुष्टि करें। वास्तविक फ़ोटो और आउटपुट नहीं छुए जाते।
- लाइब्रेरी गायब होने पर उस पर निर्भर सभी फ़ोटो टूल रुकते हैं। टेक्स्ट टूल और उनके Voice काउंटर चालू रहते हैं। एक पैकेज खराब होने पर सही फ़ोटो प्रीसेट अलग पढ़े जाते हैं। पूरी JSON न पढ़ी जा सके तो फ़ोटो रजिस्टर सुरक्षित रखकर बंद होता है। मूल runtime को विश्वसनीय बिल्ड से बहाल करें। अनजान पैकेज इंस्टॉल न करें।

## Code and tests

`source/electron/services/plugins/tool-health.js`, `photo-codec.js`, `photo-builder.js`, `registry.js` and `panel.*` use the existing guarded IPC. Run `node --test tests/photo-builder.test.cjs tests/plugin-store.test.cjs`. The [full suite](VERIFY.md) also opens the packed panel with a temporary profile. Never remove real dependencies for a test.

[Tool Manager](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · [Photo Builder](AI_TOOL_BUILDER.md) · [Live status](../PROJECT_HANDOVER.md)
