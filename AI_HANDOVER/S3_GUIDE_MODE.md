# Jasmine Guide Mode · बाहरी Windows कंट्रोल

**Safe25** · “point to the Seven button in Calculator” में Seven कंट्रोल है और Calculator ऐप। “Calculator में Seven बटन दिखाओ” और समान स्पष्ट अनुरोध स्थानीय रास्ते से जाँचे गए। अस्पष्ट “point to Seven in Calculator” पर अनुमान नहीं। [रूटिंग परीक्षण](../output/safety25/guide.log) में नकली transcript व transport थे। [अलग Windows नमूना](../output/safety25/passive.log) में असली UIA, click-through और stale/stop cleanup। [Planner में स्थानीय चरण](SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md)। सामान्य Live अथवा Classic microphone pass अभी नहीं।

**25 दिसंबर · Plan25 · तीन रास्तों से एक असली बाहरी नमूना** · [Windows प्रमाण](../output/combined25/routes/windows-retry.jsonl), [Exit 0](../output/combined25/routes/exit-retry.json)। 120 DPI पर SmartFixture का Example, centered hit-test, सही bounds, click-through और nonactivation। निजी helper और अलग monitor के PID/HWND मिले, तीनों marker नष्ट हुए। 5777 संचयी samples में cursor, clipboard sequence, foreground, focus, last input या बटन सूचना का बदलाव दर्ज नहीं हुआ।

| रास्ता | अवधि | क्या जाँचा |
|---|---|---|
| Text | 5031 ms | lab renderer से chat:send-text IPC और असली handler |
| Classic | 5031 ms | adapter व manager, नकली socket, audio और transcript |
| Python Voice | 5062 ms | synthetic utterance, pipeline व AppChannel, renderer callback और IPC |

[पहला प्रयास](../output/combined25/routes/windows-combined.jsonl) Smart22 पर Text 4859 ms बाद stale। [trace](../output/combined25/routes/branches-text.jsonl) में observe line 309 पर 550 ms से पुराना sample। कारण के रूप में CPU, UIA या tracing अलग से सिद्ध नहीं हुए। दूसरे प्रयास में Plan25 का समान Guide code, UIA thread पर प्रति-call tracing हटाकर resolve की अवधि मापी, भारी suite अलग चलाई। सुरक्षा की सीमा वही रही। यह खुला Jasmine profile, provider, वास्तविक microphone या Calculator का end-to-end pass नहीं है।

<a id="smart22-dec25"></a>
## 25 दिसंबर · Smart22 में बाहरी Guide का सत्यापित नमूना

[Windows प्रमाण](../output/smart22-live-check/windows-hwnd-ready.jsonl) और [exit](../output/smart22-live-check/exit-hwnd-ready.json) · `python -I -B -X utf8 run.py --own-window` से Electron, sample और wrapper सभी exit 0। एक स्क्रीन 120 DPI (125%)। Start के बाद SmartFixture में Example बटन पर 5000 ms। अलग निरीक्षण और draw की निजी pipe में PID 1936 व HWND 5703594 मिले, parent और launcher 36936। पूरे बटन की सीमा मिली, मध्य में hit-test ने मूल बटन पाया, overlay layered, transparent और nonactivating था। 2005 samples में cursor, clipboard sequence, focus, foreground, last input नहीं बदले, notifications 0। पहले से देखा handle style पढ़ने के दौरान 1400 के साथ गायब मिला और अंत में नष्ट होने की पुष्टि हुई। पुराने failed रन के लिए कारण अब भी अनुमान है। एक सफल Windows जाँच को न दोहराएँ।

असली Windows UIA, Win32, Electron IPC और Smart22 helper थे। अलग lab में कृत्रिम Voice transcript, mocked transport, login/session और speaker state थे। इस जाँच से असली microphone, Classic provider, सामान्य Jasmine प्रोफ़ाइल में Calculator या बहु-मॉनिटर प्रमाणित नहीं हैं।

[21/21 hidden_cleanup](../output/smart22-live-check/hidden-cleanup.log) में असली LayeredWindow और Win32 destruction को process बंद होने से पहले देखा। दिखाना और Stop, बदला लक्ष्य, ढका किनारा, focus loss, pipe cancel और paint failure का कारण simulated था। smart, outline, note तीनों में hide → destroy → disarm, दूसरी destroy सुरक्षित व पुराने handle पर flush विफल हुआ। [Classic 16/16](../output/smart22-live-check/classic-extra.log) में production callback और manager के चुने हिस्से, नकली audio/socket/UI/helper। पाँच स्थानीय परिणाम और 11 रुकावटें, कोई action dispatch नहीं।

**25 दिसंबर · Smart22** · [84.31 सेकंड बाद timeout](../output/smart22-live-check/windows-hwnd.jsonl) में Start event नहीं मिला। कोई marker trial नहीं हुआ। [स्थानीय 37/37](VERIFY.md)। केवल अलग lab launcher में समय और logs अलग किए। [मुख्य स्थिति](../PROJECT_HANDOVER.md) पहले पढ़ें। अगला प्रमाण पहले देखे गए marker के उसी HWND के नष्ट होने, अवधि और तीनों exit 0 का है। असली mic/Live, Classic और mixed DPI अलग लंबित हैं।

**25 दिसंबर · Work25 · सत्यापित शॉर्टकट** · Project Test v3.20.0 `7063ef06`। [मुख्य शॉर्टकट](../Open%20Jasmine%20AI%20-%20Project%20Test.lnk) → output/Work25। Installed v3.20.0 `05ba060a` अलग है। [लाइव स्थिति](../PROJECT_HANDOVER.md)।

पहले की रिपोर्टें और संबंधित विवरण नीचे हैं।

<a id="smart22-voice-check"></a>
## Smart22 का ऑफ़लाइन Voice और Windows परीक्षण

**23 दिसंबर · [Win32 पहचान जाँच](../output/smart22-live-check/windows-identity.jsonl)** · Smart22 में असली Windows नमूना, 120 DPI, एक स्क्रीन। कृत्रिम transcript, speaker/session और transport। दोनों स्रोतों में समान marker PID 21412, launcher/parent 30004 और HWND 7670880। पहले sample का आकार, nonactivation और केंद्र hit-test सही। [18 UIA resolve](../output/smart22-live-check/branches-identity.jsonl) 108.44–237.8 ms। draw 35.23 ms, observe line 311। marker मिलने से helper shown तक 5017 ms। फिर 20 ms बाद sample.py:80 पर style assertion असफल। guard abort, reportedShown false। [Exit](../output/smart22-live-check/exit-identity.json) 1। इस प्रयास में न अंतिम duration मिली न सफ़ाई का प्रमाण।

**उसी दिन · [अदृश्य Win32 जाँच](../output/smart22-live-check/hwnd-probe.log)** · अलग बंद की गई विंडो पर pywin32 GetWindowLong शून्य देता है। मूल Win32 ने ERROR_INVALID_WINDOW_HANDLE (1400) लौटाया। पुराने failure में ऐसा हो सकता है, उस समय native code दर्ज नहीं था। अब lab में पहले सत्यापित HWND, error 1400, IsWindow false और किसी अन्य दिखाई देते marker का न होना, चारों साथ मिलने पर ही बीच में हटी विंडो का निष्कर्ष स्वीकार होता है। खुली विंडो की गलत style, कोई नया marker या zero style अपने आप स्वीकार नहीं होता। अंत में handle नष्ट होना और sample process exit 0 भी जाँचा जाता है। [पुराने चार lab scripts](../output/smart22-live-check/before-hwnd/) सुरक्षित हैं। Smart22 ऐप नहीं बदला।

**22 दिसंबर · 23:56 · [Windows जाँच 2](../output/smart22-live-check/windows-traced.jsonl)** · कृत्रिम Voice शब्द, असली Electron IPC और UIA। एक स्क्रीन 120 DPI (125%)। Start के बाद पाँच सेकंड की तैयारी। अलग Example बटन पर 5016 ms का सही आकार, केंद्र से hit-test उसी बटन का, nonactivating, click-through और हटना देखा। 1454 samples में cursor, clipboard sequence, foreground, fixture focus और last input में बदलाव नहीं मिला, notifications 0। [Trace](../output/smart22-live-check/branches.jsonl) में 13 सफल resolve 241.36–389.87 ms, draw 23.78 ms और observe line 311 से shown। पुराने stale की वजह तय नहीं हुई। इस बार fixture की Windows message pump और tracing दोनों बदली थीं। [Electron और wrapper exit 1](../output/smart22-live-check/exit.json), sample 0। पुराने assertion में launcher 6328 और overlay 3124 के PID बराबर होने की उम्मीद थी। तब parent और window handle दर्ज नहीं थे। पूरे रन को FAIL ही रखें।

**सुधार केवल lab में** · [वास्तविक अलग venv जाँच](../output/smart22-live-check/identity-unit.log) में Node का launcher, Python worker का parent निकला। [identity.cjs](../output/smart22-live-check/identity.cjs) में प्रत्यक्ष Python या उसके सत्यापित launcher और बच्चे का मिलान होता है। निजी stderr से draw का PID और HWND, दूसरे process के Win32 निरीक्षण से हूबहू मिलने चाहिए। गलत parent, दूसरा handle, missing proof और वही launcher ID भर देने से जाँच पास नहीं होती। सभी 10 पहचान व 11 stale जाँचें exit 0। [पुराने संस्करण](../output/smart22-live-check/before-identity/) सुरक्षित।

**22 दिसंबर · 23:51 · [11/11 अलग simulated जाँचें](../output/smart22-live-check/stale-cases.log)** · [stale_cases.py](../output/smart22-live-check/stale_cases.py) ने Smart22 desktop_guide.py और lab trace को नकली समय और लक्ष्य से चलाया। सामान्य स्थिति line 311, Stop 333, मालिक/guard की स्थिति 306, बीच में provider रुकना 309, लक्ष्य खोना 319, पुराना या दोहराया sample 321, runtime ID या bounds बदलना 327। नकली UIA में 549 ms स्वीकार और 551 ms पर line 289 में stale। 550 ms की शर्त अपरिवर्तित। इससे पिछली Windows विफलता का कारण तय नहीं होता।

22 दिसंबर · [अलग नमूना](../output/smart22-live-check/)। यह Project Test के बाहर स्थानीय परीक्षण है। इसे सामान्य ऐप या वास्तविक Live सत्र की जगह न चलाएँ। मुख्य पैकेज और सुरक्षा की समय सीमाएँ नहीं बदलीं।

- Python में Smart22 का _ProsodyTap → _NonAgentSpeakerGate → VoiceGuide → AppChannel → RTVIServerMessageFrame चला। बोले गए शब्द, speaker state और transport कृत्रिम थे। असली microphone, पहचान, signed-in session और provider की जाँच बाकी है।
- Smart22 ASAR से renderer bundle, electron/main.js और computer-overlay.js की source bytes मिलाई गईं। callback और IPC handler के चुने हिस्से चले। login, FaceLock और live session के test doubles सिर्फ अलग process में हैं। किसी action dispatcher का रास्ता नहीं दिया गया।
- [9/9 ऑफ़लाइन](../output/smart22-live-check/offline2.log)। हिंदी और Hinglish, chat, ambiguity, Stop, session change, blur, duplicate और stale। हर केस में speculative transcript और गलत PCM से commit नहीं हुआ। यहाँ helper नकली था।
- [Windows प्रयास 1](../output/smart22-live-check/windows.jsonl) में असली Electron IPC, Smart22 DesktopGuide और अलग गैर-सक्रिय Win32 Example बटन था। 1 स्क्रीन, 120 DPI, 125%। Start के पाँच सेकंड बाद 639 samples। cursor, clipboard sequence, foreground, fixture focus, last input में कोई बदलाव नहीं मिला। notifications 0। helper ने stale दिया, marker नहीं देखा गया, localOnly सही और reportedShown false। **FAIL**। PowerShell exit 0 से Electron का exit पता नहीं चला। sample process exit 0 केवल नमूने के साफ़ बंद होने का प्रमाण है।
- पहले Python smoke में asyncio के Windows loopback socket पर offline guard ने exit 1 दिया। नया loop अब imports से पहले बनता है और उसके बाद network guard सक्रिय रहता है। mock mobile mute को synchronous करने पर 9/9 दोबारा पास। test launcher अब वास्तविक child exit और result दोनों देखता है।

**दोबारा जाँच की सीमा** · उपयोगकर्ता की अलग तैयारी के बाद ही GUI जाँच। trace.py से branch, बदले field के नाम, समय और केवल टेस्ट marker की प्रक्रिया व window पहचान दर्ज होती है। कोई clipboard content, key, screenshot या निजी window title नहीं। sample अब Windows संदेशों पर जागता है। trace का समय पर असर हो सकता है। पुरानी सुरक्षा जाँच को ढीला न करें।

## Smart22

**प्रमाण की सीमा** · [तीनों शैलियों का रेंडर](../output/smart22-verification/visual-check.png) Smart22 के वास्तविक guide_art और Comet से कृत्रिम बटन पर बना है। [18 synthetic जाँचें](../output/smart22-verification/lifecycle.log) में असली Python draw/observe के साथ नकली UIA, घड़ी, विंडो और input guard थे। इनमें Stop, cancel, ढका किनारा, बदला लक्ष्य, फ़ोकस और पाँच सेकंड की अवधि जाँची गई।

**असली Windows पर अधूरा** · 1920×1080 और 120 DPI पर [पहला प्रयास](../output/smart22-verification/windows.log) और [दूसरा प्रयास](../output/smart22-verification/windows2.log) exit 1। passive fixture की पहली pointer जाँच में GetCursorPos या GetClipboardSequenceNumber में बदलाव से तुरंत रोक लगी। दोनों का एक संयुक्त assertion था। कौन बदला और क्यों, पता नहीं चला। नया outline और note इस जाँच में पहुँचे ही नहीं। अगली बार दोनों संकेतों के अलग boolean रखें। clipboard का असली डेटा न पढ़ें। काम करते Live से अलग, केवल मालिक तैयार हों तो ही नमूना चलाएँ।

22 दिसंबर 2026 · Project Test v3.20.0। वर्तमान कॉपी का निर्णय प्रोजेक्ट की जड़ के [लाइव लॉग](../PROJECT_HANDOVER.md) और मुख्य शॉर्टकट के Arguments से करें। नीचे पुराने प्रयोग भी हैं।

Jasmine को फ़ोकस में रखकर दूसरी विंडो का कंट्रोल साथ दिखाएँ। Guide पाँच सेकंड के लिए जगह बताता है। यह अनुमति, क्लिक या अगली कार्रवाई की मंज़ूरी नहीं देता।

| अनुरोध | व्यवहार |
|---|---|
| `Calculator में सात बटन कहाँ है?` या `/guide "Calculator" "Seven"` | सही Windows नाम मिलने पर गोल काला तीर। पर्याप्त जगह पर स्थिर दो रंगों का घेरा और कंट्रोल के प्रकार का छोटा टैग। |
| `/guide pointer "Calculator" "Seven"` | केवल तीर। |
| `/guide outline "Calculator" "Seven"` | तीर और जगह होने पर घेरा। |
| `/guide note "Calculator" "Seven"` | घेरे के साथ जगह मिलने पर BUTTON जैसे स्थानीय टैग। अपने शब्दों के नोट या खुली ड्रॉइंग अभी उपलब्ध नहीं। |
| `/guide hide`, Esc, Stop, फ़ोकस हटना या नया काम | संकेत हटना चाहिए। विंडो, कंट्रोल या उसकी जगह बदलने पर नया अनुरोध चाहिए। |

**कार्यान्वयन** · source/electron/services/computer-overlay.js में parseGuide और DesktopGuide.display। Text और मान्य Voice commit समान रास्ते से जाते हैं। पुराने तीन JSON fields title/name/owner ही जाते हैं। केवल child process में JASMINE_GUIDE_STYLE का पूर्वनिर्धारित मान मिलता है। अलग चलाए गए desktop_guide.py में default pointer है। बाहरी निर्देश, स्क्रीन पर पढ़ा हुआ टेक्स्ट, मनमाने coordinates और action payload से drawing नहीं बनती। UIA से चुनी हुई ठीक एक पहचान, दो ताज़ा samples और पहले के Stop, FaceLock और foreground checks बरकरार हैं।

**दृश्य और सीमाएँ** · resources/jasmine-computer/desktop_guide.py में guide_art। पुराना Comet hotspot केंद्र पर रहता है। चार किनारों की अतिरिक्त जाँच है। बहुत छोटे या बड़े नियंत्रण पर केवल तीर, तीर भी सुरक्षित जगह में न आए तो इनकार। टैग के लिए सिस्टम फ़ॉन्ट या जगह न हो तो टैग छूटता है। स्थिर घेरा किसी क्लिक का संकेत नहीं है। अनुमति वाले अगली कार्रवाई के लिए फिर लक्ष्य जाँचें। वास्तविक हर Windows ऐप, Live speech, अलग DPI और कई स्क्रीन की पुष्टि बाकी है।

**22 दिसंबर · [अलग Guide नमूना](../output/stop22-verification/guide_lab/preview.png)** · [guide_notes.py](../output/stop22-verification/guide_lab/guide_notes.py) में Stop22 से hash मिलाकर केवल Target, observe और Comet की drawing लेकर कृत्रिम Calculator पर pointer, outline और GUIDE label बनाए। यह PNG और memory में अभ्यास है। असली window, UIA, Live और Windows mouse का उपयोग नहीं हुआ। यह app में जुड़ा नहीं है। [check_notes.py](../output/stop22-verification/guide_lab/check_notes.py) पहले 10/11 exit 1 था। 250% पर 94 px control में tag नहीं समाया। छोटी जगह पर refusal का test रखा और positive test में control को भी DPI के साथ scale किया। 11/11 exit 0 में छह simulated DPI, negative origin, hotspot, stale, missing, ambiguity, cancel, expiry और pixel checks शामिल हैं। असली multi-monitor बाकी। [चरण और स्वीकृति जाँच](ADVANCED_COMPUTER_USE.md#skydive-feature-review)।

**22 दिसंबर · [Calculator की वास्तविक ऑफ़लाइन जाँच](PROJECT_HANDOVER.md)** · Guide22 में Seven का केंद्र और marker tip मिले। Eight के लिए simulated voice अनुरोध था। ढका लक्ष्य अस्वीकार हुआ। असली Esc की पुष्टि बाकी है। वास्तविक Live की जाँच बाकी है। नीचे पिछले चरणों का रिकॉर्ड है।

**22 दिसंबर · [Guide22 · नया Stage 1](PROJECT_HANDOVER.md)** · `output/Guide22` में v3.20.0 `339cbc6c` की स्वचालित जाँच 6/6 पास। वास्तविक Voice और Windows ऐप की जाँच बाकी है। पुराने Project Test और Installed Desktop में बदलाव नहीं हुआ। नीचे पहले की जाँचों का रिकॉर्ड है।

## 21 दिसंबर · Classic में देर से आए शब्द और स्थानीय Live Guide

यह स्रोत की जाँच है। [कमांड, परिणाम और हैश](PROJECT_HANDOVER.md) और [मुख्य कार्य लॉग](../PROJECT_HANDOVER.md) देखें। नीचे के पुराने संस्करणों की रिपोर्टें ऐतिहासिक हैं।

### स्थान बताने का रास्ता

- Text का `chat:send-text` और Voice का `voice-beta:guide` मुख्य विंडो और FaceLock की जाँच के बाद एक ही `DesktopGuide` तक पहुँचते हैं। Text में नया manual अनुरोध चाहिए। Voice में ताज़ा begin और उसी id का commit चाहिए। `agent_service.py:639–657` और `pipeline.py:932–951` में स्थानीय वाक्य मॉडल से पहले रुकता है। `bridge.py:36–54` उसी PCM का एक commit स्वीकार करता है। JS में `computer-overlay.js:330,399,444` देखें।
- उदाहरण हैं `Where is the Seven button in Calculator?`, `Calculator में सात बटन कहाँ है?`, `Notepad mein Save button kahan hai?`, `where is Reload in Chrome?` और `/guide "Exact title" "Exact name"`। ये parser के उदाहरण हैं। Windows में नाम UIA से हूबहू मिलना ज़रूरी है। भाषा, caption या control का नाम अलग हो तो नया सटीक नाम माँगें। `open this` और `wahan click karo` के लिए पिछला संकेत अनुमति नहीं देता।
- `desktop_guide.py:75–90` में Chrome और Notepad के लिए सही caption और executable चाहिए। पूरा caption बदलने पर पुरानी पहचान अमान्य होती है। दो समान ताज़ा नमूने, एक window, एक control और उसी जगह का hit test ज़रूरी हैं। `observe` स्थिर रहने पर पाँच सेकंड तक `Comet._pointer` दिखाता है। Stop, focus loss, बदलता लक्ष्य या 550 ms से पुराना नमूना होने पर पहले ही हट जाता है। UIA विफल होने पर कोई model, shell या action fallback नहीं।
- अलग Windows fixture में marker दिखा। असली Calculator में Seven और Eight वाली पिछली कोशिशें अनिर्णायक हैं। बंद Calculator और minimized Jasmine वाले प्रयास को पास नहीं गिनें। पुरानी Live session में इन source बदलावों की जाँच नहीं हुई।

### Classic में किस बात पर भरोसा है

1. वास्तविक callback में `serverContent.inputTranscription` के text और finished हैं। tool call की id से बोलने वाले turn की पहचान नहीं मिलती। mock ने provider की कोई काल्पनिक id नहीं जोड़ी। पुराने व्यवहार में A का final, B की आवाज़ शुरू होने के बाद, 16 में से 12 क्रमों में B की स्थानीय अनुमति ले सकता था। समान शब्द भी इसे नहीं सुलझाते थे।
2. `source/dist/assets/index-DvzbtQSu.js:1131–1224,1247–1299,1310–1335` में connection बनाते समय स्थानीय पहचान, मौजूदा socket की जाँच और microphone filter हैं। बिना resume और बिना पुराने replay के नए transport पर पहले 16 quiet frames और फिर नई आवाज़ चाहिए। speaker जाँच चालू हो तो उसके पूरा होने तक buffered audio पर कोई अनुमति नहीं। दूसरी onset, प्रतिस्थापन, reset या Stop पर पुरानी अनुमति रद्द है।
3. `main.js:2717–2759` sender और main frame जाँचता है। `voice-beta-manager.js:1311–1366` में 128-bit स्थानीय अनुमति begin में एक बार खर्च होती है। पहले से रुका, पुराना, गलत या दोहराया turn अस्वीकृत होता है। `chat-context-helpers.js:365–391` में agent_task का अंतिम पाठ NFC, खाली जगह और एक अंतिम विराम चिह्न के सामान्यीकरण के बाद बराबर होना चाहिए। सारांश, अनुवाद और ASR की छोटी ग़लतियाँ भी अस्वीकृत हो सकती हैं। `workTask` और `work.py:513` पर फिर जाँच होती है।
4. यह सावधानी **Classic के पहले योग्य turn** तक सीमित करती है। उसी socket पर बाद के tools और Classic Guide भी रुक सकते हैं। नई बातचीत में स्वतंत्र connection और नई आवाज़ से पूरा निर्देश फिर दें। reconnect, resume और पिछले tool का स्वतः replay अनुमति नहीं हैं। reconnect का पहला पैकेट वास्तव में किस आवाज़ का है, इसकी स्वतंत्र server गारंटी उपलब्ध नहीं है। यह स्थानीय भरोसे की सीमा है।
5. भाषा के नियम सीमित हैं। अप्रत्यक्ष निषेध, बदला हुआ उच्चारण या गायब “मत” की गारंटी नहीं है। ग़लत ASR को सही अनुमति मानने के लिए exact-match ढीला न करें।

## 21 दिसंबर 2026 · P0 · केवल source और स्थानीय परीक्षण

इस भाग के नीचे पुरानी Project Test रिपोर्ट है। अभी किसी शॉर्टकट पर इस सुधार का वास्तविक परीक्षण दर्ज न करें। मूल फ़ोल्डर में बाहरी Python बदल गया है और पैक की गई JS पुरानी है। पुराना Classic अनुरोध नई Python जाँच पर अस्वीकार हो सकता है।

### कार्रवाई की सीमा

- Text में `chat-context-helpers.js` और `chat-workspace.js` प्रतिबंधित संकेत को स्थानीय रखते हैं। `computer-overlay.js` केवल स्पष्ट एकल लक्ष्य स्वीकार करता है। अधूरा या असमर्थित Guide लक्ष्य स्थानीय स्पष्टीकरण पर रुकता है।
- `target_guard.py` का नियम Python में `safety.py` से साझा है। `agent_service.py` मालिक की आवाज़ और वर्तमान ऑडियो जाँचता है। `pipeline.py` अनुमानित फ़्रेम और मिश्रित Guide संदर्भ रोकता है। `agent.py` में नए वैध turn के बिना Windows action व shell को अनुमति नहीं मिलती। पुराने जवाब को दोहराने से अनुमति नहीं बनती। `win_tools.py` में विंडो और कंट्रोल के नाम का आंशिक मिलान या पहला नतीजा चुनना हटाया है। `runner.py` और `computer-manager.js` भी Guide रोकते हैं। पुराने voice computer:run में सत्यापित transcript नहीं आता।
- Classic के `index-DvzbtQSu.js` में `qXe` का ऑडियो प्रोसेसर → `__classicAdapter.audio` → `__makeClassicSpeakerFilter` → `gate.audio` रास्ता है। Speaker ID चालू होने पर मिलान के बाद ही ऑडियो भेजते हैं। सत्यापन के बीच reset पुरानी रिकॉर्डिंग रोकता है। `de` के `serverContent.inputTranscription` टुकड़े जुड़ते हैं। `finished === true`, चालू टर्न, पर्याप्त निर्देश और एक स्वीकार्य प्रस्ताव के बाद ही dispatch हो सकता है। `turnComplete` अपने आप अनुमति नहीं है।
- `agent_task` के शब्दों का मिलान NFC, अतिरिक्त खाली जगह और अंतिम विराम चिह्न साफ करके होता है। बदली हुई भाषा, अनुवाद, अलग case या सारांश भी रुक सकते हैं। अन्य टूल के लिए सीमित नाम और आर्ग्युमेंट नियम हैं। Stop के लिए अलग रास्ता है। `agent_task_resume` को पुरानी अनुमति से दोबारा नहीं चलाते। `agent_task_update` की शाखा मौजूद है पर वर्तमान `jB` टूल सूची में उसका नाम नहीं मिला। इस चरण में नया टूल नहीं जोड़ा।
- `main.js` में मुख्य फ्रेम, सक्रिय सत्र, लॉक और Emergency Stop की जाँच है। `voice-beta-manager.js` और `work.py` में एक बार इस्तेमाल होने वाला turn ID, 20 सेकंड की सीमा, Stop और डुप्लिकेट की जाँच है। ये स्थानीय प्रक्रिया के सुरक्षा नियम हैं। ऑडियो से मिलान का स्वतंत्र प्रमाण नहीं मिलता।

### जाँच और सुधार का रिकॉर्ड

`python -I -B -X utf8 -` को PowerShell से दी गई संपादन स्क्रिप्टों में पहली bundle assertion तक helper और आधा filter लिखा जा चुका था। असली कॉल केवल दो arguments दे रही थी। दूसरी assertion से पहले manager के reset और release के कुछ बदलाव लिखे गए थे। `server` खोज केवल पढ़ने वाली थी। सही पथ `resources/jasmine-voice/server.py:666` अनुरोध को `work.submit` देता है। Agent की दो त्रुटि शाखाओं के कारण single-match assertion रुकी। उससे पहले Guide और UI target के बदलाव लिखे जा चुके थे। बाद में indentation वाली पहली assertion किसी write से पहले रुकी। अंतिम तुलना में दूसरे prompt की एक अतिरिक्त खाली पंक्ति मिली और मूल रूप में वापस रखी गई। सभी प्रभावित हिस्सों को अलग Stage 1 baseline से मिलाया। शुरुआती helper ने उन संपादन त्रुटियों के exit codes अलग नहीं रखे।

शुरुआती Node runs में mock के session ref और UI callbacks अधूरे थे। Python के एक टेस्ट ने PowerShell script को stdin की जगह अंतिम argument में ढूँढा। अलग parser check में Python की आरंभिक पंक्ति भी आ गई थी। इन असफल runs के बाद असली callbacks और stdin से जाँच दोहराई गई। संपादक की घटना के बाद ही नीचे के परिणाम लिए गए।

```powershell
node --test --test-reporter=spec tests/desktop-guide.test.cjs tests/advanced-computer.test.cjs tests/owner-voice.test.cjs
.\resources\voice-runtime\venv\Scripts\python.exe -B -X utf8 -m unittest discover -s tests -p '*guide_test.py'
.\resources\voice-runtime\venv\Scripts\python.exe -B -X utf8 -m unittest discover -s tests -p '*computer_test.py'
.\resources\voice-runtime\venv\Scripts\python.exe -B -X utf8 -m unittest discover -s tests -p 'quality_screen_test.py'
.\resources\voice-runtime\venv\Scripts\python.exe -B -X utf8 -m unittest discover -s tests -p 'continuity_test.py'
.\resources\voice-runtime\venv\Scripts\python.exe -B -X utf8 -m unittest discover -s tests -p 's3_runtime_test.py'
```

क्रम से 37, 19, 30, 25, 6 और 1 पास। हर कमांड का exit 0। अंतिम wrapper में mock S3 चलता है। `tests/guide-intent.json` के 25 प्रतिबंधित उदाहरण और 4 सामान्य निर्देश हैं। इनमें “Don't touch anything; tell me where the button is” और “कुछ भी मत छूना, बस बताओ बटन कहाँ है” हैं। Script parser ने PowerShell को निष्पादित नहीं किया।

**प्रमाण की सीमा** · VM में असली ऑडियो और socket handlers, y4, eee, uhe, Guide IPC handler और manager चले। UI, ऑडियो, स्पीकर, टूल middleware, IPC परिवहन और HTTP worker नकली थे। वास्तविक माइक्रोफ़ोन, Live/Classic सेवा, UIA, OS इनपुट, भौतिक Esc, अलग DPI और कई मॉनिटर की जाँच बाकी है। भाषा के नियम सीमित हैं। उदाहरण के लिए “leave everything as it is” जैसे अप्रत्यक्ष निषेध या गलत ASR से छूटा “मत” विश्वसनीय रूप से नहीं पकड़े जाते। पुराने socket को अलग रखा है, पर उसी socket पर नई आवाज़ के बाद बिना पहचान वाला देर से आया पूर्ण transcript कौन-सा है, यह निश्चित नहीं होता। अगली स्वीकृत जाँच में ऐसी देरी, सामान्य काम, उपयोगकर्ता का Stop और लक्ष्य बदलने के साथ सुरक्षित Windows fixture पर असर को मापें।

## Live और Voice · 21 दिसंबर 2026 · केवल अलग Project Test

**चालू सत्र को बंद या दोबारा कनेक्ट नहीं किया गया।** मूल शॉर्टकट की ASAR अभी `72bb677e` है। नए बिल्ड की ASAR `cbe81be8` और उसका Setup pin दोनों [अलग कॉपी](../output/LiveGuide-Project-Test/) में हैं। [बिल्ड](../output/vg-final-build.log) और [हैश](../output/vg-hashes.log) देखें। मूल source और बाहरी Python बदले हैं। चालू पुराने इंजन को नए Guide सिग्नल स्वतः नहीं मिलते। Installed Desktop `963680b0` है।

### मालिक की जाँच

1. जब मौजूदा Live बातचीत पूरी हो, काम सुरक्षित करके उसे सामान्य रूप से समाप्त करें। ट्रे में Jasmine AI से Quit करें। दोनों कॉपियाँ साथ न खोलें। `output\LiveGuide-Project-Test\Open Jasmine AI - Project Test.lnk` खोलें। मूल फ़ोल्डर का पुराना शॉर्टकट इस बिल्ड को नहीं खोलता।
2. Calculator को Standard में पहले से खोलें। Seven और Eight के बीच का भाग खुला हो। Jasmine सामने और फ़ोकस में रहे। Text में `/guide "Calculator" "Seven"` आज़माएँ। Guide के लिए कोई ऐप खुलता नहीं है। दिखाई देने वाला नाम Windows UI Automation के Name से अलग हो सकता है।
3. अपनी सामान्य अनुमति और सेवा के साथ अलग Voice जाँच में कहें “सिर्फ देखो Calculator में Eight” या “Calculator में सात पर पॉइंट करो”। दूसरे ऐप के लिए “सिर्फ देखो Sample App में Test” में दोनों असली नाम दें। सटीक उद्धृत जोड़ी भी मान्य है। Calculator के 0–9 के सीमित बोलचाल रूप अंग्रेज़ी UIA नामों में बदलते हैं। दूसरी भाषा वाले Calculator के लिए अंग्रेज़ी नाम मानकर पहला बटन नहीं चुना जाएगा। नामों, संदर्भ या केंद्र की पुष्टि न होने पर रुकना सही परिणाम है।
4. बोलने के बाद निशान देखने तक माउस और कीबोर्ड स्थिर रखें। गोल निशान लगभग पाँच सेकंड दिख सकता है। Esc, Stop, विंडो छिपाने, फ़ोकस बदलने, नए काम या नियंत्रण बदलने पर हटना चाहिए। किसी निजी विंडो या असली लेनदेन को टेस्ट लक्ष्य न बनाएँ। Voice की सामान्य सेवा में ट्रांसक्रिप्शन या ऑडियो का खर्च हो सकता है। Guide स्वयं कोई API या TTS नहीं चलाता।

### जाँच से क्या पता चला

- **पुराना Calculator** · मालिक के बताए दोनों नामों के लिए एक-एक UIA कंट्रोल मिला। Seven का AutomationId `num7Button` और Eight का `num8Button` था। पुराने resolver ने दोनों को PID अंतर पर `unsafe` कहा। बाहरी ApplicationFrameHost और CalculatorApp के PID भिन्न थे। पहले निरीक्षण में दोनों केंद्रों पर दूसरी विंडो भी मिली। अगली जाँच में Calculator उपलब्ध नहीं था। पुराने प्रदर्शन में केंद्र ढका होने या अकेले PID को कारण मानने का प्रमाण नहीं है।
- **नई सीमा** · सामान्य ऐप के लिए वही PID आवश्यक है। होस्टेड Calculator में सिस्टम डायरेक्टरी का ApplicationFrameHost, ApplicationFrameWindow, उसी की दृश्यमान और सक्षम Windows.UI.Core.CoreWindow child, उसी child का UIA provider PID, GA_ROOT, और `Microsoft.WindowsCalculator_8wekyb3d8bbwe` package family चाहिए। child की पहचान भी दोबारा जाँची जाती है। Win32 hit, UIA CompareElements, runtime ID, नाम, bounds, DPI और सभी पुराने गार्ड बने हैं। दूसरी प्रक्रिया, ढकी जगह या गलत पैकेज पर कोई अनुमान नहीं। इस मशीन में package family पढ़ी गई। बदलाव के बाद असली Calculator पर पॉइंटर की पुष्टि बाकी है।
- **Live** · पहले स्थानीय Text IPC के अलावा इस Guide का कोई वॉइस प्रवेश नहीं था। अब Python में उसी माइक्रोफ़ोन टर्न की पहचान दर्ज होती है। Speaker ID लागू होने पर स्वीकृति के बाद `agent_service._give` में AgentBrain से पहले और गैर-एजेंट रास्ते में `_NonAgentSpeakerGate` में मॉडल को निर्देश दिए बिना अनुरोध अलग होता है। गैर-एजेंट संदर्भ से वह हटता है। `AppChannel` के `jasmine-guide` सिग्नल केवल स्थानीय renderer को मिलते हैं। मोबाइल, अंदरूनी संकेत या मॉडल के टूल arguments को आवाज़ की अनुमति नहीं माना जाता।
- **Classic** · Gemini Live का माइक्रोफ़ोन पथ अलग है। मौजूदा स्पीकर जाँच के बाद सर्वर के inputTranscription टुकड़े जुड़ते हैं। Guide संकेत मिलने पर उस टर्न के टूल बैच और मॉडल का आगे का आउटपुट रोका जाता है। Stop अलग है। turnComplete से पहले कोई निशान नहीं। स्पष्ट अधूरी transcription पर कोई लक्ष्य नहीं। `agent_task` में मिला Guide निर्देश अस्वीकार होता है। पहले हुई बाहरी automation का सटीक क्रम रिकॉर्ड से सिद्ध नहीं है। ASR संकेत चूक जाए या किसी सामान्य लगते टुकड़े के आधार पर पहले ही टूल चल गया हो तो बाद का फ़िल्टर उसे पूर्ववत नहीं कर सकता। यह पूर्ण ऑफलाइन आवाज़ या सभी कथनों की पहचान का दावा नहीं है।
- **साझा रास्ता** · `voice-beta:guide` की सीमित allowlist, मुख्य फ़्रेम, sign-in, FaceLock, विंडो, व्यस्तता, session व Emergency Stop जाँच के बाद केवल ताज़ा begin/commit जोड़ी चलती है। 20 सेकंड में अधूरी जोड़ी रद्द होती है। Text और Voice का एक ही `DesktopGuide.display` है। केवल title, name और owner PID निजी pipe से `desktop_guide.py` को जाते हैं। renderer में स्थिति स्थानीय, अस्थायी और बिना फ़ोकस है। कोई direct click या cursor scheme बदलाव नहीं।
- **असली Windows और नकली इनपुट अलग हैं** · [Windows](../output/vg-native3.log) में निष्क्रिय, अपनी अलग Win32 विंडो पर पाँचों केस पास हुए। पहले दो प्रयास stale और stopped हुए। अंतिम रन 1920×1080, 120 DPI, एक डिस्प्ले पर था। हिट टेस्ट, हॉटस्पॉट, click-through, inactive परत, बटन खिसकना, गायब और दोहरे बटन, pipe Stop, शून्य इनपुट संदेश, माउस स्थिति, फ़ोकस और क्लिपबोर्ड क्रम जाँचे। कोई असली क्लिक नहीं किया। यह टेस्ट वर्तमान foreground PID को केवल fixture के owner की तरह लेता है। यह असली Live से UIA तक का रन नहीं है। Node में fake Electron, नकली child और Classic संदेश हैं। Python में synthetic PCM, speaker और channel हैं। असली माइक, मालिक की आवाज़, Gemini, physical Esc/Stop, 100/150/200%, दूसरी स्क्रीन और mixed DPI बाकी हैं। पूर्ण Skydive समानता का दावा नहीं है।

### सत्यापन और फ़ाइलें

[पैक्ड कनेक्शन टेस्ट](../output/vg-packed-route.log) में नए ASAR से ही दोनों renderer adapters निकाले। नकली Electron और child पर दोनों से एक ही `Calculator / Eight` अनुरोध निकला। [टेस्ट स्क्रिप्ट](../output/vg-packed-route.cjs) API या Windows इनपुट नहीं चलाती। Python में `tests/voice_guide_test.py` ने असली `_give` और गैर-एजेंट gate को synthetic इनपुट से चलाया। [हैंडओवर](../PROJECT_HANDOVER.md) में अंतिम गिनती देखें।

- Electron में `main.js`, `preload.js`, `services/computer-overlay.js` और `services/voice-beta-manager.js`। renderer में `source/dist/assets/index-DvzbtQSu.js`। मूल TSX यहाँ मौजूद नहीं है, इसलिए अगली बार bundle बदलने पर hooks और allowlist फिर जाँचें।
- Python में `resources/jasmine-computer/desktop_guide.py` और `resources/jasmine-voice/jasmine_voice/{agent_service,bridge,pipeline}.py`। पुराने hook, system cursor और action runner नहीं बदले।
- टेस्ट में `tests/desktop-guide.test.cjs`, `tests/desktop_guide_test.py`, `tests/desktop_guide_windows.py` और `tests/voice_guide_test.py`। असली विंडो का `--passive` विकल्प पूर्व फ़ोकस रखता है। केवल खाली डेस्कटॉप समय में चलाएँ।
- नई कॉपी का `installer/jasmine-320-pins.isi` केवल उसी बिल्ड के लिए है। मूल प्रोजेक्ट का pin अभी न बदलें। मालिक की समीक्षा के बाद मूल प्रोजेक्ट बंद होने पर ही सामान्य rebuild, समान ASAR और बाहरी Python की जाँच, उसके बाद मिलते pin और नए टेस्ट। पुराने ASAR पर नया pin कभी न लगाएँ। कोई Desktop पैच या deployment अधिकृत नहीं।

## पिछला चरण · Text Guide

**21 दिसंबर · बाहरी Guide** · [6/6 पास](../output/guide-verify.log) · Node 408/408, Python 141/141, गोपनीयता 416 फ़ाइलें, पैक्ड Playwright, 6,000 संदेश, Setup 4,648/24। [Windows 125%](../output/guide-native.log) · [नकली IPC के साथ पैक्ड चैट](../output/guide-ui.log) · [Stage 1 smoke 3/3](../output/project-stage1-smoke-20261221-200530-18172/REPORT.md)।

**21 दिसंबर 2026 · v3.20.0 · केवल Project Test** · [बिल्ड](../output/guide-build.log) · [ASAR और बाहर की Python फ़ाइलें](../output/guide-hashes.log) · [लाइव हैंडओवर](../PROJECT_HANDOVER.md)। Project `72bb677e` और Installed Desktop `963680b0`। MATCH=False।

## कैसे इस्तेमाल करें

1. `Open Jasmine AI - Project Test.lnk` खोलें। Jasmine और दूसरी विंडो को साथ रखें ताकि जिस कंट्रोल को देखना है उसका केंद्र ढका न हो। दूसरी विंडो खुली और दिखाई देनी चाहिए। इसे Guide नहीं खोलेगा। Text बॉक्स में लिखते समय Jasmine सामने रखें।
2. Text में `/guide "विंडो का पूरा शीर्षक" "कंट्रोल का नाम"` लिखें। इसी रूप में `sirf dekho`, `point karo`, `सिर्फ़ देखो` या `पॉइंट करो` भी चलेगा। उदाहरण के लिए डमी विंडो का शीर्षक Sample और बटन का नाम Help हो तो `point karo "Sample" "Help"`। नाम Windows UI Automation का सटीक accessible name है। स्क्रीन पर लिखा टेक्स्ट और यह नाम अलग हो सकते हैं। **+ → Guide Mode** में कमांड का संकेत है। पुराने पाँच विकल्प Jasmine की अपनी विंडो के लिए ही हैं।
3. जाँच के समय हाथ माउस और कीबोर्ड से हटा लें। दो बार वही कंट्रोल मिलने पर लगभग पाँच सेकंड के लिए गोल काला निशान उसके केंद्र पर दिखता है। एजेंट नोक के नीचे क्लिक नहीं करता। आप स्वयं क्लिक करेंगे तो click-through परत के नीचे के असली कंट्रोल को क्लिक मिल सकता है। गाइड सक्रिय रहते समय Text का Stop, Esc, Emergency Stop, हाथ से इनपुट, Jasmine को छिपाना, फ़ोकस बदलना और नया काम गाइड हटाते हैं। `/guide hide` और `/guide stop` भी स्थानीय अनुरोध हैं। चल रहे उत्तर के दौरान Stop सबसे सीधा रास्ता है।
4. इस कमांड में निर्देशांक, मनमाना action, फ़ाइल, attachment या फिर से बनवाया गया पुराना उत्तर इस्तेमाल नहीं होता। अपने विंडो शीर्षक में गोपनीय जानकारी न लिखें। नाम और स्थानीय उत्तर सामान्य चैट में दिखाई और सहेजे जा सकते हैं। इन्हें अगले सामान्य Text के मॉडल इतिहास में शामिल नहीं किया जाता। पहले चरण में Desktop Text उपलब्ध था। वॉइस से सीधा क्लिक नहीं जोड़ा।

## निर्णय और सुरक्षा

- `source/dist/chat-workspace.js` में सीधी कमांड को localTool माना जाता है। `source/electron/main.js` में पहले से मौजूद `chat:send-text` से मुख्य फ़्रेम, साइन-इन, FaceLock, सामने दिखती विंडो, Emergency Stop और व्यस्तता जाँचे जाते हैं। `source/electron/services/computer-overlay.js` का DesktopGuide अलग प्रक्रिया चलाता है। यह `computer:run` या किसी मॉडल को नहीं बुलाता। `computer-manager.js` Stop और shutdown पर इसे भी रोकता है। S3 का /pointer move और वॉइस के मौजूदा सुरक्षा रास्ते अलग हैं।
- `resources/jasmine-computer/desktop_guide.py` में हर मैनुअल अनुरोध के लिए एक अलग read-only प्रक्रिया है। निजी pipe में ठीक दो नाम और मालिक का PID जाते हैं। पुरानी प्रक्रिया का परिणाम नया Guide नहीं बदलता। सामान्य समाप्ति, pipe बंद होने, सत्र छूटने या टाइमआउट पर सफ़ाई होती है। परिणाम में केवल स्थानीय status है। Window title और UIA tree को डायग्नोस्टिक लॉग में नहीं छापा जाता।
- एक ही दिखाई देने वाली शीर्षक-मिलान विंडो, अलग PID, संवेदनशील ऐप फ़िल्टर, UIA control, सक्षम और स्क्रीन पर मौजूद होना, पासवर्ड न होना, runtime ID, स्क्रीन सीमा, DPI और उसी कंट्रोल पर UIA तथा Win32 hit test चाहिए। `target_guard.check_point` से ढकी हुई जगह अस्वीकार होती है। `target_guard.identity` में foreground की शर्त S3 के लिए जस की तस रहती है। Guide बाहरी ऐप को foreground बनाने का प्रयास नहीं करता। सुरक्षा के लिए एक से अधिक समान नाम, एक से अधिक मॉनिटर में फैला कंट्रोल, अलग child process, nested child का hit और बदलता शीर्षक भी असफल हो सकते हैं। मॉडल, OCR या अनुमान से लक्ष्य नहीं चुना जाता।
- दो स्वतंत्र, समान निरीक्षणों के बाद ही `overlay_hud.Comet._pointer` का गोल निशान अलग WS_EX_TRANSPARENT और WS_EX_NOACTIVATE परत में दिखता है। `LayeredWindow.flush` की सफलता जाँची जाती है। कोई नकली S3 step, cursor_move या cursor_click नहीं भेजा जाता। पहले वाले क्लिक फ़ीडबैक और stale-event फ़िल्टर में बदलाव नहीं है। UIA worker और परत अलग चलती हैं। जाँच के बीच 80 ms का विराम है। 550 ms से ज़्यादा पुरानी पुष्टि या धीमे प्रदाता पर गाइड हटता है। यह लगातार polling है, इसलिए लक्ष्य के बदलने और हटने में थोड़ा अंतर संभव है।
- `esc_guard.py` के मौजूदा hooks सक्रिय होना आवश्यक है। सामान्य माउस, फ़ोकस, क्लिपबोर्ड, टाइपिंग, स्क्रॉल, सुविधाओं की अनुमतियाँ और Windows cursor scheme को Guide नहीं बदलता। पुरानी कमांड, अलग ऐप की पहचान या अधूरी पुष्टि को सफलता नहीं मानना है।

## परीक्षण

- [वास्तविक Windows](../output/guide-native.log) · `resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 tests\desktop_guide_windows.py --own-window`। दो अस्थायी Win32 विंडो अलग प्रक्रियाओं में थीं। केवल टेस्ट फ़िक्स्चर ने अपनी owner विंडो शुरू में सामने रखी। दूसरी विंडो निष्क्रिय रही। उसके बटन का UIA नाम, वास्तविक LayeredWindow, नोक की जगह और उसके आर-पार hit test जाँचे। पाँच मामले पास हुए। सामान्य प्रदर्शन, pipe बंद कर Stop, डमी बटन को फ़िक्स्चर द्वारा स्थानांतरित करने पर हटना, ग़ायब नाम और दोहरे नाम पर कोई निशान नहीं। OS पॉइंटर, foreground, focus, clipboard sequence और बटन की notifications में परिवर्तन नहीं मिला। किसी निजी ऐप, असली क्लिक, टाइपिंग या कीस्ट्रोक की जरूरत नहीं पड़ी।
- [नकली IPC और रूटिंग](../output/guide-node.log) · `tests/desktop-guide.test.cjs` और पहले के कंप्यूटर टेस्ट। [नकली UIA और कर्सर](../output/guide-py.log) · `tests/desktop_guide_test.py` तथा पुराने कर्सर और रेंडर परीक्षण। समय सीमा, पुराना परिणाम, छिपी विंडो, रद्द करना, गलत फ़्रेम, अस्पष्टता, sensitive policy, फोकस और गलत पहचान जाँचे।
- [पैक्ड इंटरफ़ेस](../output/guide-ui.log) · `python -B -X utf8 tests/interface_ui.py --packed --external-guide-only`। असली पैक्ड चैट और नकली IPC पर कमांड, मेनू, मॉडल हिस्ट्री और auto-title जाँचे। वास्तविक Electron से बाहरी ऐप तक पूरा रास्ता अभी मालिक ने नहीं चलाया।
- उपलब्ध भौतिक स्क्रीन 1920 × 1080, 120 DPI, 125% थी। दूसरी DPI, वास्तविक कई मॉनिटर, भौतिक Esc/Ctrl+Alt+Esc और निजी ऐप के नियंत्रणों की जाँच बाकी है। Live तथा Classic नहीं चलाए। सिस्टम सेटिंग नहीं बदली।
- Setup की पूर्व जाँच पुराने 24 फ़ाइल समूह पर है। नई `desktop_guide.py` अलग Python संसाधन है। अगले अनुमत Desktop चरण में पैकेज में इस फ़ाइल की मौजूदगी और उसके हैश का मिलान अलग करें। इस चरण में कोई installer या वितरण नहीं बना। पिछली प्रति `Previous-Updates/v3.20.0-desktop-guide-before-e3bfd4e7/` में सुरक्षित है।

---

## पुराना चरण · Jasmine के अपने बटन और S3 संकेत


[S3 desktop pointer · Phase 2](S3_DESKTOP_POINTER.md) · Project Test `e3bfd4e7`। पुष्टि के बाद Text से एक मूव। Windows की अलग परत पर एजेंट का निशान। [लाइव परिणाम](../PROJECT_HANDOVER.md)।

**पिछला बिल्ड 94559c26** · [S3 कर्सर और Guide · 21 दिसंबर · Verify-All-Tests.cmd --quiet 6/6 PASS](../output/cur-verify.log) · Node 397/397, Python 123/123, [privacy 408](../output/cur-scan.log), Playwright पैक्ड Guide, दोबारा खोलना और 6,000 संदेश। Setup 4,648/24। [Stage 1 smoke 3/3](../output/project-stage1-smoke-20261221-121825-37428/REPORT.md)। 4 घंटे का रन नहीं हुआ।

**21 दिसंबर 2026 · v3.20.0 · Project Test e3bfd4e7** · [मूल रिपोर्ट](ADVANCED_COMPUTER_USE.md#s3-cursor-review) · [बिल्ड](../output/cur-build.log) · [दोनों प्रतियों के हैश](../output/cur-hashes.log)

### केवल Jasmine के अपने पाँच विकल्प

`Open Jasmine AI - Project Test.lnk` में चैट के **+ → Guide Mode** से मॉडल, Thinking स्तर, Web Search, Voice या पढ़ने की सेटिंग चुनें। [960 × 640 उदाहरण](../output/cur-guide-960.png) में मॉडल के चारों तरफ़ हल्की सीमा, तीर और Jasmine का नाम है। चयन करने से सेटिंग नहीं बदलती।

- यह मोड सिर्फ़ उसी Jasmine चैट विंडो के पाँच तय बटन पहचानता है। यह दूसरे Windows ऐप, मनमाने निर्देश और स्क्रीन के निर्देशांक स्वीकार नहीं करता। Action Mode उपलब्ध नहीं है। पुराना ऑफ़लाइन HTML डेमो अलग है।
- `source/dist/chat-workspace.js` का `showJasmineGuide` केवल स्थानीय बटन और उसकी जगह पढ़ता है। एक ही दिखता हुआ, सक्षम बटन हो और उसके केंद्र पर कोई दूसरी चीज़ न हो। न मिले या कई मिलें तो तीर की जगह सूचना दिखती है। किसी कंट्रोल तक पहुँचने के लिए स्क्रॉल नहीं करता।
- `chat-workspace.css` में पूरा संकेत और उसके बच्चे `pointer-events:none` रखते हैं। वास्तविक क्लिक नीचे के बटन को मिल सकता है। केवल देखने के लिए क्लिक की ज़रूरत नहीं। अगली कुंजी, Esc, pointerdown, wheel, विंडो से फ़ोकस हटने, पेज छिपने, resize या सात सेकंड पूरे होने पर संकेत हटता है। बटन बदलने, खिसकने या छिपने पर भी संकेत हटता है।
- यह परत OS कर्सर, फ़ोकस, क्लिपबोर्ड, टाइपिंग, स्क्रॉल, नई IPC, एजेंट, स्क्रीनशॉट, Gemini, माइक्रोफ़ोन या सेटिंग्स का उपयोग नहीं करती। मेनू में वास्तविक उपयोगकर्ता की सामान्य Tab और क्लिक गतिविधि बनी रहती है। Guide हटना किसी अन्य कार्य को रोकने का आदेश नहीं है। मौजूदा Stop और Esc स्वतंत्र हैं।

## S3 का वास्तविक क्लिक संकेत

1. `resources/jasmine-computer/runner.py` के संरक्षित executor में मौजूदा अनुमति और लक्ष्य जाँच के बाद click, doubleClick, tripleClick, rightClick या middleClick के लौटने पर संकेत बनता है। `overlay` सक्रिय होना चाहिए और Stop नहीं आया होना चाहिए। असफल कॉल, प्रस्ताव, move, drag, mouseDown, keyboard और scroll पर रिंग नहीं। एक step में multi-click समूह के लिए एक संकेत।
2. `cursor_click` में task ID, step, बिंदु और मिलीसेकंड का समय होता है। `source/electron/services/computer-manager.js` वर्तमान sidecar, चालू task और समान step जाँचता है। निर्देशांक renderer को broadcast या history में नहीं भेजे जाते। `computer-overlay.js` में ready होने पर एक बार सीधे Python HUD को संदेश जाता है। reconnect पर पुरानी रिंग नहीं लौटती।
3. `overlay_hud.py` भी task, step, सीमा और समय जाँचता है। एक सेकंड से अधिक अंतर या पहले आ चुके step का संकेत गिरता है। रिंग बिंदु पर 620 ms तक रहती है। Stop, hide, task बदलने या परिणाम पर सफ़ाई होती है। पुरानी दूरी वाली गणना हटाई। साझा HUD में दूसरे स्रोतों को केवल मूवमेंट से क्लिक संकेत नहीं मिलेगा।
4. क्लिक कॉल लौटना OS द्वारा इच्छित परिणाम देने का प्रमाण नहीं है। वास्तविक सफलता के लिए पुरानी स्क्रीन, पंक्ति चयन और `action_verified` जाँच चलती है। व्यस्त या अनुपलब्ध HUD में संकेत छूट सकता है। इससे इनपुट दोहराया नहीं जाता। प्राथमिक स्क्रीन की सीमा से बाहर संकेत जानबूझकर नहीं दिखता।

## पिछली प्रणाली में सिस्टम कर्सर वापसी

Phase 2 में runner सामान्य Windows cursor scheme नहीं बदलता। नीचे पुराने पथ और परीक्षण का संदर्भ है।

`jasmine_overlay.py` में कम-से-कम एक सफल Windows cursor replacement पर ही सफ़ाई लंबित होती है। शून्य बदलाव पर OS reset नहीं होता। विफल reset पर चेतावनी और लंबित रिकॉर्ड बचते हैं। सामान्य task cleanup में एक तत्काल retry, फिर जरूरत पर अवशिष्ट Stop, shutdown या exit का प्रयास हो सकता है। रिकॉर्ड प्रक्रिया की मेमोरी में है। `computer-runtime.js` की crash recovery अलग है। launch और वास्तविक परिणाम अलग लॉग होते हैं। असफल Windows reset पर एक बार फिर प्रयास होता है। ऐप बंद होने पर detached helper का अंतिम परिणाम लॉग में न आना संभव है।

## जाँच और सीमा

- [पुराने Python परिणाम](../output/cur-red-py.log) और [Node](../output/cur-red-js.log)। नए mock regressions `tests/advanced_computer_test.py`, `tests/s3_cursor_test.py` और `tests/advanced-computer.test.cjs` में हैं। ये असली Windows cursor scheme, सफल भौतिक क्लिक या बंद ऐप की recovery नहीं मापते।
- `python -B -X utf8 tests/interface_ui.py --packed --guide-only` पैक किए renderer को fake IPC और synthetic chat में खोलता है। [अतिरिक्त Playwright जाँच](../output/cur-extra-ui.log) में reduced motion, तीन विंडो आकार, समयसीमा और दोहरे लक्ष्य जाँचे। इनका वास्तविक मॉनिटर DPI से अलग अर्थ है।
- [पिछली डिवाइस जाँच](ADVANCED_COMPUTER_USE.md#s3-windows-device-check) में पुराने बिल्ड पर वास्तविक Windows 120 DPI, Esc और Ctrl+Alt+Esc पास थे। नए बिल्ड में physical keys, अलग DPI, कई मॉनिटर, असली S3 क्लिक और cursor restore failure नहीं कराए गए। निजी डिवाइस और लाइव सेटिंग्स नहीं बदलीं।
- वापस जाने की जरूरत हो तो [सहेजी हुई प्रति](../Previous-Updates/v3.20.0-s3-cursor-stage1-before-3cb2aff4) में स्रोत, पुराना ASAR, Python फ़ाइलें और pin मिलाएँ। Desktop अपडेट के लिए अलग स्वीकृति आवश्यक है।
### अतिरिक्त परिणाम

[पिक्सेल जाँच](../output/cur-pixel.log) · असली PIL और NumPy ड्रॉइंग के साथ Windows LayeredWindow नकली थी। 1, 1.25, 1.5 और 2 गुना आकारों पर तेज़ मूवमेंट से रिंग नहीं बनी। क्लिक पर बदले पिक्सेल और बिंदु मिले। Stop और नए task पर पिछली रिंग नहीं रही। यह Windows के चार वास्तविक DPI सेटिंग्स की जाँच नहीं है।

[Guide स्रोत जाँच](../output/cur-ui4.log) · पहले मेनू बंद होते समय बच्चे के blur से तीर भी हटता था। अब सिर्फ़ विंडो का blur संकेत हटाता है। पुराने tour की एनीमेशन दो बार 4.5 सेकंड में स्थिर नहीं हुई। केवल Skip tour की Playwright प्रतीक्षा 15 सेकंड की गई। स्टार्टअप के बाद की समयसीमा और जाँचें पहले जैसी हैं।

### उस चरण की बदली हुई फ़ाइलें

- `resources/jasmine-computer/runner.py`
- `resources/jasmine-computer/overlay_hud.py`
- `resources/jasmine-computer/jasmine_overlay.py`
- `source/electron/services/computer-manager.js`
- `source/electron/services/computer-overlay.js`
- `source/electron/services/computer-runtime.js`
- `source/dist/chat-workspace.js`
- `source/dist/chat-workspace.css`
- `tests/advanced_computer_test.py`
- `tests/advanced-computer.test.cjs`
- `tests/s3_cursor_test.py`
- `tests/interface_ui.py`
- `installer/jasmine-320-pins.isi`
- `AI_HANDOVER/export_review.py`
- `AI_HANDOVER/S3_GUIDE_MODE.md`
- `PROJECT_HANDOVER.md`
- `AI_HANDOVER/ADVANCED_COMPUTER_USE.md`
- `AI_HANDOVER/PENDING_TESTS.md`
- `README.md`
- `AI_HANDOVER/CODE_MAP.md`
- `AI_HANDOVER/FULL_ARCHITECTURE_AND_FUNCTIONS.md`
- `AI_HANDOVER/START_HERE.md`
- `AI_HANDOVER/VERIFY.md`
- `AI_HANDOVER/UPDATE_MANAGER.md`
- `AI_HANDOVER/VOICE_AND_COMPUTER_ENGINE.md`
- `installer/UPDATE-GUIDE.md`

बिल्ड आउटपुट `resources/app.asar`। `output/cur-*` में स्थानीय जाँच परिणाम हैं।
