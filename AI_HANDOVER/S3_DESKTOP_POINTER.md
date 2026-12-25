# Jasmine desktop pointer · Phase 2

**Safe25 · 25 दिसंबर** · एक से अधिक स्क्रीन को छूता लक्ष्य, अस्पष्ट overlap, गलत layer bounds या DPI बदलने पर Guide रुकता है। [वास्तविक 120 DPI](../output/safety25/passive.log) पर passive विंडो में 8 स्थितियाँ पास। [192 जगहें](../output/safety25/displays/check.log) mock, वास्तविक mixed DPI अभी बाकी।

**25 दिसंबर · [DPI रिपोर्ट](../output/combined25/displays/final.log)** · वास्तविक inventory में एक 1920×1080 स्क्रीन 120 DPI। 5/5 tests, 4 आभासी स्क्रीन और 12 DPI स्तरों में 192 शैली/स्थिति संयोजन। नकारात्मक origin, seam, gap, overlap, clipped corner और target invalidation शामिल। वास्तविक दूसरा मॉनिटर और बदलता DPI लंबित। [संयुक्त takeover की सीमा](ADVANCED_COMPUTER_USE.md) अलग है।

**25 दिसंबर · [Keyboard native_wait PASS](../output/stop22-verification/premove-keyboard-1798184230514707500.json)** · [पहली कोशिश](../output/stop22-verification/premove-keyboard-1798184193151686400.json) 4173.3387 ms में fixture_validation तक पहुँची। दूसरी 523.0199 ms में मूल wait के अंदर, callback से return 0.1082 ms, counter 0, hook समाप्त, marker साफ़। केवल keyboard श्रेणी दर्ज हुई। पुराने तीनों standalone hardware tests अब पूरे हैं। [46 स्थानीय जाँचें](VERIFY.md)। आगे वास्तविक worker और HUD के साथ संयुक्त takeover तथा release का प्रमाण बाकी। [ताज़ा स्थिति](../PROJECT_HANDOVER.md)।

**25 दिसंबर · Work25 · सत्यापित शॉर्टकट** · Project Test v3.20.0 `7063ef06`। [मुख्य शॉर्टकट](../Open%20Jasmine%20AI%20-%20Project%20Test.lnk) → output/Work25। Installed v3.20.0 `05ba060a` अलग है। [लाइव स्थिति](../PROJECT_HANDOVER.md)।

Smart Guide की स्थिर सीमा और UIA प्रकार का टैग केवल पढ़ने वाले desktop_guide.py में हैं। S3 के movement, click ripple और Stop नियमों में कोई बदलाव नहीं।

पहले की रिपोर्टें और संबंधित विवरण नीचे हैं।

## Stop22 pre-move

**22 दिसंबर · [तीनों कमांड और exit](../output/stop22-verification/premove-hardware.log)** · पाँच अलग Start, सभी में counter 0 और Comet साफ़। मूल wait में Esc और माउस के सकारात्मक नमूने हैं। सामान्य कीबोर्ड दोनों बार अतिरिक्त test validator में आया। इसे native_wait या पूरे ऐप का pass न मानें। कोई और manual retry निर्धारित नहीं है।

| दूसरी कोशिश | चरण | हरे संकेत से callback, ms | callback से TaskStopped, ms |
|---|---|---:|---:|
| [Esc](../output/stop22-verification/premove-esc-1797958843117564600.json) | native_wait | 593.4971 | 0.2163 |
| [Keyboard](../output/stop22-verification/premove-keyboard-1797958863003483500.json) | fixture_validation | 2972.1121 | 0.1149 |

मालिक से Shift दबाने को कहा था। कुंजी के नाम की पुष्टि नहीं की जाती। --manual, --esc, --keyboard exit 0 का अर्थ है कि मूल या अतिरिक्त प्रतीक्षा में अपेक्षित signal मिला। मूल समय सीमा के लिए हर JSON में native_hit देखें। पाँचों में worker_events सिर्फ step, कोई वास्तविक input dispatch नहीं, दूसरी wait भी रुकी, hook thread समाप्त और marker के सातों checks true। System cursor, वास्तविक input छोड़ने, असली कार्रवाई और पूरी Electron cancellation chain की जाँच नहीं हुई। अगले चरण में सामान्य keyboard के लिए अलग तैयारी पर केवल --keyboard की ज़रूरत है। ऐप में समय या threshold न बदलें।

**असली Windows · पहला manual run, exit 0** · एक अलग विंडो में प्रत्येक जाँच पर Start। केवल माउस मूल wait में आया। Esc और सामान्य कुंजी को अतिरिक्त fixture के दौरान रोका। इन्हें मूल 850 ms का pass न गिनें।

| Input और raw JSON | चरण | हरे संकेत से callback, ms | callback से TaskStopped, ms |
|---|---|---:|---:|
| [Esc](../output/stop22-verification/premove-esc-1797958667410949600.json) | fixture_validation | 855.9819 | 0.1657 |
| [माउस](../output/stop22-verification/premove-mouse_move-1797958674938113600.json) | native_wait | 846.9449 | 0.2875 |
| [Keyboard](../output/stop22-verification/premove-keyboard-1797958683566559100.json) | fixture_validation | 2175.2506 | 0.3702 |

तीनों में counter 0, worker event केवल step, दूसरी wait पर भी Stop, hook thread समाप्त। Comet layer पहले visible, stopping पर hidden, late और stale messages के बाद भी hidden, hide पर साफ़ और अंत में HWND समाप्त। फ़ोकस जाँच पास। वास्तविक mouse/keyboard output शून्य। यह callback से TaskStopped पकड़े जाने का अंतराल है। इसमें Electron या पूरा HUD cleanup समय शामिल नहीं है।

**22 दिसंबर · [अलग जाँच](../output/stop22-verification/premove_probe.py)** · पुराना Stop22 ASAR 6946bb62, runner ee9a16d7, esc_guard 8aedf318 और overlay_hud 68a3890d। source और इस snapshot की संबंधित Python files समान मिलीं। [wait_probe](../output/stop22-verification/wait_probe.py) से hash जाँचे Task, interrupt, EscGuard और wait के साथ runner.py:1673 के _pointer_move को अलग प्रक्रिया में चलाते हैं। कोई असली dispatcher या OS mouse backend लोड नहीं होता। लक्ष्य और शुरुआती position केवल fixtures हैं। आगे जाने पर counter बढ़ाकर तुरंत REVIEW दिया जाता है।

1. मूल 850 ms wait का समय जस का तस है। केवल native_hit=true इसी अंतराल में Stop का प्रमाण है। उसके बाद validate callback में कृत्रिम 10 s रुकावट है। fixture_validation के दौरान मिला signal अलग परिणाम है। इस प्रयोग में केवल step अपेक्षित है। worker से cursor_move, action_verified या कोई दूसरा event आए तो परीक्षण विफल है।
2. Marker के लिए उसी विंडो की खाली जगह में synthetic event के साथ असली Comet दिखाने का विकल्प है। यह कार्य शुरू होने का संकेत नहीं है। worker से कोई marker event आना अपेक्षित नहीं है। Stop state और पुराने event सीधे OverlayApp._apply में दिए जाते हैं। बाकी HUD, Electron और वास्तविक IPC इस जाँच में जुड़े नहीं हैं। marker की पिछली frame को स्थिर रखकर Stop पर छिपना, stale event, नई task ID, hide और अंत में HWND समाप्त होना जाँचते हैं।
3. [ऑफलाइन लॉग](../output/stop22-verification/premove-regressions.log) में 9 signal scenarios और marker mock पास। बिना input वाली positive control में counter 1 और REVIEW। पुराने अधिकार, Focus, Stop और release के लिए Node 17, Python advanced_computer 47, s3_cursor 9, quality_screen 29 सभी पास। कुंजी या माउस बटन पकड़ने, system cursor बदलने या किसी असली window पर action का परीक्षण नहीं है।

मालिक तैयार हों तभी मैनुअल जाँच करें। Start अलग से दबाना होता है। हरे संकेत पर पहली बार Esc, दूसरी बार माउस थोड़ा सरकाएँ, तीसरी बार Shift दबाकर छोड़ें। कीबोर्ड के लिए केवल प्रकार लिखा जाता है। आदेश में --manual की जगह --esc, --mouse_move या --keyboard देने पर एक ही जाँच होगी। अपने आप retry नहीं है।

~~~powershell
.\output\Stop22\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 .\output\stop22-verification\premove_probe.py --manual
~~~

## Stop22 wait results

**22 दिसंबर 2026 · [कमांड और exit](../output/stop22-verification/wait-hardware.log)** · --long-green का [0/51/0](#stop22-clean-sample) और मालिक द्वारा अलग-अलग Start दबाने पर तीनों wait checks OBSERVED exit 0। पहले से कोई hook चालू नहीं है। असली Windows के signals और उसी Stop22 की EscGuard class इस्तेमाल हुई। runner से केवल hash मिलाए हुए चुनिंदा अंश एक अलग प्रक्रिया में चलाए गए। कार्य की जगह counter था।

| इनपुट प्रकार और प्रमाण | हरे संकेत से callback तक | callback से प्रतीक्षा रुकने तक | अगला कदम |
|---|---:|---:|---:|
| [Esc](../output/stop22-verification/wait-esc-1797957648494294500.json) | 2001.6689 ms | 0.0989 ms | 0 |
| [Mouse movement](../output/stop22-verification/wait-mouse_move-1797957898544691100.json) | 2441.2617 ms | 0.2928 ms | 0 |
| [Keyboard](../output/stop22-verification/wait-keyboard-1797957956542164600.json) | 2272.2338 ms | 0.0933 ms | 0 |

Shift दबाने का निर्देश था। साधारण कुंजी की पहचान संग्रहित नहीं हुई। तीनों में Stop दूसरी wait पर भी कायम रहा और hook thread बंद हुआ। ये अलग-अलग एकल नमूने हैं। समय में भौतिक डिवाइस से callback तक का अंतराल और पूरे ऐप की सफ़ाई शामिल नहीं हैं। इनपुट भेजने का कोई backend नहीं था।

**अगला चरण** · पहले बिना वास्तविक input के pre-move में interruption और देर से आए step, फिर isolated HUD पर रुकने और cleanup का प्रमाण। release और restore की अलग जाँच में मालिक की भौतिक input प्राथमिकता सुरक्षित रहे। असली clicks का विस्तार रोकें। Ctrl+Alt+Esc, Emergency Stop, वास्तविक Live और multi-monitor अभी खुले हैं।

## Stop22 clean sample

**22 दिसंबर · [असली माउस जाँच](../output/stop22-verification/mouse-only-1797957508177120200.jsonl)** · पहले साफ़ 0/move/0 का प्रमाण। mouse_diag.py --long-green, OBSERVED exit 0। लाल 4 s में शून्य, हरे 14 s में 51 WM_MOUSEMOVE, नीले 4 s में शून्य। हर raw flag 0, mouse_other 0 और fault null। हरे में पहला 1622.5693 ms, आखिरी 2014.978 ms और अधिकतम एक अक्ष पर 172 px। फ़ाइल SHA-256 ba9440010453f72d7327d256136ffec6e83a00fa93d461c3a920c8c371015b70। यह एक सही समय वाला नमूना है। इससे पुराने mouse_other का कारण या हर डिवाइस पर शून्य jitter साबित नहीं होते।

अगली सीमित जाँच [wait_probe.py](../output/stop22-verification/wait_probe.py) में है। यह अलग प्रक्रिया में hash जाँचे हुए Stop22 EscGuard और runner.py से Task, interrupt, _interruptible_sleep और दो exception classes चलाती है। पूरे runner, Electron और किसी भी वास्तविक action backend को लोड नहीं करती। संकेत के बाद अगला कदम केवल counter है। सक्रिय विंडो, Stop का सही कारण, cue का समय, दूसरे wait पर भी Stop, hook thread का अंत और counter शून्य सुनिश्चित करने हैं। Windows hook का अलग परीक्षण मालिक की तैयारी पर ही चलाएँ। Esc इसी विंडो को मिलेगा। कुंजी का मान, cursor location या typed text नहीं लिखे जाते।

**Stop22 wait probe** · [Esc](../output/stop22-verification/wait-esc-1797957648494294500.json) OBSERVED exit 0। हरा संकेत दिखाने के 2001.6689 ms बाद पहला Esc आया। guard callback के शुरू होने से TaskStopped मिलने तक 0.0989 ms। पूरा ऐप बंद होने या overlay हटने का समय नहीं मापा। अगले wait पर रोक बरकरार, counter 0 और hook thread समाप्त। [ऑफलाइन regression](../output/stop22-verification/wait-probe-regressions.log) Node 17, Python 47 + 9 + 29 + 1, wait_probe के 9 mock cases और mouse_diag self-test पास। Timeout positive control में counter 1 मिला और जाँच ने REVIEW दिया। किसी backend पर input नहीं भेजा।

पुराने प्रयास नीचे हैं।

## Stop22 recheck

**22 दिसंबर 2026** · [पूरा फीचर क्रम](ADVANCED_COMPUTER_USE.md#skydive-feature-review)। मालिक की अनुमति पर अलग mouse-only विंडो। ये सभी जाँचें मूल 4/5/4 s मोड की हैं। हर बार REVIEW, exit 1, fault null। तीनों विंडो बंद हैं।

| असली Windows run | लाल | हरा | नीला | व्याख्या |
|---|---:|---:|---:|---|
| [3](../output/stop22-verification/mouse-only-1797956680216222000.jsonl) | 0 | 0 | 0 | मालिक ने तीर नहीं हिलाया। परिणाम आने के बाद सिर्फ इसी बची हुई विंडो को सामान्य Close दिया। |
| [4](../output/stop22-verification/mouse-only-1797956746123121100.jsonl) | 0 | 140 | 12 | सभी WM_MOUSEMOVE, injected 0। हरे में 2683–3762 ms, अधिकतम 235 px। नीले में 3126–3428 ms, अधिकतम 6 px। मालिक ने हाथ लगना बताया। |
| [5](../output/stop22-verification/mouse-only-1797956795559454700.jsonl) | 0 | 0 | 0 | movement नहीं मिली। कारण अज्ञात। कोई स्वतः retry नहीं। |

तीनों से मिलाकर एक pass नहीं बनता। पुराने mouse_other की वजह अब भी अज्ञात है। [offline_stop.py](../output/stop22-verification/guide_lab/offline_stop.py) में Stop22 के pinned EscGuard callbacks, runner का interrupt और wait, नकली user32 और event timing। 12/12 simulated, exit 0। वास्तविक लॉग के संदेश और flags को स्मृति में दोहराया। Esc, wheel, 140 और 12 moves ने पहले और प्रतीक्षा के दौरान अगला कदम रोका। खाली और injected controls में नकली counter आगे बढ़ा। इससे असली worker, key release, overlay या hardware latency का निष्कर्ष न निकालें।

**अगला अलग manual विकल्प** · अगली तैयारी की पुष्टि पर ही चलाएँ। इस बार [mouse_diag.py](../output/stop22-verification/mouse_diag.py) का नया मोड केवल mock में चला, [exit 0](../output/stop22-verification/guide_lab/long-green-mock.log)। 2.5 s तैयारी, लाल 4 s, हरा 14 s, नीला 4 s। हरे में तीर एक बार सरकाएँ। MOTION SEEN आते ही हाथ दूर रखें। नतीजा आने तक इंतज़ार करें। --ready अभी भी 4/5/4 है। दोनों में एक ही रन में लाल और नीला शून्य और हरे में केवल non-injected movement ≥3 px चाहिए। यह सीमा केवल diagnostic की है। [पिछली प्रति](../output/stop22-verification/guide_lab/mouse_diag.original.txt) a5b0db04, नया diagnostic cf93b98a। guard नहीं बदला।

~~~powershell
.\output\Stop22\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 .\output\stop22-verification\mouse_diag.py --long-green
~~~

## Stop22 mouse evidence

22 दिसंबर 2026 · दो स्वतंत्र Windows runs। केवल mouse hook से संकेत पढ़े गए। दोनों में REVIEW और fault null हैं। पहले run का process exit उपलब्ध नहीं है। दूसरे में exit 1 मिला। नीचे हर संख्या Windows messages की गिनती है, अलग-अलग शारीरिक इशारों की नहीं।

| लॉग | लाल 4 s | हरा 5 s | नीला 4 s |
|---|---|---|---|
| [पहला](../output/stop22-verification/mouse-only-1797928013408920000.jsonl) | 0 | 0 | 276 vertical और 50 horizontal wheel |
| [दूसरा](../output/stop22-verification/mouse-only-1797956309348641600.jsonl) | 0 | 267 WM_MOUSEMOVE, अन्य 0 | 99 vertical wheel, फिर 161 WM_MOUSEMOVE |

दूसरी बार मालिक ने नीले चरण में भी माउस या टचपैड इस्तेमाल करने की पुष्टि की। इसलिए यह उस चरण में अपने आप movement होने का प्रमाण नहीं है। हरे चरण में 2004.6466 से 4072.9948 ms तक movement मिली। एक axis पर पहली स्थिति से अधिकतम दूरी 278 px थी। 266 deltas में 12 शून्य और 64 एक या दो px के थे। 3, 5 और 8 px की दूरी पहले event से क्रमशः 6.4322, 13.2497 और 20.6279 ms बाद मिली। छोटे deltas इच्छित movement में भी मिलते हैं। इनसे production threshold न बदलें। हरे के अंतिम event और नीले के पहले event में 2147.3113 ms का अंतर था। नीले में wheel 1224.1516–2316.5785 ms और movement 2495.0413–3930.9666 ms पर मिली।

दोनों logs की सभी 853 rows में flags 0 थे। इन runs के सभी 425 mouse_other events wheel संदेश (0x020A या 0x020E) थे। कोई button event नहीं मिला। पुरानी esc-key.log और mouse-key.log में raw ID न होने से उनका कारण अब भी अज्ञात है। दोनों में तीन beep requests मिलीं। सुनाई देने की पुष्टि नहीं ली गई। Audio request और hook flags किसी खास hardware की पहचान नहीं बताते।

**बाकी** · मालिक की अगली अनुमति पर यही mouse-only जाँच दोहराएँ। हरा होते ही एक बार तीर सरकाकर रुकें। नीला समाप्त होकर परिणाम दिखने तक इनपुट न दें। इसके बाद अलग सुरक्षित fixture में pending action के दौरान Esc और takeover, cleanup और stale events जाँचें। कोई नया बाहरी क्लिक नहीं।

## Stop22 mouse timing

**22 दिसंबर 2026 · केवल तैयारी** · [पहले 15 s run की सभी 202 timings](../output/stop22-verification/input15-1797924360950677200-moves.csv) मूल callback_ns / 1,000,000 से निकालीं। [मूल JSONL](../output/stop22-verification/input15-1797924360950677200.jsonl) में Start का समय नहीं है। t=0 दोनों hooks और initial cursor read के बाद है। नीचे लगातार events को 250 ms से अधिक के अंतर पर अलग किया है।

| अवधि | WM_MOUSEMOVE | पहला–अंतिम callback, ms |
|---|---:|---|
| Idle | 36 | 1082.8936–1365.4513 |
| Move | 0 | 3000–9000 में कोई नहीं |
| Esc से पहले | 138 | 9168.3533–10290.1159 |
| Esc के बाद | 28 | 13730.8537–13919.9907 |

पहला और अंतिम समूह अलग थे। 9 s की सीमा से पहला समूह 168.3533 ms बाद शुरू हुआ। Esc down 11782.5297 और up 11898.4606 ms पर थे। बाद का समूह Esc up के 1832.3931 ms बाद आया। हाथ उठाना, label पढ़ने में समय लगना या विशेष device इन आँकड़ों से तय नहीं होता।

**Approval race** · [पुराना fixture](../output/Stop22/tests/s3_pointer_windows.py#L265) MessageBox का IDYES लौटने के बाद guard.arm() चलाता है। फिर target व held buttons की जाँच है। [esc-key](../output/stop22-verification/esc-key.log) और [mouse-key](../output/stop22-verification/mouse-key.log) में pre_move से क्रमशः लगभग 2734 और 4235 ms बाद पहला दर्ज mouse_other मिला। दोनों waiting चरण में थे। [esc_guard.py](../output/Stop22/resources/jasmine-computer/esc_guard.py#L247) में 0x0202, 0x0201, wheel और अन्य non-move संदेश injected bit साफ़ होने पर एक ही वर्ग में आते हैं। Approval mouse से मिला या Y से, release pending था या नहीं, event ID और arming समय पुराने logs से नहीं मिलते। तत्काल release का प्रमाण नहीं है।

**नई स्वतंत्र जाँच** · [mouse_diag.py](../output/stop22-verification/mouse_diag.py) की विंडो अभी नहीं चलाई। मालिक तैयार होने पर ही प्रोजेक्ट की जड़ से चलाएँ।

```powershell
.\output\Stop22\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 .\output\stop22-verification\mouse_diag.py --ready
```

Space, Enter या Start दबाएँ। पाँचों standard buttons के लिए Windows की स्थिति जाँची जाती है। बटन दबा हो या उसका event मिले तो 2.5 s की बिना लॉग वाली गिनती फिर शुरू होती है। 30 s में release न मिले या focus जाए तो abort। कोई keyboard hook नहीं। तीन रंग और तीन अलग beep हैं। लाल 4 s हाथ दूर, हरा 5 s एक बार थोड़ा हिलाकर रोकें, नीला 4 s हाथ दूर। हरे के अंतिम 2 s में रोकने की याद दिलाता है। अपने आप कोई क्लिक या cursor move नहीं होता।

Output `output/stop22-verification/mouse-only-*.jsonl` में raw mouse class, flags, dwExtraInfo, callback timing, phase offsets और relative deltas हैं। अलग-अलग coordinate sources न मिलें इसलिए हर चरण की पहली movement का delta null है। 250 ms सीमा के पास के events गिने जाते हैं, छोड़े नहीं जाते। शांति में 0 events, हरे में केवल non-injected moves और पहली hook position से किसी axis पर कम से कम 3 px विस्थापन sample की शर्त है। 1–2 px steps और 3/5/8 px counts की तुलना करें। Intent, hardware origin या production में स्वीकार्य threshold एक run से तय नहीं होते। असली takeover guard नहीं बदला गया।

`--self-test` exit 0। नकली Tk और fake clock में रंग 2508, 6516, 11508 ms और समाप्ति 15516 ms पर हुई। तीनों tone requests नकली थीं। वास्तविक audio, displayed timing और button release की पुष्टि बाकी है।

## Stop22 input diagnostic

**22 दिसंबर 2026 · पहला वास्तविक 15 s रन · REVIEW, exit 1** · [स्थानीय घटना लॉग](../output/stop22-verification/input15-1797924360950677200.jsonl)। fault null। कोई दोबारा रन नहीं। 0–3 s में 36 WM_MOUSEMOVE (1.083–1.365 s), 3–9 s में 0, 9–15 s में 166। सभी 202 की message ID 0x0200, flags 0, dwExtraInfo 0x0। पहले delta (+114,+79) की तुलना अलग cursor read से है, इसलिए उससे jitter तय नहीं होता। अगले 35 events का सम्मिलित delta (+44,+7) है। स्रोत और उपयोगकर्ता का इरादा अज्ञात। mouse_other दोहराया नहीं गया।

11.7825297 s पर VK_ESCAPE down (0x0100, scanCode 1, flags 0), 11.8984606 s पर up (0x0101, scanCode 1, flags 128)। दोनों injection bits साफ। callback से diagnostic physical_esc तक 201700 ns (0.2017 ms)। स्वतंत्र hook का प्रमाण मिला, pending S3 action या Live cancellation का नहीं। सही phase में isolated movement, वास्तविक Stop और पुराने mouse_other का कारण लंबित।

22 दिसंबर 2026 · केवल Project Test 6946bb62 की स्वतंत्र जाँच। ऐप बंद या चालू करने की ज़रूरत नहीं। यह मैन्युअल जाँच है। Live और अन्य apps में कोई input न दें। यदि कोई और desktop task चल रहा है तो उसके पूरा होने पर जाँचें।

**पुराने प्रमाण** · [Esc run](../output/stop22-verification/esc-key.log) में waiting के 1,015 ms बाद और [mouse run](../output/stop22-verification/mouse-key.log) में 2,532 ms बाद पहला दर्ज वर्ग mouse_other है। दोनों में TaskStopped, 0 button notifications और exit 1। [Stop22 esc_guard.py](../output/Stop22/resources/jasmine-computer/esc_guard.py#L247) में 247–256 पर HC_ACTION, flags का bit 0 साफ़ और message 0x0200 से अलग होने पर यह वर्ग बनता है। पहले का first_input अगली event पर भी रखा जाता है। [पुराना probe](../output/Stop22/tests/s3_pointer_windows.py#L113) में reason[0] ही छपा। Button, wheel या किसी खास device का दावा करने लायक पुराना raw data नहीं है। 0.0 ms return समय से hardware latency तय नहीं होती।

**चलाना** · Jasmine project की जड़ में PowerShell से यह आदेश दें। बिना --ready कोई recording नहीं होती।

```powershell
.\output\Stop22\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 .\output\stop22-verification\input15.py --ready
```

- [input15.py](../output/stop22-verification/input15.py) Stop22 के interpreter, ASAR और guard का मिलान करती है। केवल अपनी विंडो सक्रिय रखें। Start 15 s दबाने के बाद 0–3 s हाथ दूर रखें। 3–9 s में माउस थोड़ा हिलाकर रोक दें। 9–15 s में एक बार बिना modifier Esc दबाकर छोड़ें। बीच में क्लिक, स्क्रॉल या दूसरी कुंजी प्रयोग न करें।
- पूरा होने या रुकने पर hooks हटते हैं। विंडो बंद करें। फोकस जाने पर जाँच अधूरी है। स्थानीय output/stop22-verification/input15-*.jsonl में अंतिम पंक्ति summary है। OBSERVED का मतलब इस नमूने की तीनों शर्तें मिलीं। REVIEW में raw IDs और flags जाँचें। ABORTED अधूरा है। परिणाम अनिश्चित हो तो external click का विस्तार रोकें।
- Mouse में timestamp, ID, flags, दोनों injection bits, dwExtraInfo और dx/dy दर्ज होते हैं। पहली तुलना के लिए वर्तमान cursor केवल पढ़ा जाता है। Absolute coordinates, typed text या दूसरी keyboard keys नहीं लिखी जातीं। Esc में down/up, scanCode, flags और नैनोसेकंड timestamps मिलते हैं। [Win32 mouse](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-msllhookstruct) और [keyboard](https://learn.microsoft.com/en-us/windows/win32/api/winuser/ns-winuser-kbdllhookstruct) में injection bits अलग हैं।
- callback_to_signal_ns केवल diagnostic के WH_KEYBOARD_LL callback की शुरुआत से स्थानीय physical_esc event set के बाद तक का monotonic अंतर है। Windows timestamp win32_ms अलग clock पर है। यह production Stop, hardware switch का समय, device attribution या असली overlay redraw की जाँच नहीं है। कोई HUD, worker, planning, physical output या API नहीं है। Hooks हमेशा CallNextHookEx के जरिए आगे देते हैं।
- --self-test में पहली fixture में MODIFIER_VKS गायब था, exit 1। उस mock को ठीक करने पर exit 0। वास्तविक hooks और विंडो इस तैयारी के दौरान नहीं चलाए गए।

## Stop22 safety

22 दिसंबर 2026 · Stage 1 · [स्रोत diff](../output/stop22-verification/changes.diff) · [मूल SHA-256](../output/stop22-verification/before.json) · [स्थानीय build](../output/stop22-verification/rebuild.log) · [दूसरा सत्यापन](../output/stop22-verification/verify2.log)

**स्थिति** · Verify 6/6 exit 0, Node 431/431, Python 173/173, privacy 420, packed UI 6,000 और Setup 4,648/24 पास। अलग कॉपी `output/Stop22` v3.20.0 है। Action22 और Guide22 के code और packages सुरक्षित हैं। Action22 में नीचे दर्ज cache लिखे गए। मूल workspace का पुराना ASAR 72bb677e नई Python से मिला हुआ है। नए प्रयोग केवल Stop22 में हों। Installed v3.15.0 पहले दर्ज 963680b0 पर था। इस चरण में कोई Installed जाँच या परिवर्तन नहीं हुआ।

### सुधार और उनकी सीमा

- `resources/jasmine-voice/jasmine_voice/hands.py:330–356,453–459,482–494,589–618` हर modifier, अगली movement और newline/tab से पहले Stop जाँचता है। Release उलटे क्रम में जारी रहता है। असफल release के बाद resume भी अगले input को अनुमति नहीं देता। कुंजियाँ और बटन जाँचकर संबंधित worker को फिर से शुरू करना होगा।
- `resources/jasmine-computer/runner.py:670–718,944–957,1591–1595,1831–1850,1935–1974` में S3 हर input boundary पर guard फिर जाँचता है। Stop callback, observer और pipe एक ही task की cleanup एक बार शुरू कर सकते हैं। Explicit downs की सूची से release होता है। Production mouse-up cleanup के पैकेट में movement नहीं है। पहचानी गई विफलता पर उसी worker का अगला काम बंद रहता है।
- `source/electron/services/computer-manager.js:404,686–690` में दोहराया Stop और देर से मिला परिणाम release चेतावनी को नहीं छिपाते। `overlay_hud.py:1127–1147,1178–1186,1214–1224` में Esc callback को guard लगाते समय ही task generation से बाँधा है। वही ID दोबारा आए तब भी पुराना संदेश स्वीकार नहीं होता।
- `esc_guard.py:159,181–184,221–253` में केवल पहला संकेत किस प्रकार का था यह रखा जाता है। Raw key, टाइप किया पाठ या cursor history नहीं। पहले साधारण Esc पर ही Stop है। Double-Esc का नया वैश्विक shortcut नहीं बनाया। Ctrl+Alt+Esc और Emergency Stop All के अलग रास्ते बने हैं।
- **सीमा** · पहले से Windows को भेजा input वापस नहीं होता। PyAutoGUI के भीतर चल रही compound call, रुक चुके hook की मूक विफलता और बिना error के असली key release का प्रमाण अभी बाकी हैं। Voice और S3 workers की रोक अलग-अलग है। Stop22 को बाहरी ऐप में नए क्लिक का अधिकार नहीं मिला।

### प्रमाण और दोहराव

शुरुआती सात असफल checks के logs `output/stop22-verification/red-*` हैं। पहले सुधार के बाद दो test fixture त्रुटियाँ थीं। HUD के नकली environment में DONE_LABEL और अलग JavaScript context की तुलना ठीक की गई। पुराने assertions नहीं हटाए। `tests/s4_rehearsal.py` में पुराने S3 simulation को mock guard दिया गया। S4 चालू नहीं किया।

`output/Stop22` में निम्न commands के परिणाम `output/stop22-verification/candidate-*` में हैं।

```powershell
foreach ($t in 'advanced_computer_test','quality_screen_test','s3_cursor_test','s3_runtime_test') {
    .\resources\voice-runtime\venv\Scripts\python.exe -B -X utf8 -m unittest discover -s tests -p "$t.py"
}
node --test tests/advanced-computer.test.cjs
python -I -B -X utf8 ../stop22-verification/mock_hooks.py
.\Rebuild-Project-Test-App.bat --quiet --pack
.\Verify-All-Tests.cmd --quiet
```

Python के चार अलग runs 47/47, 29/29, 9/9, 1/1 और Node 17/17, सभी exit 0। Runtime wrapper ने candidate में 89.182 s लिए, उसकी 90 s सीमा नहीं बदली। [आठ अतिरिक्त synthetic checks](../output/stop22-verification/mock-hooks.log) में mocked Win32 callbacks और mouse-up packet flags जाँचे, exit 0। ये गिनतियाँ full suite से अलग जोड़ने के लिए नहीं हैं।

Offline rebuild exit 0। 4,648 entries के ASAR में Action22 के मुकाबले केवल computer-manager.js बदली। Source inventory और embedded bytes मिलाने के बाद सिर्फ़ Stop22 के `installer/jasmine-320-pins.isi` में AppHash 6946bb62… रखा। मूल pin, signed updates और Desktop सुरक्षित हैं।

### पहली जाँच में टाइमआउट और पुराना Python path

[पहला Verify](../output/stop22-verification/verify.log) exit 1 में Node 431 पास, Python 173 में एक runtime wrapper 90 सेकंड पर timeout। Stop22 में clone के बाद `resources/voice-runtime/venv/pyvenv.cfg` और `resources/computer-runtime/venv/pyvenv.cfg` की home पंक्ति Action22 के base interpreter को दिखा रही थी। दोनों को केवल Stop22 की अपनी Python पर वापस जोड़ा। हर environment में -I -B से sys.prefix, sys.base_prefix और sys.path नई कॉपी के अंदर मिले। दोनों copies के python.exe और python311.dll समान हैं। सीमा बदले बिना [isolated S3](../output/stop22-verification/isolated.log) में `.\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 tests\s3_runtime_test.py` से 19/19 pass, exit 0। टाइमआउट का एकमात्र कारण तय नहीं है।

**अतिरिक्त असर** · पहली build के दौरान Action22 के base Python की Lib में [45 .pyc cache](../output/stop22-verification/action22-cache.json) लिखे गए। इनमें से कोई फ़ाइल initial clone में नहीं थी। समय के आधार पर Action22 में अन्य बदलाव और Guide22 में कोई बदलाव नहीं मिला। Cache हटाया नहीं गया। आगे clone करने के तुरंत बाद दोनों venv के paths जाँचें, फिर rebuild चलाएँ। `output/stop22-verification/before` में rollback के लिए स्रोत की पहले की प्रतियाँ हैं। Action22 की जाँच के लिए उसके अपने shortcut का ही उपयोग करें और सक्रिय Live से साझा profile पर कोई ऐप शुरू न करें।

### वास्तविक Windows परिणाम और अगली जाँच

आठ offline Windows attempts में 0 button notifications, सभी exit 1। पहले दो focus पर रुके। दो में 3 s के भीतर सही input नहीं मिला। दो में move से पहले mouse_move और अंतिम दोनों में प्रतीक्षा के दौरान mouse_other से Stop मिला। माँगे हुए चरण में Esc और mouse_move की पुष्टि बाकी है। कोई automatic retry नहीं।

| प्रयास | वास्तविक परिणाम |
|---|---|
| [Esc 1](../output/stop22-verification/esc.log) और [Esc 2](../output/stop22-verification/esc2.log) | Focus प्राप्त नहीं हुआ। कोई agent movement नहीं। |
| [Esc 3](../output/stop22-verification/esc3.log) और [Mouse 1](../output/stop22-verification/mouse.log) | Movement के बाद तीन सेकंड का wait पूरा हुआ। केवल test counter तक पहुँचा, वास्तविक click backend उपलब्ध ही नहीं था। Stop का प्रमाण नहीं। |
| [बड़ा संकेत Esc](../output/stop22-verification/esc-large.log) और [बड़ा संकेत mouse](../output/stop22-verification/mouse-large.log) | pre_move में non-injected mouse_move के बाद TaskStopped हुआ। दोनों अपने माँगे हुए संकेत या चरण से पहले रुके। |
| [Y प्रयास Esc](../output/stop22-verification/esc-key.log) और [Y प्रयास mouse](../output/stop22-verification/mouse-key.log) | दोनों में movement के बाद waiting में mouse_other पर TaskStopped। पहले hook का वर्ग मिला है। क्लिक, wheel, अन्य button या किसी विशेष device का निष्कर्ष नहीं। Esc या इच्छित movement का प्रमाण नहीं। |

**निष्कर्ष** · Hook से cancellation का आंशिक वास्तविक प्रमाण है। 0.0 ms का rounded return time hardware latency नहीं है। गलत source वाले runs पूर्ण cleanup assertions तक नहीं पहुँचे। Stop के बाद HUD साफ होने, वास्तविक modifier छूटने और OS cursor के वापस न खिंचने का पूर्ण Windows pass नहीं है। किसी ने क्या कुंजी दबाई इसका अनुमान न लगाएँ। सभी probes में clickable backend को एक counter से बदला गया था। Live, API या arbitrary app उपयोग नहीं हुआ। पहले किसी अलग input-only window में केवल event class (move/button/wheel, injected, modifier, Esc), focus और phase के समय जाँचें। कोई key log या cursor coordinates नहीं। owner की नई अनुमति से ही अगला physical run करें। गलत संकेत को ignore न करें।

6/6 के बाद केवल test harness में manual focus के लिए 90 s, बड़ा संकेत, और अलग rehearsal modes जोड़े। Test पर पहले से सहमति के बाद long-esc व long-mouse में 750 ms post_move और फिर 4.8 s waiting में संकेत लिया जा सकता है। मूल 8 s TTL कायम है। अंतिम [47/47 Safety](../output/stop22-verification/final-safety.log) exit 0, full suite इस आखिरी fixture बदलाव के बाद फिर नहीं चली। Production code, ASAR और sidecars दूसरे Verify से समान हैं। एक बार स्थानीय command wrapper ने नए long-esc नाम को process शुरू होने से पहले अस्वीकार किया था। स्पष्ट रूप से दोनों नए test mode जोड़कर वही test चलाया गया।

`tests/s3_pointer_windows.py` में केवल owner की उसी समय अनुमति से `--abort-probe` mode चलाएँ। केवल अपनी test window, PID और child 151 पर अधिकतम एक movement, कोई native click नहीं। नीचे उदाहरण है। प्रत्येक case अलग, अपने log और अपनी Yes अनुमति से चले। Live की विंडो पर focus हो तो रुकें।

```powershell
# From output/Stop22, only when the owner is ready
$env:JASMINE_OWN_BUTTON_MANUAL_FOCUS='1'
.\resources\computer-runtime\venv\Scripts\python.exe -B -X utf8 -u tests\s3_pointer_windows.py --abort-probe wait-esc
```

| Case | संकेत पर मालिक क्या करें | पास होने की शर्त |
|---|---|---|
| pre-esc | पहले 850 ms में Esc | move 0 और counter 0 |
| post-mouse | marker आते ही 750 ms के भीतर माउस हिलाएँ | worker mouse_move, counter 0 |
| wait-esc / wait-key / wait-mouse | movement के बाद नीचे निर्देश पढ़कर Esc / Shift / mouse | 3 s wait में सही प्रकार का interrupt और counter 0 |
| control | हाथ दूर रखें | mock counter 1 और असली WM_COMMAND 0 |

सभी मामलों में focus सुरक्षित, कोई नया क्लिक या ripple नहीं, WM_COMMAND 0, cursor को वापस न खींचना, late marker हटना, HUD exit और hook thread बंद होना जरूरी है। Timeout, गलत चरण, focus loss या अनजान source में pass नहीं। `--own-button` अलग पुराना वास्तविक click test है। इस जाँच के लिए उसका उपयोग न करें। यह harness सीधे Python और HUD को जाँचता है। पूरा Electron → worker, वास्तविक modifier release, दो Esc, shortcut, Live और अलग DPI/monitor प्रमाण अलग रखने हैं।

## Action22 Stop audit

22 दिसंबर 2026 · Step 1 · **निरीक्षण और प्रस्ताव**। कोई नया package, input या app session नहीं। अगली समीक्षा तक बाहरी ऐप में click का विस्तार रोकें। नीचे की पंक्तियाँ `output/Action22/` के सापेक्ष हैं।

### प्रमाण

- [मूल SHA-256](../output/action22-verification/verified.json) की छह entries के source, Action22 और Guide22 मिलाए। Action22 ASAR `339cbc6c`, runner `7ad36a13`, target_guard `b50f4122`। Electron main, computer-manager, computer-overlay, voice-beta-manager और actions/emergency-stop के packed bytes और source समान। Python के संबंधित sidecars भी मिलते हैं।
- [Verify](../output/action22-verification/verify.log) 467–470, 539–541, 632–635 और [Safety](../output/action22-verification/unit-ready.log) 3–6 में पहले के 430/430, 162/162, 6/6 और 41/41, exit 0 हैं। [पहला क्लिक परीक्षण](../output/action22-verification/own.log) 5–17 में 0.75 s wait पर TaskStopped, exit 1, कारण अज्ञात। [दूसरा](../output/action22-verification/own2.log) 9–22 में एक असली WM_COMMAND, verified=1, restore और exit 0। `tests/s3_pointer_windows.py:64–80,102–117,201–261` सीधे Python व HUD चलाता है। क्लिक के **बाद** 248 पर खुद stopping state भेजता है। न तो उस Stop ने pending click रोका, न Electron से उसे भेजा गया।
- [पुरानी वास्तविक कुंजी जाँच](../output/device-live2.log) में Esc और disarm, Ctrl+Alt+Esc और unregister पास। `tests/s3_device_windows.py:149–184` और `tests/s3-device-host.cjs:8–31,59–71` में hook अलग है, manager का child और send नकली हैं। Guide22 के [छह traces](../output/guide22-verification/calculator-esc/trace.jsonl) में एक shown, पाँच stopped और कोई physical_esc नहीं। इनसे Action22 पर pending input रुकने की पुष्टि नहीं होती।

### असली रास्ते

1. `resources/jasmine-computer/esc_guard.py:44–99,174–193,210–267` में WH_KEYBOARD_LL और वैकल्पिक WH_MOUSE_LL हैं। Injected flags 0x10 और 0x01 वाले संकेत छूटते हैं। सादा Esc down एक बार fire होता है, repeat और संबंधित up दब जाते हैं। छोड़ी और फिर दबाई कुंजी दूसरा साधारण Stop दे सकती है यदि hook अब भी लगा हो। Double-Esc के लिए अलग timer या emergency escalation नहीं मिली। Modifier सहित Esc आगे जाता है। पूरा guard किसी अन्य non-injected key-down पर भी, modifier समेत, और किसी non-injected mouse event पर takeover देता है। जरा-सी movement भी काफी है। केवल on_mouse नाम से स्रोत पता नहीं चलता।
2. `source/electron/services/computer-manager.js:64,71,376–384,393–420,638–681,784,887–903,1012–1027` में Ctrl+Alt+Esc का callback इसी manager का stop चलाता है। Pointer dispatch में registration और visible HUD जरूरी हैं। Queued task स्थानीय रूप से खत्म होता है। Dispatched task पर stopping, ID वाला pipe stop और डिफॉल्ट 12 s timeout है। Late progress दबता है। `source/electron/main.js:495–500,3255–3262` और `services/actions/emergency-stop.js:225–251` का Emergency Stop All अलग है, जो epoch बढ़ाकर कई सेवाएँ रोकता है। उसे सक्रिय Live पर कभी न जाँचें।
3. `resources/jasmine-computer/overlay_hud.py:1120–1139,1157–1170,1199–1205` का अलग Esc hook queue में संदेश डालता है। `services/computer-overlay.js:61–80,177–216` और `main.js:2275,2291` से S3 stop(id) या Voice interruptWork मिलता है। Esc दबाने वाला hook दूसरे को वही संकेत मिलने से रोक सकता है। 30 s वाला refresh state update पर चलता है। HUD के बिना कार्यकर्ता का अपना guard महत्वपूर्ण है।
4. `resources/jasmine-computer/runner.py:1774–1836,1879–1944` में pipe सीधे _stop_current तक आता है। Worker hook पहले t.stop और takeover set करता है, observer फिर _stop_current की कोशिश करता है। इससे client abort और अधिकतम 4 s join के बाद भी बचा thread अलग रखा जा सकता है। अगला worker उसके लिए प्रतीक्षा करता है। Stopped status अकेले release का प्रमाण नहीं। पुराने worker का join और agent load स्थानीय full guard के पहले हैं। Move-only की 6 s manual focus अवधि में Esc-only है। सामान्य mouse input वहाँ जानबूझकर स्वीकार होता है।
5. `runner.py:921–926,1049–1061,1405–1430,1465–1470,1540–1562,1633–1705` में Event.wait, model के पहले/बाद Stop, सामान्य S3 में >4 px का अतिरिक्त drift check और move-only में 850 ms से पहले तथा movement के बाद 750 ms के waits हैं। Move एक कॉल है। `target_guard.py:87–117,315–382` hit, identity, TTL, stop और एक बार का claim जाँचता है। यह hook नहीं लगाता। _confirmed_button_step केवल trusted fixture का है। यह सामान्य S3 में उपलब्ध click का रास्ता नहीं बदलता।
6. Voice में `resources/jasmine-voice/jasmine_voice/screen.py:386–401,451–454,615–634,723–757,795–836` → `hands.py:45–57,268–340,454–535,572–605,651–652` अलग input path है। उसी EscGuard से takeover और cancel set होते हैं। Event.wait जागता है। user_moved का >max(40 px, 3.1% width) अलग fallback है। HUD के लिए `services/voice-beta-manager.js:1200–1230` → `resources/jasmine-voice/server.py:638–649` → `pipeline.py:559–567` → working brain का `agent.py:1339–1346` → screen.stop। हर Classic task इस रास्ते से गुजरेगा, यह सिद्ध नहीं है।

### सीमित पुनरुत्पादन और प्रस्तावित सुधार

`python -I -B -X utf8 -` में केवल चुने हुए Action22 functions को AST से पढ़कर memory में नकली input, timer, target और HUD से जाँचा। Exit 0 का अर्थ नीचे का व्यवहार दोहराया गया। कोई वास्तविक hooks, Win32 input, API, application या नया test file नहीं।

| प्रयोग | नतीजा और अगला बदलाव |
|---|---|
| EscFilter को injected, down, repeat, up, down, up | केवल दोनों अलग physical-flag down पर fire। पहले Esc पर तुरंत Stop ही रखें। Double-Esc को वैश्विक Stop All से बिना अलग निर्णय न जोड़ें। दूसरा tap या repeat एक ही task की cleanup दोबारा न चलाए। |
| _pointer_move में 0.85 और 0.75 पर simulated stop | पहले में step → stopped, दूसरे में step → move → cursor_move → stopped। बिना stop वाली control में action_verified मिला। इसमें click चरण शामिल नहीं था। |
| _with_modifiers([Ctrl, Shift]) के पहले down पर _interrupt | Ctrl down → Shift down → Shift up → Ctrl up। _send_chord control में केवल Ctrl down/up। `hands.py:464–478` में हर down और action से पहले _check करें। _move के drag steps और सीधे Enter/Tab भेजने से पहले भी जाँचें। Cleanup के up को cancel के कारण न रोकें। |
| S3 keyDown पर Stop, फिर keyUp की सफलता या नकली विफलता | दोनों में अगली press रुकी और TaskStopped मिला। विफल release छुपी। `runner.py:794–805,908–918` और `hands.py:473–478,580–585` में task के अपने down/up का हिसाब रखें। Release के विफल या अनिश्चित होने पर साफ चेतावनी और अगले input पर रोक। व्यक्ति की अपनी दबाई कुंजी न छोड़ें। केवल release में pointer न चलाएँ। |
| HUD का बिना ID वाला esc_key, A के बाद B की state में _apply | निकला stop B का था। यह कृत्रिम क्रम है। Hook पर ही उस समय का task और generation जोड़ें, stale event त्यागें। Hook के अंदर IO न करें। Esc, takeover और pipe को एक ही task पर एक बार रोकने दें। |

**निरीक्षण से मिले अतिरिक्त जोखिम** · `runner.py:726–773,1554,1651–1665,1677–1704` में local fixture guard.armed दोबारा जाँचता है। सामान्य S3 को केवल stop event मिलता है। हर नए input से पहले task, hook thread, Stop और लक्ष्य की फिर जाँच प्रस्तावित है। Hook thread का जीवित होना वास्तविक delivery का प्रमाण नहीं। `resources/computer-runtime/venv/Lib/site-packages/gui_agents/s3/agents/grounding.py:481–484,616–622,754` में multi-click, 1 s drag और hotkey बन सकते हैं। उसी runtime के `pyautogui/__init__.py:942–945,988–1003,1504–1514,1719–1726` में आंतरिक movement, click और key loops हैं। एक बार चल रही call को Event अपने आप नहीं काटता। Stop और अंतिम dispatch के बीच race संभव है। अगली अनुमति तक compound input का विस्तार रोकें। आगे इन्हें अलग जाँच योग्य छोटे steps में बाँटें या असुरक्षित रूप रोकें। कोई dependency या vendor edit प्रस्तावित नहीं है। `jasmine_overlay.py:334–349` की scheme restore माउस को पुराने बिंदु तक ले जाने वाला code नहीं है। Fixture की position restore केवल बिना takeover वाली सफलता पर रहे।

### प्रस्तावित Windows सत्यापन

1. पहले mocks में ऊपर के दोष, missing/failed hook, stale ID, duplicate stop, release failure और सकारात्मक control जोड़ें। फिर अलग offline test में अपनी PID, foreground HWND, child ID 151, केंद्र, label, TTL और HUD जाँचें। नया mode प्रस्तावित है, अभी उपलब्ध नहीं। कोई model, mic, सामान्य profile या Live नहीं। किसी दूसरे session का shortcut न छीनें। केवल मालिक की तत्क्षण अनुमति से एक सीमित move। हर बार default No और नया task।
2. पहले से click backend को स्थायी रूप से निष्क्रिय **test-only counter** से बदलें। किसी भी click attempt को FAIL मानें। किसी अन्य tool, keyboard injection, clipboard या fallback को अनुमति न दें। बिना input के अलग positive control उसी counter तक ठीक एक बार पहुँचे, वास्तविक WM_COMMAND शून्य रहे। यह production में उपलब्ध IPC न बने।
3. अलग-अलग run में साफ दृश्य संकेत दें। (A) .85 s से पहले plain Esc, (B) move के बाद .75 s window में physical mouse move, (C) उसी अवधि में अकेला सुरक्षित Shift tap, (D) guard लगा रहते हुए मध्य के interruptible wait में Esc, mouse और Shift अलग-अलग, (E) दो वास्तविक Esc down/up और दबाए रखने का अलग repeat control। Timing बहुत छोटी हो तो पहले लंबी **अलग चिह्नित** rehearsal उसी interruptible wait से, TTL बढ़ाए बिना। मूल timings के अलग प्रमाण जरूरी हैं। Double के लिए दूसरी कुंजी वास्तव में मिली या पहला hook हट गया, अलग लिखें। Ctrl+Alt+Esc अलग isolated Electron host से जाँचें। Ctrl/Alt मात्र से takeover होने को shortcut की सफलता न मानें।
4. Direct Python fixture के बाद isolated Electron manager + असली HUD + offline worker pipe से वही sequence दोहराएँ। असली Runner.handle और task lifecycle रखें, model के स्थान पर स्थानीय wait fixture। कोई production click command न जोड़ें। Hook-only, HUD-only, pipe-only और दोनों hooks साथ की जाँच अलग रखें। Modifier release का अलग वैकल्पिक परीक्षण मालिक की मंजूरी से ही। पहले से held कोई key/button हो तो शुरू न करें। केवल fixture का अपना एक modifier, कोई chord नहीं। OS key-up और साफ स्थिति अलग प्रमाण माँगें।
5. हर case का अलग log। Monotonic timestamps से hook → stop flag → worker return → cleanup का वास्तविक अंतर लिखें। केवल event class, injected flag, source, task generation, phase, counts और status। Raw keys, text या screenshot नहीं। बिना event, गलत स्रोत, focus loss, timeout या केवल HUD hide को pass न दें। पहले के सफल move की गिनती अलग रखें। Stop के बाद नया dispatch, click, button notification, success/ripple, cursor warp और stale redraw शून्य हों। Input लौटाने के लिए कोई SetCursorPos नहीं। Hook व HUD हटें, held input शून्य और केवल एक terminal result हो। Fail या अनिश्चितता में आगे न बढ़ें।

प्रस्तावित log का उदाहरण, वास्तविक परिणाम नहीं

```text
case=post_move_mouse source=worker_hook kind=mouse_move injected=0
phase=post_move guard_ready=1 stop_set=1 status=stopped terminal_count=1
click_attempts=0 WM_COMMAND=0 post_stop_inputs=0 restore_calls=0
held=0 release_errors=0 hud_clear=1 stale_rejected=1 hooks_removed=1
PASS exit=0
```

अभी निर्णय **HOLD**। स्रोत सुधार और नया पैकेज अलग अगला चरण है। पिछली Action22 और Guide22 कॉपी, Installed और Live को जस का तस रखें। विफलता पर नया run रोकें, मूल logs सुरक्षित रखें और केवल अपने बदलाव अलग diff से वापस लेने की योजना रखें।

**22 दिसंबर · [Action22 · S3 और पुष्टि](PROJECT_HANDOVER.md) · 6/6 पास** · [नया Project Test](../output/Action22/Open%20Jasmine%20AI%20-%20Project%20Test.lnk) · v3.20.0। बाहरी Python बदली है। केवल ASAR hash देखकर Guide22 और Action22 को एक न मानें। सामान्य S3 का _loop अलग है। ButtonProof और _confirmed_button_step केवल अनुमोदित एक-बटन fixture में जुड़ते हैं।

पहले के चरणों का रिकॉर्ड नीचे है।

**22 दिसंबर · [Guide22 · नया Stage 1](PROJECT_HANDOVER.md)** · `output/Guide22` में v3.20.0 `339cbc6c` की स्वचालित जाँच 6/6 पास। वास्तविक Voice और Windows ऐप की जाँच बाकी है। पुराने Project Test और Installed Desktop में बदलाव नहीं हुआ। नीचे पहले की जाँचों का रिकॉर्ड है।

**21 दिसंबर · [नया source और सत्यापन](PROJECT_HANDOVER.md)** · अलग Windows fixture में 125% पर एक WM_COMMAND और बदले label का readback देखा गया। यह microphone या वास्तविक बाहरी app की पुष्टि नहीं है।

[Windows Guide · Text और Live/Voice](S3_GUIDE_MODE.md) · अलग Project Test `cbe81be8`। उस चरण का मुख्य शॉर्टकट `72bb677e` और Installed Desktop `963680b0` था। बोलें “सिर्फ देखो Calculator में Eight”। नई कॉपी का रास्ता `output/LiveGuide-Project-Test` है। कोई voice-direct click नहीं। असली माइक और Calculator पर दोबारा जाँच बाकी है।

## पहले के गोल पॉइंटर का बिल्ड और जाँच

**21 दिसंबर · गोल पॉइंटर · [6/6 पास](../output/rounded-verify.log)** · Node 403/403, Python 131/131, गोपनीयता 411 फ़ाइलें, पैक्ड UI और 6,000 संदेश, Setup 4,648/24। [Stage 1 smoke 3/3](../output/project-stage1-smoke-20261221-130810-31636/REPORT.md) · [Win32 डमी बटन और 125% बफ़र मिलान](../output/rounded-window.log)। वास्तविक Live, अन्य DPI और भौतिक Esc इस बिल्ड पर बाकी हैं।

21 दिसंबर 2026 · Project Test v3.20.0 `e3bfd4e7`। Desktop v3.15.0 `963680b0`। MATCH=False अपेक्षित है। [लाइव स्थिति](../PROJECT_HANDOVER.md) · [बिल्ड](../output/rounded-build.log) · [अलग Python फ़ाइलों के हैश](../output/rounded-hashes.log)।

## 21 दिसंबर · पॉइंटर का दृश्य सुधार

[मूव का प्रीव्यू](../output/rounded-pointer.png) · [क्लिक का प्रीव्यू](../output/rounded-click.png) · [चार गुना बड़ा दृश्य](../output/rounded-inspect.png) · [स्थानीय समीक्षा ZIP](Jasmine-3.20.0-S3-Rounded-Pointer-AI-Review.zip)।

![गोल पॉइंटर, एक गुना](../output/rounded-pointer.png)

मालिक के Skydive स्क्रीनशॉट में दिख रही 181 × 166 की गहरी पृष्ठभूमि पर आकृति का अनुमान लगभग 22 × 23 पिक्सेल है। ऊपर बाईं ओर गोल नोक, दाएँ और नीचे दो अलग गोल सिरे, उनके बीच अंदर की ओर मुड़ती सीमा और लगभग 1.5 पिक्सेल की हल्की रेखा है। इसी आधार पर हाथ से दो घुमावदार रेखाएँ तैयार की गईं। 12 गुना आकार पर केवल छोटा टाइल बनता है। रेंडर घटाते समय किनारे मुलायम रहते हैं। Jasmine नाम, रंगीन चमक और धड़कती रोशनी हटाई गईं। मूल चित्र से तुलना आँख से की गई है। मूल फ़ाइल का पिक्सेल-दर-पिक्सेल अंतर या Skydive जैसा संपूर्ण व्यवहार प्रमाणित नहीं है।

- **असली Windows** · [अलग डमी बटन और HUD](../output/rounded-window.log) पर 125% स्केल। लक्ष्य और परत के केंद्र में 0,0 पिक्सेल का अंतर। क्लिक पार जाने और फ़ोकस न लेने की Windows शैलियाँ मिलीं। अपने HUD के DIB बफ़र का SHA-256 समान स्केल के स्थानीय रेंडर से मिला। नोक के पिक्सेल का alpha 255 था। alpha 32 से ऊपर वाले पिक्सेल मूव पर 324 और पहले क्लिक फ़्रेम में 375 थे। डमी बटन ने एक WM_COMMAND दिया। Stop के बाद देर से भेजा संकेत नहीं दिखा। टेस्ट समाप्त होने पर पुरानी माउस स्थिति वापस मिली। इसका स्रोत स्वयं परत का bitmap है। स्क्रीन या निजी ऐप की छवि नहीं ली गई।
- **रेंडर और नकली परीक्षण** · `tests/s3_pointer_visual_test.py` में वास्तविक रेंडरर के साथ नकली Windows परत। 100, 125, 150, 175, 200, 250 और 300 प्रतिशत पर नोक, सीमा, दोनों सिरों, कटाव, हल्के और गहरे बैकग्राउंड, क्लिक के केंद्र और समय समाप्ति की जाँच। 100 और 125 प्रतिशत पर दिखाई देने वाली आकृति लगभग 22 × 23 है। बड़े स्केल पर अनुपात बढ़ता है। `tests/s3_cursor_test.py` में Stop, hide और नए task पर पुराने movement की अतिरिक्त जाँच। मौजूदा क्लिक और restore परीक्षण भी चलाए।
- **अपरिवर्तित सुरक्षा** · रनटाइम में केवल `resources/jasmine-computer/overlay_hud.py` की Comet drawing और उसका परिचय बदला है। अनुमति, routing, फ़ोकस, input takeover, Esc, task ID, step और पुराना event फ़िल्टर वही हैं। स्केल के साथ बदलने वाला छोटा पारदर्शी कैनवस असली पॉइंटर के लक्ष्य से बँधा है। असली Windows कर्सर सामान्य रूप से ऊपर दिख सकता है। नया निशान उसे छिपाता या बदलता नहीं है। वास्तविक OS कर्सर और एजेंट का निशान साथ में कैसे दिखते हैं यह अभी मानवीय समीक्षा में बाकी है।
- **सीमाएँ** · अन्य वास्तविक DPI, अलग मॉनिटर, भौतिक Esc, वास्तविक Live/Classic और पूरे ऐप से बाहरी विंडो पर नियंत्रण दोबारा नहीं जाँचा। `tests/s3_pointer_windows.py` का `--own-button` सिर्फ़ डमी विंडो के लिए है। यह वास्तविक माउस चलाता है। सामान्य परीक्षण में यह अपने आप नहीं चलता।
- **दोबारा रेंडर** · `resources\computer-runtime\venv\Scripts\python.exe -B tests\s3_pointer_visual_test.py --preview` केवल रेंडर लिखता है। पैक की हुई ऐप `e3bfd4e7` है। इस बदलाव की पहचान [बाहरी Python के हैश](../output/rounded-hashes.log) से करें। पुरानी प्रति `Previous-Updates/v3.20.0-s3-visual-before-e320ea20/` में है। `AI_HANDOVER/export_review.py` में नई ZIP का नाम है।

## मालिक के लिए

- [Guide Mode](S3_GUIDE_MODE.md) पहले की तरह Jasmine के अपने पैनल में लक्ष्य दिखाता है। नया डेस्कटॉप निशान अलग Windows परत है। यह स्वयं इनपुट नहीं भेजता। Windows का एक ही वास्तविक माउस है। एजेंट के चलने पर वह माउस भी हिलता है। क्लिक की रिंग केवल सफलतापूर्वक लौटी कॉल का संकेत है।
- Desktop के मैनुअल **Text** में `move mouse` या `माउस चलाओ` पर Jasmine तरीका बताएगी। किसी खुली विंडो के लिए `/pointer move "विंडो का पूरा शीर्षक" X Y` लिखें। X और Y प्राथमिक स्क्रीन के भौतिक पिक्सेल हैं। विंडो का शीर्षक चैट में आ सकता है। निजी जानकारी न डालें।
- एक बार मूव करने के लिए देशी संवाद में **Move once** चुनना पड़ता है। डिफ़ॉल्ट Cancel है। HUD में **Switch to target now** आने के बाद छह सेकंड में स्वयं इच्छित विंडो सामने लाएँ। इसके बाद माउस और कीबोर्ड छोड़ दें। विंडो खुद नहीं खुलेगी। कोई क्लिक, टाइपिंग या अगला कदम इस कमांड में नहीं है। नियंत्रण के दौरान हाथ से माउस या कीबोर्ड चलाना, Esc, Ctrl+Alt+Esc और Emergency Stop रोकने के रास्ते हैं। पहले से भेजा इनपुट वापस नहीं लिया जा सकता।
- गलत शीर्षक, एक से अधिक मिलती विंडो, दूसरे ऐप से ढका बिंदु, संदिग्ध पिक्सेल, संवेदनशील विंडो, कई मॉनिटर, समाप्त अनुमति, बंद HUD या अनुपलब्ध सुरक्षा पर कार्रवाई रोकें। एक ही बिंदु पर पहले से खड़े माउस को नया मूव नहीं गिनें। इस कमांड के लिए मौजूदा Computer Use कॉन्फ़िगरेशन और स्थानीय runtime चाहिए। मॉडल से निर्देश नहीं माँगे जाते। स्वचालित दोबारा प्रयास नहीं है।

## कौन-सा रास्ता किस काम का है

| रास्ता | स्रोत से मिला व्यवहार और सीमा |
|---|---|
| Desktop Text | `source/dist/chat-workspace.js` में `sendSilentText` से `chat:send-text`। `source/electron/main.js` में केवल सीधा अनुरोध पहले अलग होता है। `desktop-text-chat.js` की सामान्य Gemini streaming और web search में कोई pointer tool नहीं मिला। वैध कमांड केवल मुख्य, सक्रिय, साइन-इन, अनलॉक विंडो से पुष्टि के बाद चलती है। दूसरे prompt और draft की सामग्री को नियंत्रण के लिए नहीं पढ़ते। |
| Classic voice | पैक्ड `index-DvzbtQSu.js` में `agent_task`, update, resume और `voice-beta:work-task`। `voice-beta-handlers.js` से `voice-beta-manager.js` का `workTask`। `/work/task` से `work.py` का Desk, फिर voice=False वाली AgentBrain। ऐप खोलने के Windows tools और screen tools अलग हैं। Chrome profile chooser दिखना माउस चलने का प्रमाण नहीं है। |
| Live / New | `config.py` और `pipeline.py` में provider, Windows, agent और screen aim से तय होता है कि `ScreenTools` उपलब्ध हैं या नहीं। `agent.py` में screen होने पर ही `mcp__computer__mouse_move` आदि। हर Live मोड में ये tools होने का दावा नहीं है। डेमो का वास्तविक provider, सत्र या सेटिंग सिद्ध नहीं है। |
| S3 | `computer:run` से `ComputerManager.runTask` और `resources/jasmine-computer/runner.py`। मौजूदा S3 planner की सूची में अलग स्वतंत्र move tool नहीं मिला। मैनुअल पुष्टि का निजी argument केवल main process भेजता है। वही manager, Stop, runner और guarded executor एक सटीक move चलाते हैं। अन्य IPC की payload में pointer देने से यह अनुमति नहीं मिलती। |
| अनसुलझा | असंबंधित Classic उत्तर और बाद के draft का कारण नहीं मिला। ये लक्षण मात्र हैं। न चैट की निजी सामग्री खोली, न उनका कारण मॉडल, ASR या stale event मान लिया। |

## नियंत्रण और संकेत

1. `computer-manager.js` की सीमित भाषा पहचान सीधे माउस निर्देश और सामान्य बातचीत अलग रखती है। Classic में स्क्रीन बंद हो तो साफ़ त्रुटि। अस्पष्ट आदेश पर लक्ष्य माँगें। समर्थित उदाहरण `move mouse to Sample` तभी पुराने, सक्षम screen route में भेजें जब उस route के पास सचमुच screen aim हो। ऐसे छोटे आदेश में वैकल्पिक app launch या click की अनुमति नहीं। अनुरोध स्वीकार होना सफलता नहीं है। सभी भाषाई रूपों की पहचान या प्रत्यक्ष Classic/Live संचालन प्रमाणित नहीं है।
2. `main.js` में मूल संवाद, FaceLock, Emergency Stop epoch, अनुरोध रद्द करना और एक काम की सीमा। `computer-overlay.js` केवल संबंधित task के लिए दिखे HUD की सूचना स्वीकार करता है। एक बार की अनुमति 30 सेकंड के भीतर इस्तेमाल होनी चाहिए। उपयोगकर्ता को विंडो चुनने का वक्त मिलता है, फिर `esc_guard.py` के दोनों hook सक्रिय होना ज़रूरी है। पहले और बाद में प्रक्रिया, फ़ोकस, शीर्षक, स्क्रीन, लक्ष्य और वास्तविक पॉइंटर जाँचें। `target_guard.py` अस्पष्ट निर्देशांक रोकता है। फ़ोकस की अंतिम जाँच और Windows इनपुट के बीच का छोटा अंतर पूरी तरह हटाया नहीं जा सकता।
3. `runner.py` और वॉइस के `screen.py`/`hands.py` में task, step, समय और OS readback से निशान बनता है। वॉइस में अतिरिक्त run ID है। केवल एक स्क्रीन पर वॉइस के move और click के लिए geometry सत्यापन उपलब्ध है। बोलते समय move को छूट नहीं मिलती। पहले वाली स्क्रीन, लक्ष्य, ताज़ा फ़्रेम, अनुमति और क्लिक के बाद नतीजा जाँचने के नियम लागू हैं। UI-TARS के सीमा से बाहर नतीजे, दशमलव, string या boolean screenshot pixels अस्वीकार होते हैं।
4. `overlay_hud.py` में पहले से मौजूद click-through, non-activating परत पर गोल काला पॉइंटर और क्लिक पर ring हैं। उपयोगकर्ता का सामान्य movement इसे नहीं चलाता। निशान अधिकतम 1.3 सेकंड और ring लगभग 0.62 सेकंड रहती है। नया step, नया task, Stop, hide या अंत पर सफ़ाई। पुराने, दोहराए हुए और एक सेकंड से पुराने संकेत छोड़ें। HUD प्रक्रिया गिरने पर manager Stop माँगता है। Sidecar बंद हो तो बचे हुए निशान हटते हैं। सामान्य Windows cursor scheme अब बदली ही नहीं जाती। पुराने restore/retry के mock परीक्षण मौजूद हैं। अनुरोधित move के बाद माउस वहीं रहता है। परीक्षण अपनी स्थिति वापस रखता है और उपयोगकर्ता के takeover पर उसे नहीं खींचता।
5. S3, Gemini, Live सेटिंग, dependency, इंस्टॉल और वितरण अपरिवर्तित हैं। नया क्लिक कमांड नहीं है। इस जाँच में संदेश भेजना, भुगतान या मिटाना शामिल नहीं था। मौजूदा पुष्टि-आधारित सुविधाओं पर स्थायी रोक नहीं लगी।

## पहले के Phase 2 के प्रमाण और सीमाएँ

- [Windows जाँच](../output/phase2-final-window.log) में केवल `tests/s3_pointer_windows.py --own-button`। प्रोजेक्ट के computer-runtime Python से अपनी Win32 विंडो, अपना button, असली HUD process, armed guard, वास्तविक move, OS position, पारदर्शी और non-activating शैली, ठीक एक WM_COMMAND और बदला हुआ button label। Stop के बाद late event पर marker नहीं दिखा और शुरुआती माउस स्थिति वापस मिली। विंडो पहली बार फ़ोकस में न होने पर कोई क्लिक नहीं हुआ। छिपी स्टार्टअप विंडो के लिए आरंभिक show और HUD के असली process ID से मापन सुधारा। यह fixture सामान्य सूट में अपने आप इनपुट नहीं भेजता।
- [Node](../output/phase2-node2.log) में मैनुअल IPC, पुष्टि, access, cancel, सक्षम और बंद Classic, Stop, पुराने event और HUD failure नकली हैं। Python में नकली स्क्रीन, hook, पुराना restore retry, S3 worker तथा Gemini transport अलग जाँचे। `tests/s4_rehearsal.py` का नकली pointer क्लिक के बाद नया स्थान बताता है। S4 सक्रिय नहीं हुआ। स्क्रीन बदलने का नकली प्रमाण सफल click वाले test में अलग है।
- [पहले की जाँच](../output/phase2-final-verify.log) और वर्तमान गिनती [वर्क लॉग](../PROJECT_HANDOVER.md) में। Windows टेस्ट में सीधे runner और HUD चले। पूरे Electron संवाद से बाहरी ऐप, वास्तविक Classic/Live, भौतिक Esc, वास्तविक crash के बाद recovery, अलग-अलग DPI, कई मॉनिटर और मनुष्य द्वारा animation की दृश्य गुणवत्ता की पुष्टि बाकी है। अगला कदम मालिक की समीक्षा है। 

### अतिरिक्त स्थानीय जाँच

[Runner के चार अलग mock](../output/phase2-worker.log) में `Runner.handle` से वास्तविक worker thread चलाया। [स्क्रिप्ट](../output/phase2_runner_mock.py) ने OS इनपुट, फ़ोकस, hook और planner की जगह नकली ऑब्जेक्ट लगाए। लक्ष्य चुनते समय Stop, Esc callback और हाथ से इनपुट के callback पर 0 मूव और 0 क्लिक। अनुमति पर 1 मूव और 0 क्लिक। कोई मॉडल नहीं चला। ये चार मामले मुख्य Python suite की गिनती में नहीं हैं।

## मूल Phase 2 में बदली फ़ाइलें (दृश्य सुधार से पहले)

- `AI_HANDOVER/ADVANCED_COMPUTER_USE.md`
- `AI_HANDOVER/CODE_MAP.md`
- `AI_HANDOVER/export_review.py`
- `AI_HANDOVER/FULL_ARCHITECTURE_AND_FUNCTIONS.md`
- `AI_HANDOVER/PENDING_TESTS.md`
- `AI_HANDOVER/S3_DESKTOP_POINTER.md`
- `AI_HANDOVER/S3_GUIDE_MODE.md`
- `AI_HANDOVER/START_HERE.md`
- `AI_HANDOVER/UPDATE_MANAGER.md`
- `AI_HANDOVER/VERIFY.md`
- `AI_HANDOVER/VOICE_AND_COMPUTER_ENGINE.md`
- `installer/jasmine-320-pins.isi`
- `installer/UPDATE-GUIDE.md`
- `PROJECT_HANDOVER.md`
- `README.md`
- `resources/app.asar`
- `resources/jasmine-computer/esc_guard.py`
- `resources/jasmine-computer/overlay_hud.py`
- `resources/jasmine-computer/runner.py`
- `resources/jasmine-computer/target_guard.py`
- `resources/jasmine-voice/jasmine_voice/agent.py`
- `resources/jasmine-voice/jasmine_voice/hands.py`
- `resources/jasmine-voice/jasmine_voice/screen.py`
- `source/electron/main.js`
- `source/electron/services/computer-manager.js`
- `source/electron/services/computer-overlay.js`
- `source/electron/services/voice-beta-manager.js`
- `tests/advanced-computer.test.cjs`
- `tests/advanced_computer_test.py`
- `tests/quality_screen_test.py`
- `tests/s3_cursor_test.py`
- `tests/s3_pointer_windows.py`
- `tests/s4_rehearsal.py`

`resources/app.asar` और स्थानीय bytecode पुनर्निर्मित हैं। पुरानी प्रति `Previous-Updates/v3.20.0-s3-phase2-before-94559c26/` में है। `output/phase2-*` में स्थानीय जाँच के लॉग हैं। [समीक्षा ZIP](Jasmine-3.20.0-S3-Pointer-Phase2-AI-Review.zip) में चुनिंदा फ़ाइलें हैं। ऐप और निजी डेटा शामिल नहीं हैं।
