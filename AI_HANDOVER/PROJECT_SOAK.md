# चार घंटे की स्थानीय प्रोजेक्ट जाँच

**20 दिसंबर 2026 · Phase 3 · रिलीज़ 18** — Project Test v3.20.0 `3cb2aff4`। Installed Desktop v3.15.0 `963680b0`। MATCH=False अपेक्षित। संयुक्त Desktop अपडेट बाद में अलग अनुमति पर।

[#33 Offline Voice Commands और #29 Personal Voice Dictionary](OFFLINE_VOICE_COMMANDS.md) · चैट में **+ → Local AI → ऑफलाइन वॉइस**। पहचाने शब्द पढ़कर चलाएँ। माइक या आवाज़ उपलब्ध न हो तो टेक्स्ट इस्तेमाल करें।

[#54 Local AI Mode](LOCAL_AI_MODE.md) · चैट में **+ → Local AI** खोलें। निजी टेक्स्ट इसी पैनल में लिखें। सामान्य चैट की मॉडल पसंद बनी रहती है।

[#46 Automation Recorder](AUTOMATION_RECORDER.md) · चैट में **+ → Task Planner → Recorder**। Jasmine की पढ़ने की सेटिंग या समर्थित Windows विंडो का लेआउट रिकॉर्ड करें। सूची जाँचकर सेव करें और एक-एक चरण की पुष्टि करें।

[#15 Task Recovery और #45 Visual Workflow Builder](TASK_RECOVERY_AND_VISUAL_WORKFLOW_BUILDER.md) · चैट चुनें → **+ → Task Planner → Workflow Builder**। अधूरे चरण पर पहले नतीजा जाँचें।

[#24 Smart Task Planner और #25 Answer Verification](SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md) · Chat में **+ → Task Planner**। बिना API के स्थानीय `/plan` और `/verify`।

[Stage 1 smoke 3/3](../output/project-stage1-smoke-20261220-205305-6812/REPORT.md)। `Run-Project-4h.cmd --stage1-smoke 963680b0db54f941a9f6ce007ead499d5b2a03de8b1bb66bbce4694634c39e8d` में स्वीकृत Desktop का SHA दें। पूरा 4h रन नहीं हुआ।

**पिछली रिलीज़ · #41** — v3.15.0 Stage 2 पूरा। [v3.15.0 का मिलान](../output/315-desktop-match.log) · 46/46 पैच फ़ाइलें और [सामान्य smoke 3/3](../output/project-smoke-20261220-181609-2092/REPORT.md)। #41 के लिए दोबारा पैच न लगाएँ।

**पिछला मिलान** · **20 दिसंबर 2026 · इंटरफ़ेस 2F · v3.14.0** — Project Test और Installed Desktop दोनों पर `661c5230`। MATCH=True। मालिक की अनुमति से Stage 2 पूरा।

[Desktop पैच 45/45](../output/ui2f-desktop-match.log) · [सामान्य smoke 3/3](../output/project-smoke-20261220-152659-5860/REPORT.md) · [दोबारा खोलना और 44 दृश्य](../output/ui2f-desktop-reopen.log) · [तेज़ टाइपिंग 24/24](../output/ui2f-desktop-typing.log)।

[Stage 1 smoke 3/3](../output/project-stage1-smoke-20261220-150632-32060/REPORT.md) में launcher, chat और Setup जाँचे। [पहला सामान्य smoke](../output/project-smoke-20261220-150326-12116/REPORT.md) दोनों पैक अलग होने से FAIL था। उसका मिलान नियम यथावत है।

`Run-Project-4h.cmd --stage1-smoke <approved-desktop-sha256>` में अंतिम स्वीकृत Desktop रिलीज़ का पूरा SHA-256 दें। इस बार वह 2E के [मिलान रिकॉर्ड](../output/ui2e-desktop-match.log) से लिया। Project Test को Setup के AppHash pin से, Installed को दिए गए पिछले hash से मिलाते हैं। दोनों फ़ाइलों को अंत में दोबारा जाँचते हैं। सामान्य `--smoke` और बिना विकल्प के 4h में दोनों कॉपियों का आपस में मिलान अभी भी अनिवार्य है। Desktop की अनुमति और अपडेट के बाद सामान्य smoke चलाएँ।

इस बार 4h या 24h शुरू नहीं किया।

**पिछले 2D की स्थिति**

**20 दिसंबर · 2D Desktop** — दोनों कॉपियाँ `700590e8`। [अपडेट के बाद छोटी जाँच](../output/project-smoke-20261220-130806-32528/REPORT.md) 3/3 पास, 25 सेकंड। लंबी जाँच का पिछला नतीजा नीचे 2B का है।

20 दिसंबर 2026 · 02:49:42–06:49:46 IST · [चार घंटे की जाँच](../output/project-4h-20261220-024942-11664/REPORT.md) **PASS**। 42/42 समूह सफल, 0 विफल। 2,877 सेवा चक्र, अधिकतम अंतर 5.018 सेकंड। उस समय दोनों कॉपियाँ v3.14.0 38a31e72, MATCH=True। बाद में बने [इंटरफ़ेस 2C और 2D](INTERFACE_AUDIT_AND_PLAN.md) के लिए यह रन दोहराया नहीं गया।

[ताज़ा रिपोर्ट](../output/Project-4h-Status.md) · [पहले छोटा परीक्षण](../output/Project-smoke-Status.md) · [लाइव हैंडओवर](../PROJECT_HANDOVER.md)

इसे एक बार शुरू करने पर Windows में स्थानीय Python प्रक्रिया काम करती है। रिपोर्ट पढ़ने के लिए किसी AI सत्र की ज़रूरत नहीं। PC को चालू और जागता रखें। सोने, रीस्टार्ट या प्रोजेक्ट में बदलाव के बाद परिणाम अधूरा हो सकता है। प्रोफ़ाइल पर असली ऐप खोलना ज़रूरी नहीं है। हर रन के लिए अलग फ़ोल्डर बनता है।

## परिणाम पढ़ें

20 दिसंबर के 02:49 वाले रन की [लाइव CMD विंडो](../output/project-4h-20261220-024942-11664/Watch-Live.cmd) इसी फ़ोल्डर की status.json और events.jsonl पढ़ती है। इसे दोबारा खोलने के लिए Watch-Live.cmd चलाएँ। यह विंडो बंद करने पर भी मुख्य परीक्षण चलता रहेगा।

- `RUNNING` में आखिरी समय, पास हुए समूह और असफल लॉग देखें। हर 15 सेकंड में सारांश बदलता है। `status.json` में प्रक्रिया का PID है। दो मिनट से ज़्यादा पुरानी स्थिति हो तो PID और समय जाँचें। पुरानी RUNNING फ़ाइल पास होने का प्रमाण नहीं है।
- `PASS` के लिए 14,400 सेकंड की सेवा जाँच, 42 समूह और अंतिम मिलान चाहिए। `FAIL`, `INTERRUPTED`, `STOPPED` और `ERROR` पर संबंधित लॉग जाँचें। अंतिम स्थिति के लिए उस रन की `REPORT.md` देखें।
- `output/project-4h-…/` में `events.jsonl`, क्रमांक के साथ हर टेस्ट का लॉग, `health/samples.jsonl` और `health.log` देखें। पहले विफल टेस्ट, उस समय की वजह और उसी टेस्ट का बाद का परिणाम मिलाएँ। बाद में पास होना पहले की विफलता नहीं मिटाता। लॉग स्थानीय रखें।
- यदि रोकना हो तो **उसी रन के फ़ोल्डर** में `STOP` नाम की खाली फ़ाइल बनाएँ। कुछ सेकंड लग सकते हैं। अचानक प्रक्रिया बंद करने पर पुरानी RUNNING स्थिति रह सकती है।

## जाँच का दायरा

1. लगातार हर पाँच सेकंड में `tests/phase7-soak.cjs` के Doctor, Recovery, in-memory SQLite, लोकल गणना और नकली Voice/Bridge की जाँच। एक मिनट के आसपास नमूना दर्ज होता है। अधिकतम अंतर 30 सेकंड से बड़ा हुआ तो रन बाधित माना जाएगा। RSS सिर्फ़ इस Node प्रक्रिया का है।
2. शुरुआत में, दो घंटे बाद और 3 घंटे 45 मिनट पर नौ-नौ समूह। Launcher check, Node, Python Voice, review scanner, Documents, Mobile, plugin, पैक की चैट और Setup preflight। बीच के 15 मिनट वाले अंतरालों में 15 अतिरिक्त समूह। कुल 42 समूह हैं, हर समूह में कई केस हो सकते हैं। एक समूह की सीमा सात मिनट है।
3. `tests/project_soak.py` शुरुआत और अंत में दोनों app.asar के SHA-256 की तुलना करता है। सेवाओं का fingerprint भी जाँचा जाता है। डुप्लिकेट supervisor पर फ़ाइल लॉक है। रन अपने आप इंस्टॉल, अपडेट, बिल्ड या पुनः प्रयास नहीं करता।

## खर्च और सीमाएँ

किसी ChatGPT या Codex सत्र को चलाए रखने की आवश्यकता नहीं है। परीक्षण में वास्तविक AI सेवा या API key की ज़रूरत नहीं है। अलग वातावरण, नकली उत्तर, Node socket guard, Python audit hook, स्थानीय browser fixtures और सीमित नेटवर्क वाले UI टेस्ट इस्तेमाल होते हैं। ये उपाय परीक्षण के लिए हैं। Windows के दूसरे प्रोग्रामों का नेटवर्क या उपयोगकर्ता की अपनी Jasmine चैट इससे नियंत्रित नहीं होती।

वास्तविक खर्च, नेटवर्क, मॉडल की उत्तर गुणवत्ता, माइक, कैमरा, Windows DPI और पूरी Desktop प्रक्रिया की चार घंटे की मेमोरी इस जाँच से सिद्ध नहीं होती। असली डिवाइस की [बाकी सूची](PENDING_TESTS.md) अलग है।

## बाद में नया रन

पहले [रिपोर्ट](../output/Project-4h-Status.md) और पुराने PID जाँचें। नया परीक्षण चाहिए तो प्रोजेक्ट रूट में `Run-Project-4h.cmd` खोलें और उसका विंडो खुला रखें। `Run-Project-4h.cmd --smoke` लगभग 20 सेकंड की अलग जाँच है। बिना विकल्प का पुराना `phase7-soak.cjs` अब भी 24 घंटे का है। सामान्य 6/6 परीक्षण में चार घंटे वाला रन अपने आप शुरू नहीं होता।
