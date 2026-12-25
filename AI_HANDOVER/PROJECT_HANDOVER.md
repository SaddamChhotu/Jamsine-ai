# Jasmine · Classic और बाहरी Windows Guide की जाँच

**25 दिसंबर · v3.20.0 पहले का स्थानीय Desktop** · [Plan25 और Installed मिले](../output/desktop25/match.json) · [अलग Windows TEST Setup](../installer/candidates/TEST-YO89v9/Jasmine-AI-Setup-3.20.0-TEST.exe) · [manifest](../installer/candidates/TEST-YO89v9/TEST-manifest.json)। पहले से अपडेट Desktop पर Setup दोबारा चलाने की जरूरत नहीं।

**25 दिसंबर · [Plan25 का वर्तमान रिकॉर्ड](../PROJECT_HANDOVER.md)** · [चरण रोकना और बदलना](SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md) · [वास्तविक और कृत्रिम प्रमाण](VERIFY.md) · [बाकी काम](PENDING_TESTS.md)।

**25 दिसंबर · [Keyboard native_wait PASS](../output/stop22-verification/premove-keyboard-1798184230514707500.json)** · [पहली कोशिश](../output/stop22-verification/premove-keyboard-1798184193151686400.json) 4173.3387 ms में fixture_validation तक पहुँची। दूसरी 523.0199 ms में मूल wait के अंदर, callback से return 0.1082 ms, counter 0, hook समाप्त, marker साफ़। केवल keyboard श्रेणी दर्ज हुई। पुराने तीनों standalone hardware tests अब पूरे हैं। [46 स्थानीय जाँचें](VERIFY.md)। आगे वास्तविक worker और HUD के साथ संयुक्त takeover तथा release का प्रमाण बाकी। [ताज़ा स्थिति](../PROJECT_HANDOVER.md)।

**25 दिसंबर · [Smart22 एक स्क्रीन पर पूरा Guide sample PASS](S3_GUIDE_MODE.md#smart22-dec25)** · पहले के failures सुरक्षित हैं। इस टेस्ट को फिर न चलाएँ। वास्तविक Voice व सामान्य ऐप की अलग जाँच बाकी। [मुख्य लॉग](../PROJECT_HANDOVER.md)।

**25 दिसंबर · Smart22** · [84.31 सेकंड बाद timeout](../output/smart22-live-check/windows-hwnd.jsonl) में Start event नहीं मिला। कोई marker trial नहीं हुआ। [स्थानीय 37/37](VERIFY.md)। केवल अलग lab launcher में समय और logs अलग किए। [मुख्य स्थिति](../PROJECT_HANDOVER.md) पहले पढ़ें। अगला प्रमाण पहले देखे गए marker के उसी HWND के नष्ट होने, अवधि और तीनों exit 0 का है। असली mic/Live, Classic और mixed DPI अलग लंबित हैं।

**22 दिसंबर · [Smart22 Voice जाँच](S3_GUIDE_MODE.md#smart22-voice-check)** · 9/9 जुड़े mock केस और 51 regression पास। असली Windows प्रयास 1 में इनपुट स्थिर रहा पर helper ने stale लौटाया। अभी marker pass न मानें। आगे की स्थिति [मुख्य लॉग](../PROJECT_HANDOVER.md) में। 

**25 दिसंबर · Work25 · सत्यापित शॉर्टकट** · Project Test v3.20.0 `7063ef06`। [मुख्य शॉर्टकट](../Open%20Jasmine%20AI%20-%20Project%20Test.lnk) → output/Work25। Installed v3.20.0 `05ba060a` अलग है। [लाइव स्थिति](../PROJECT_HANDOVER.md)।

पहले की रिपोर्टें और संबंधित विवरण नीचे हैं।

**22 दिसंबर · [Stop22 सुरक्षा जाँच](S3_DESKTOP_POINTER.md#stop22-safety)** · Verify 6/6 exit 0, Node 431/431, Python 173/173, privacy 420, packed UI 6,000 और Setup 4,648/24 पास। हार्डवेयर की पुष्टि तक बाहरी क्लिक का विस्तार रोकें। आठ offline Windows attempts में 0 button notifications, सभी exit 1। पहले दो focus पर रुके। दो में 3 s के भीतर सही input नहीं मिला। दो में move से पहले mouse_move और अंतिम दोनों में प्रतीक्षा के दौरान mouse_other से Stop मिला। माँगे हुए चरण में Esc और mouse_move की पुष्टि बाकी है। कोई automatic retry नहीं।

पहले के चरण नीचे हैं।

**22 दिसंबर · Step 1** · [Action22 · Esc और takeover जाँच](S3_DESKTOP_POINTER.md#action22-stop-audit)। केवल निरीक्षण और mocks। Pending click के दौरान hardware Stop का प्रमाण बाकी है। बाहरी ऐप में नए क्लिक और नया build अभी रोकें।

## 22 दिसंबर 2026 · Action22 · S3 और एक स्वीकृत स्थानीय क्लिक

[नया Stage 1 शॉर्टकट](../output/Action22/Open%20Jasmine%20AI%20-%20Project%20Test.lnk) · [फ़ाइलों के अंतर](../output/action22-verification/changes.diff) · [मूल, Guide22 और Action22 के SHA-256](../output/action22-verification/verified.json)

**दायरा** · सामान्य S3 planner के परिणाम की जाँच मजबूत हुई है। केवल अलग Windows टेस्ट में एक बटन के लिए नई पुष्टि और परिणाम की जाँच जोड़ी है। Chat, Guide या आवाज़ से सीधे क्लिक करने का नया रास्ता नहीं है। `/pointer move` केवल माउस चलाता है। पुराने Guide के संकेत या पिछले मौखिक अनुरोध को क्लिक की अनुमति न मानें।

### तीन दोहराए गए दोष और सुधार

- नकली स्क्रीन पर Tab के बाद क्षणिक बदलाव आया और स्क्रीन पहले जैसी हो गई। पुराना कोड अगला Enter भेजकर done बता सकता था। अब अगले observation में असर गायब हो तो अगली कार्रवाई से पहले unverified पर रुकता है।
- मॉडल का उत्तर आने तक स्क्रीन बदल जाए तो पुराना कोड अगले इनपुट से पहले ही पिछला कदम सफल बताता था। अब fresh frame, लक्ष्य, Stop, माउस और action की जाँच के बाद ही action_verified निकलता है।
- DONE के बाद अंतिम स्क्रीन पहली अवस्था में लौट जाए तो पुराना कोड status unverified के साथ भी verified का काउंटर बढ़ाता था। अब अंतिम readback मिले बिना सफलता दर्ज नहीं होती। केवल wait होने पर शेष जाँच उसी पुराने step की रहती है।
- `resources/jasmine-computer/runner.py` में `_loop`, `_exec_safe_action` और `_pointer_move` देखें। पहले कदम के ठीक पहले की image तुलना तक process memory में रहती है। कोई नया screenshot log नहीं है। सामान्य S3 की तुलना अभी भी दृश्य बदलाव और मॉडल के आकलन पर निर्भर है। किसी अन्य जगह का लगातार बना हुआ बदलाव अपेक्षित परिणाम के बराबर नहीं है। ऐसी स्थिति के लिए ऐप का अपना प्रमाण चाहिए।

### स्थानीय क्लिक की सुरक्षा सीमा

`target_guard.py` का `ButtonProof` और `runner.py` का `_confirmed_button_step` केवल `tests/s3_pointer_windows.py` के भरोसेमंद adapter से जुड़े हैं। उसमें अपनी प्रक्रिया, विंडो, child handle, control ID, स्थान, सही label, focus, visibility और point hit की जाँच है। पहले पुष्टि में No चुना रहता है। निर्णय की कुल सीमा 30 सेकंड है और अनुमति के बाद अधिकतम 8 सेकंड बचते हैं। काम बदलने पर या समय बीतने पर पुरानी अनुमति इस्तेमाल नहीं होती। टेस्ट दोबारा चलाने पर फिर अनुमति चाहिए।

प्रभाव का प्रमाण उसी control से एक WM_COMMAND और बदला हुआ label है। दो संकेत, एक भी संकेत न मिलना, गलत label या दूसरा control सफलता नहीं दे सकते। Stop, focus loss या उपयोगकर्ता के माउस लेने पर क्लिक फिर से नहीं किया जाता। पहले ही Windows को भेजा input वापस नहीं लिया जा सकता।

### स्थानीय जाँच और वास्तविक Windows प्रमाण

| कहाँ और क्या चला | परिणाम |
|---|---|
| मूल में `./resources/voice-runtime/venv/Scripts/python.exe -B -X utf8 -m unittest discover -s tests -p 'advanced_computer_test.py'` | [पहले 3 असफल, exit 1](../output/action22-verification/red.log) · [फिर 33/33, exit 0](../output/action22-verification/green.log) |
| वही आदेश, अतिरिक्त approval और race cases सहित, Action22 में | [41/41 mock, exit 0](../output/action22-verification/unit-ready.log) |
| Action22 में `.\\Rebuild-Project-Test-App.bat --quiet --pack` | [exit 0](../output/action22-verification/rebuild.log) · offline rebuild, 4,648 entries |
| नीचे वाला Windows आदेश, मालिक की अलग अनुमति से दो बार | [पहला exit 1](../output/action22-verification/own.log) · [दूसरा exit 0](../output/action22-verification/own2.log) |

```powershell
# केवल अलग अनुमति से। वास्तविक माउस चलेगा। अपने बटन पर एक क्लिक होगा।
$env:JASMINE_OWN_BUTTON_MANUAL_FOCUS='1'
.\\resources\\computer-runtime\\venv\\Scripts\\python.exe -B -X utf8 -u tests\\s3_pointer_windows.py --own-button
```

पहले रन में पुष्टि के बाद movement के दौरान Stop लगा। click वाला चरण नहीं आया और restore छोड़ा गया। रुकने का सटीक कारण दर्ज नहीं था। दूसरे रन से पहले सिर्फ़ टेस्ट में Stop की वजह और notification count की जानकारी जोड़ी। इसके लिए किसी कुंजी का मान नहीं लिखा। दूसरी स्वीकृति के बाद move readback, 125% DPI पर 116×116 marker, 0 px offset और ring area 324 से 375 मिले। एक ही WM_COMMAND और उसी button के “Check once” से “Checked once” होने पर **attempted=1, verified=1** मिला। Stop पर देर से आया marker नहीं दिखा। मूल माउस स्थिति बहाल हुई। यह S3 की वास्तविक input विधि और अलग fixture का परिणाम है। इस रन में मॉडल, वास्तविक Live, microphone, बाहरी ऐप या किसी भुगतान सेवा का उपयोग नहीं हुआ।

[Action22 में Verify-All-Tests.cmd --quiet](../output/action22-verification/verify.log) ने छह चरण पास किए, exit 0। Node 430/430, Python 162/162, privacy 420, packed Playwright और 6,000 संदेश। Setup का --check 4,648/24 था। कोई installer नहीं बनाया। शुरुआती source संपादन की एक inline Python script में कोष्ठक की syntax जाँच exit 1 रही। वह फ़ाइल लिखने से पहले रुकी थी। सुधार के बाद compilation और regressions पास हुए।

### अगला काम

1. Hardware Esc और Ctrl+Alt+Esc का स्वतंत्र प्रमाण अभी अधूरा है। पहले Guide के अतिरिक्त stopped traces में भी physical_esc नहीं मिला। वापसी से पहले वास्तविक Stop और takeover का कारण और परिणाम अलग देखें।
2. किसी बाहरी ऐप के लिए पहले read-only adapter से एक अनोखा control और उसका अपेक्षित परिणाम मापें। तभी अलग स्वीकृति पर harmless action का परीक्षण करें। पूरे S3, Windows MCP या Live पर Send, Pay, Delete, submit और system बदलाव की प्रति लक्ष्य पुष्टि अभी लागू और सत्यापित नहीं है।
3. Guide22 एक स्वतंत्र पुरानी कॉपी है। दोनों में v3.20.0 और ASAR `339cbc6c` समान हैं। बदलाव बाहरी Python में हैं। Action22 के लिए `runner.py` का SHA-256 `7ad36a13…` और `target_guard.py` का `b50f4122…` भी जाँचें। rollback के लिए दूसरी कॉपी पर लिखे बिना पुरानी Guide22 का उपयोग करें। मूल source के लिए [बैकअप](../output/action22-verification/before/) और diff मिलाकर केवल अपने बदलाव उलटें। ऐप एक बार में एक ही खोलें।


पहले के चरणों का रिकॉर्ड नीचे है।

## 22 दिसंबर 2026 · Guide22 और वास्तविक Windows Calculator

**नई जाँच** · एक डिस्प्ले पर 125% scaling रही। [पहली अलग विंडो](../output/guide22-verification/calculator-lab/resources/app/index.js) ने Guide22 के पैकेज से DesktopGuide और मुख्य IPC handlers चलाए। वास्तविक Windows UI Automation और अलग overlay का उपयोग हुआ। लॉगिन, FaceLock और Live session की स्थिति synthetic थी। इन मानों से किसी वास्तविक session में प्रवेश नहीं किया। परीक्षण में सामान्य AI और action fallback उपलब्ध नहीं थे।

| परिस्थिति | परिणाम |
|---|---|
| सामने दिखते Calculator पर `Where is the Seven button in Calculator?` | Text payload पर पाँच सेकंड दिखाने की पुष्टि। कुल 8,732 ms |
| `Calculator में आठ बटन कहाँ है?` | नकली Live begin और commit पर उसी Guide से पाँच सेकंड दिखाने की पुष्टि। कुल 6,813 ms |
| `Where is Seven or Eight in Calculator?` | एक स्पष्ट लक्ष्य माँगा। कोई अनुमान नहीं |
| `/guide "Calculator" "Seven"` के दौरान `chat:abort-text` | abort स्वीकार होने से stopped उत्तर तक 120 ms। यह overlay के हटने का माप नहीं है |
| परीक्षण विंडो से Calculator को ढका | Seven, Eight और quoted अनुरोध पर सुरक्षा जाँच ने रोका। इससे पुराने संदेश का एक संभावित कारण दोहराया गया। पुराने Live प्रयास की वजह निश्चित नहीं है |

सफल रन में पहले और बाद का pointer बिंदु एक था और परीक्षण विंडो का focus बना रहा। Calculator का मान पहले और बाद में 0 था। Calculator पर कोई click नहीं किया। Clipboard और हर मध्यवर्ती pointer बिंदु का स्वतंत्र माप नहीं हुआ। बाद में लॉग की पंक्तियाँ 11–13 में एक missing और दो stopped दिखे। उनकी वजह अनिश्चित है। उन्हें hardware Esc का प्रमाण न मानें।

**अलग दृश्य जाँच** · [केवल टेस्ट का observer](../output/guide22-verification/calculator-esc/resources/app/observer.py) ने Guide22 का अपना Python code चलाया और उसके draw, hide, destroy और EscFilter के निर्णय देखे। 120 DPI पर UIA ने Seven का rect (1502,683) से (1598,746) दिया। उसका केंद्र और marker tip दोनों (1550,714) निकले। पहले trace में draw लौटने से hide लौटने तक 5,016 ms थे। यह software geometry और Windows window के अपने checks का प्रमाण है। अंतिम स्क्रीन के pixels का स्वतंत्र readback और Eight का hotspot माप नहीं है।

**बाद की जाँच** · Esc trace की पंक्तियाँ 2 और 4 में Calculator के 7 का केंद्र और pointer tip (246,788) और (573,429) पर मिले। दोनों में माउस के आरंभ और अंत के बिंदु अलग थे और Guide stopped पर पहुँचा। दोनों में hide और destroy लौटे। पंक्ति 3 में draw का प्रमाण नहीं मिला। रुकने का सटीक कारण इन घटनाओं से तय नहीं होता। इनका श्रेय हार्डवेयर Esc को न दें।

**Esc बाकी** · मालिक ने बताया कि उन्होंने यह परीक्षण नहीं किया। पहले माप में marker अपनी समय सीमा पर हटा। दिखाई देते marker के बीच hardware Esc का निर्णायक trace नहीं मिला। इसे पूरा करने के लिए अलग Esc check में Check Esc दबाकर 7 पर संकेत आते ही Esc दबाएँ। तभी पास मानें जब trace में draw_return, physical_esc, hide, destroy और outcome stopped हों।

**प्रमाण** · [Calculator परिणाम](../output/guide22-verification/calculator-lab/results.json) · [पहले रन](../output/guide22-verification/calculator-lab/events.jsonl) · [Esc trace](../output/guide22-verification/calculator-esc/trace.jsonl) · [Esc IPC](../output/guide22-verification/calculator-esc/events.jsonl)

**दोबारा चलाए गए स्थानीय परीक्षण** · `output/Guide22` में `node --test ../guide22-verification/packed-callbacks/tests/desktop-guide.test.cjs` [26/26 exit 0](../output/guide22-verification/calculator-routes.log) और `./resources/computer-runtime/venv/Scripts/python.exe -B -X utf8 -m unittest discover -s tests -p 'desktop_guide_test.py'` [13/13 exit 0](../output/guide22-verification/calculator-native-regression.log)। ये mocked regressions हैं। अलग host scripts की syntax जाँच और JSON परिणामों के assertions पास हुए। ऐप का code या build नहीं बदला। नीचे पहले के 6/6 परिणाम हैं।

**अगली सीमा** · सामान्य Jasmine Chat, वास्तविक Live या Classic आवाज़, physical mouse takeover, Ctrl+Alt+Esc, अन्य DPI और कई डिस्प्ले अप्रमाणित हैं। इस परीक्षण के लिए सामान्य प्रोफ़ाइल, microphone या paid API नहीं चली। परिणामकारी कार्रवाई से पहले प्रति लक्ष्य पुष्टि और परिणाम की स्वतंत्र जाँच अलग काम हैं।

---


## 22 दिसंबर 2026 · नया Stage 1 · केवल Project Test

नया build **v3.20.0** है। [Guide22 फ़ोल्डर](../output/Guide22/) में [Open Jasmine AI - Project Test.lnk](../output/Guide22/Open%20Jasmine%20AI%20-%20Project%20Test.lnk) का उपयोग करें। पुराने project और installed app एक ही डेस्कटॉप प्रोफ़ाइल का उपयोग कर सकते हैं। दूसरे Jasmine सत्र के चलते नई कॉपी न खोलें। सत्र समाप्त होने पर अपने काम को सुरक्षित करके ट्रे से सामान्य Quit करें। दोनों संस्करण एक साथ शुरू न करें।

- नया ASAR SHA-256 `339cbc6c8c5247fb5ffb30048db028864201115486726b80b9b3c2cc47ea9526`। [पैकेज मिलान](../output/guide22-verification/stage-check.json) और [हर एंट्री का SHA-256](../output/guide22-verification/verified-files.json)। 4,648 एंट्री सहित पाँच native modules को मूल और कॉपी के source से मिलाया। 328 अतिरिक्त फ़ाइलें भी मिलीं। स्वतंत्र सत्यापन के बाद केवल नई कॉपी के `installer/jasmine-320-pins.isi` में AppHash बदला। दोनों `pyvenv.cfg` के home इसी कॉपी के Python पर हैं।
- [पहले के हैश](../output/guide22-verification/baseline.json) में मूल पैकेज `72bb677e` और अलग पुराना `cbe81be8` हैं। पुरानी दोनों ASAR, pins और शॉर्टकट सुरक्षित हैं। वापसी के लिए नई कॉपी सामान्य Quit करें। किसी फ़ाइल को पुराने प्रोजेक्ट पर कॉपी न करें। वहाँ पुरानी JS और संपादित बाहरी Python साथ हैं। Installed Desktop के अंतिम दर्ज hash `963680b0` से MATCH=False है। इस बार Installed को नहीं खोला, पढ़ा या बदला।

### अलग फ़ोल्डर में चलाए गए आदेश

| आदेश | नतीजा |
|---|---|
| `.\Rebuild-Project-Test-App.bat --quiet --pack` | [exit 0](../output/guide22-verification/rebuild.log) · स्थानीय offline pack |
| `node --test ..\guide22-verification\packed-callbacks\tests\desktop-guide.test.cjs` | [26/26, exit 0](../output/guide22-verification/packed-callbacks.log) · ASAR से निकाले सात modules और मूल fixtures, transport और audio नकली |
| `python -B -X utf8 tests\interface_ui.py --packed --external-guide-only` | [exit 0](../output/guide22-verification/packed-guide.log) · पैक किया renderer, नकली IPC |
| `.\Verify-All-Tests.cmd --quiet` | [6/6, exit 0](../output/guide22-verification/verify.log) · launcher, Node 430/430, Python 151/151, privacy 420, पैक्ड UI और Setup preflight |

ये स्थानीय स्वचालित जाँच हैं। UI tests में mock और अस्थायी प्रोफ़ाइल का उपयोग हुआ। इस चरण में असली आवाज़, Calculator, external app click, भौतिक Esc, takeover या अन्य monitor नहीं जाँचे गए। पिछला अलग बटन परीक्षण नीचे दर्ज है। Setup ने केवल `--check` चलाया। कोई installer, नया ZIP, cloud deployment या paid API नहीं चला।

### अगला मालिक परीक्षण

1. Calculator और नई Jasmine कॉपी साथ दिखाएँ। Jasmine को focus में रखें। Text में `Where is the Seven button in Calculator?` जाँचें। लक्ष्य अनोखा, सुरक्षित और खुला हो तो करीब पाँच सेकंड के लिए संकेत दिखना चाहिए। OS माउस, focus, clipboard और calculator value न बदलें।
2. उसी लक्ष्य को ढककर और दो एक जैसे लक्ष्य देकर जाँचें। कोई संकेत या कार्रवाई नहीं होनी चाहिए। फिर दिखाई देते संकेत पर Esc और Stop देखें। दूसरे अनुरोध से पुराना संकेत हटना चाहिए।
3. नई स्वीकृति पर ही वास्तविक Live और अलग fresh Classic connection जाँचें। `Calculator में आठ बटन कहाँ है?` पर कोई click या script नहीं चलनी चाहिए। पुराना final या replay किसी tool को अनुमति न दे। पहले अनुरोध के बाद Classic को नई बातचीत चाहिए हो सकती है।
4. परिणामकारी कार्रवाई की ताज़ा पुष्टि, सफलता के स्वतंत्र प्रमाण और सभी रास्तों पर verbal Stop की जाँच अभी खुली है। वास्तविक ऐप में Send, Pay, Delete या submit को परीक्षण के लिए इस्तेमाल न करें।

---

**नीचे 21 दिसंबर का पुराना source रिकॉर्ड है।** उस दिन पैकेज अलग होने के कारण 6/6 अधूरा था। ऊपर का परिणाम केवल Guide22 का है।


21 दिसंबर 2026 · v3.20.0 source · [मुख्य कार्य लॉग](../PROJECT_HANDOVER.md) ही वर्तमान स्थिति का स्रोत है। [रास्ते और सीमाएँ](S3_GUIDE_MODE.md) तथा [स्थानीय प्रमाण](../output/classic-guide-review-20261221/) देखें। यह जाँच किसी प्रकाशित build की स्वीकृति नहीं है।

## क्या बदला

- **Classic** · उसी socket पर पहले अनुरोध का final अगले की अनुमति ले सकता था। पहले 16 में 12 कृत्रिम क्रमों में यह दोहराया गया। पहली regression जाँच 1/3, exit 1 और फिर 3/3, exit 0 थी। विस्तृत जाँच में पुराने client queue के कारण 7/8, exit 1 मिला। अंतिम 8/8 में पुराने और नए शब्द एक जैसे हों या अलग, दूसरी onset, resume, Stop, पुराने socket, उलटे क्रम, duplicate और reconnect की जाँच है। अलग नए socket और नई आवाज़ पर केवल एक अधिकृत worker POST वाला सकारात्मक परीक्षण है। HTTP, transport, speech, UI और provider नकली थे।
- **फ़ाइलें** · पिछले Classic चरण में `source/dist/assets/index-DvzbtQSu.js`, `source/electron/main.js`, `source/electron/services/voice-beta-manager.js`, `tests/{advanced-computer,desktop-guide}.test.cjs`। बाद की स्थानीय Guide जाँच में `source/dist/chat-context-helpers.js`, `source/electron/services/computer-overlay.js`, `resources/jasmine-computer/{target_guard,desktop_guide}.py`, `tests/desktop-guide.test.cjs`, `tests/desktop_guide_test.py`, `tests/guide-intent.json`, `tests/s3_pointer_windows.py`, `tests/automation-recorder.test.cjs` और `tests/studio_voice_test.py`। अंतिम दो में केवल अधूरे mocks बदले। Review की सूची में इस पन्ने और JSON fixture को स्पष्ट रूप से जोड़ा।
- **सत्यापन** · [manager का पृथक अंतर](../output/classic-guide-review-20261221/classic-manager.diff), [बाद की source और test फ़ाइलों के अंतर](../output/classic-guide-review-20261221/source.diff), [SHA-256](../output/classic-guide-review-20261221/source-sha256.tsv)। बैकअप Classic सुधार के बाद का है। Git की आधार प्रति उपलब्ध नहीं है। इन अंतरों को पूरे पुराने P0 का diff न मानें।
- **संपादक की घटना** · `voice-beta-manager.js:1346` में `at<=Math.max(this._lastClassicAt||0,this._classicStoppedAt||0)` सही है। वर्तमान SHA-256 `288fb30c9fb6768baec2a6c4b749fa84904880453f7965dae5af6117ff6d58bf` है। दुर्घटना से पहले दर्ज पहले दस अंक मिले। जानबूझकर किए बदलाव सिर्फ़ memory में उलटने पर ज्ञात पुराना P0 SHA-256 `23cdafed28b324e22cafa84e685cb87269b5cad76043d84781b9c5143c2f1f53` हूबहू मिला। दुर्घटना के ठीक पहले के अलग पूरे hash की प्रति नहीं है। `win_tools.py:545` भी साफ़ है।

## परिणाम

सभी कमांड प्रोजेक्ट की जड़ से। नीचे के Node और Python समूहों में कई समान टेस्ट हैं। इन्हें जोड़कर कुल संख्या न निकालें।

| कमांड | परिणाम | लॉग |
|---|---|---|
| `node --test tests/desktop-guide.test.cjs` | 26/26 · exit 0 | [Guide](../output/classic-guide-review-20261221/guide.log) |
| `node --test --test-reporter=spec --test-name-pattern='Classic correlation' tests/desktop-guide.test.cjs` | 8/8 · exit 0 | [Classic](../output/classic-guide-review-20261221/classic.log) |
| `node --test --test-reporter=spec tests/desktop-guide.test.cjs tests/advanced-computer.test.cjs tests/owner-voice.test.cjs` | 46/46 · exit 0 | [routing](../output/classic-guide-review-20261221/routing.log) |
| `./resources/voice-runtime/venv/Scripts/python.exe -B -X utf8 -m unittest discover -s tests -p '*guide_test.py'` | 20/20 · exit 0 | [Python](../output/classic-guide-review-20261221/python-guide.log) |
| `./resources/computer-runtime/venv/Scripts/python.exe -B -X utf8 -u tests/desktop_guide_windows.py --passive` | अलग वास्तविक window, पाँच जाँच · exit 0 | [Windows](../output/classic-guide-review-20261221/windows.log) |
| `./resources/computer-runtime/venv/Scripts/python.exe -B -X utf8 -u tests/s3_pointer_windows.py --own-button` | मालिक की अनुमति और `JASMINE_OWN_BUTTON_MANUAL_FOCUS=1` के साथ exit 0 | [अलग बटन](../output/classic-guide-review-20261221/windows.log) |
| `./Verify-All-Tests.cmd --quiet` | पहले Node 429/430, फिर Python 150/151, तीसरे में चरण 5 पर रुक गया। तीनों exit 1 | [पहला](../output/classic-guide-review-20261221/verify.log) · [दूसरा](../output/classic-guide-review-20261221/verify2.log) · [तीसरा](../output/classic-guide-review-20261221/verify3.log) |
| `node installer/build-full-320.cjs --check` | अलग चरण 6 · exit 1 · पुरानी ASAR से index-DvzbtQSu.js अलग | [Setup](../output/classic-guide-review-20261221/preflight.log) |
| `python -B -X utf8 tests/interface_ui.py --external-guide-only` | exit 0 · source और नकली IPC। संदेश में पुराना “packed” लेबल है | [renderer](../output/classic-guide-review-20261221/ui-guide.log) |

तीसरे पूरे रन के चरण 1–4 पास हुए। Node 430/430, Python 151/151 और privacy scan में 418 फाइलें थीं। [Recorder 5/5](../output/classic-guide-review-20261221/recorder.log) और [Studio 11/11](../output/classic-guide-review-20261221/studio.log) अलग से भी पास हुए। चरण 5 में `interface_ui.py --packed` की बाइट जाँच पर `chat-context-helpers.js`, `chat-workspace.js` और `index-DvzbtQSu.js` अलग मिले। उसके बाद navigation timeout आया। इस जाँच को छोड़कर 6/6 घोषित न करें।

दस्तावेज़ और JSON की सूची जोड़ने के बाद `python AI_HANDOVER/export_review.py` ने [420 फ़ाइलें जाँचीं, exit 0](../output/classic-guide-review-20261221/privacy-final.log)। कोई ZIP नहीं लिखी।

### पुरानी ASAR बदले बिना source से अलग दोबारा जाँच

| कमांड | परिणाम |
|---|---|
| `python -B -X utf8 tests/interface_ui.py` | [exit 0](../output/classic-guide-review-20261221/ui-source.log) |
| `python -B -X utf8 tests/auxiliary_ui.py` | [exit 0](../output/classic-guide-review-20261221/auxiliary.log) |
| `python -B -X utf8 tests/reopen_ui.py` | [exit 0](../output/classic-guide-review-20261221/reopen.log) |
| `python -B -X utf8 tests/long_history_ui.py --audit` | [exit 0 · 6,000 संदेश](../output/classic-guide-review-20261221/history.log) |

PowerShell में `aux.log` का अंतिम प्रदर्शन विफल रहा। मूल फ़ाइल Python से पढ़कर उसके समान बाइट `auxiliary.log` में रखे। [दस्तावेज़ और export सूची का अंतर](../output/classic-guide-review-20261221/handover.diff) भी अलग है।

## वास्तविक Windows प्रमाण की सीमा

- एक 1920×1080 डिस्प्ले, 120 DPI, 125%। passive में shown, stop, stale, missing और ambiguous। शून्य इनपुट संकेत। focus, clipboard sequence और OS pointer अपरिवर्तित रहे।
- मालिक की अलग अनुमति वाले S3 action में पहला प्रयास बिना focus के exit 1 था। अलग पूर्व जाँच exit 3 पर रुकी, उसमें test चला ही नहीं। अगली अनुमति पर केवल fixture को सक्रिय करने के लिए अधिकतम 15 सेकंड का इंतज़ार था। असली click से पहले foreground, button hit, Esc और input guard आवश्यक रहे। एक WM_COMMAND, “Checked once” readback, 116×116 marker, offset 0,0 और ripple area 324 से 375 मिला। Stop के बाद देर का marker नहीं बचा और माउस लौट आया। `verified=1` movement का था। क्लिक की स्वतंत्र पुष्टि इसी fixture की थी।
- यह native जाँच अंतिम भाषा नियमों के पहले की थी। वास्तविक Live, microphone, speaker, Classic provider, Calculator, Notepad, Chrome, physical Esc या Ctrl+Alt+Esc, takeover, अन्य DPI और कई मॉनिटर अभी बाकी हैं। पुराने Live में कोई बदलाव नहीं।

## अगला सुरक्षित क्रम

1. Build की अलग अनुमति मिलने पर स्वतंत्र Stage 1 में JS और Python मिलाएँ। फिर सभी छह चरण चलाएँ। पुराने शॉर्टकट, Live और Installed को परीक्षण के लिए न बदलें।
2. स्पष्ट ऐप और control पहले UIA से दिखाएँ। वास्तविक आवाज़ पर late final, नया socket, focus loss और Stop जाँचें। गलत या ढके control पर शून्य इनपुट और शून्य marker आवश्यक हैं।
3. Guide के संकेत से क्लिक की अनुमति कभी न लें। `runner.py:1469–1546` स्क्रीन बदलने और लक्ष्य के प्रमाण की जाँच करता है। हर app का अर्थपूर्ण नतीजा उससे सिद्ध नहीं होता। `jasmine_voice/safety.py:430–451` में हर GUI action के लिए परिणामकारी अनुमति लागू नहीं है। Send, Pay, Delete, submit, registry और system settings को अलग लक्ष्य और प्रभाव की ताज़ा पुष्टि के बिना न चलाएँ। पहले नकली controls पर अस्वीकृति, बदला हुआ लक्ष्य और दोहराई हुई अनुमति जाँचें।
4. `agent_service.py:694–707` में आवाज़ से रुकना Python काम से जुड़ा है। सभी S3 रास्तों पर verbal Stop, input release और overlay हटने की देरी अलग मापें। पहले ही OS को दिया गया input वापस नहीं लिया जा सकता। पुरानी UIA स्थिति, अस्पष्ट निर्देश या अप्रमाणित नतीजे पर सफलता की घोषणा न करें।
5. वापस जाने के लिए स्थानीय `before/` के hash और वर्तमान फ़ाइल का अंतर पहले देखें। केवल अपने चुने हुए बदलाव हटाएँ। दूसरे संपादनों या फ़ोल्डरों को पूरी तरह वापस न लिखें।
