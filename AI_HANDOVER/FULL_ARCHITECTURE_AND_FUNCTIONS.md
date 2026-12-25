# Jasmine AI v3.20.0 — Complete Folder, File & Function Architecture Map

**25 दिसंबर · Work25 · सत्यापित शॉर्टकट** · Project Test v3.20.0 `7063ef06`। [मुख्य शॉर्टकट](../Open%20Jasmine%20AI%20-%20Project%20Test.lnk) → output/Work25। Installed v3.20.0 `05ba060a` अलग है। [लाइव स्थिति](../PROJECT_HANDOVER.md)।

Smart Guide में title/name/owner का मौजूदा pipe ही है। Electron केवल child के लिए JASMINE_GUIDE_STYLE तय करता है। Python का guide_art सत्यापित target पर सीमित चित्र बनाता है। कोई नया IPC, action या service नहीं।

पहले की रिपोर्टें और संबंधित विवरण नीचे हैं।

**22 दिसंबर · [Stop22 सुरक्षा जाँच](S3_DESKTOP_POINTER.md#stop22-safety)** · Verify 6/6 exit 0, Node 431/431, Python 173/173, privacy 420, packed UI 6,000 और Setup 4,648/24 पास। हार्डवेयर की पुष्टि तक बाहरी क्लिक का विस्तार रोकें। EscGuard → task stop, hands._release और runner._release_button की सीमाएँ रिपोर्ट में हैं।

पहले के चरण नीचे हैं।

**22 दिसंबर · [Action22 · S3 और पुष्टि](PROJECT_HANDOVER.md) · 6/6 पास** · [नया Project Test](../output/Action22/Open%20Jasmine%20AI%20-%20Project%20Test.lnk) · v3.20.0। बाहरी Python बदली है। केवल ASAR hash देखकर Guide22 और Action22 को एक न मानें। सामान्य S3 का _loop अलग है। ButtonProof और _confirmed_button_step केवल अनुमोदित एक-बटन fixture में जुड़ते हैं।

पहले के चरणों का रिकॉर्ड नीचे है।

**22 दिसंबर · [Guide22 · नया Stage 1](PROJECT_HANDOVER.md)** · `output/Guide22` में v3.20.0 `339cbc6c` की स्वचालित जाँच 6/6 पास। वास्तविक Voice और Windows ऐप की जाँच बाकी है। पुराने Project Test और Installed Desktop में बदलाव नहीं हुआ। नीचे पहले की जाँचों का रिकॉर्ड है।

**21 दिसंबर · [P0 source और mock जाँच](S3_GUIDE_MODE.md)** · Guide के लिए Text और Classic में chat-context-helpers.js तथा Python में target_guard.py लागू हैं। पुरानी अलग Stage 1 कॉपी में यह बदलाव शामिल नहीं है।

[Windows Guide · Text और Live/Voice](S3_GUIDE_MODE.md) · अलग Project Test `cbe81be8`। उस चरण का मुख्य शॉर्टकट `72bb677e` और Installed Desktop `963680b0` था। बोलें “सिर्फ देखो Calculator में Eight”। नई कॉपी का रास्ता `output/LiveGuide-Project-Test` है। कोई voice-direct click नहीं। असली माइक और Calculator पर दोबारा जाँच बाकी है।

**21 दिसंबर 2026 · Phase 3 · रिलीज़ 18** — Project Test v3.20.0 `72bb677e`। Installed Desktop v3.15.0 `963680b0`। MATCH=False अपेक्षित। संयुक्त Desktop अपडेट बाद में अलग अनुमति पर।

[S3 कर्सर और Guide Mode](S3_GUIDE_MODE.md) · Jasmine का आंतरिक Guide renderer का संकेत है। बाहरी Guide अलग स्थानीय Python प्रक्रिया में UIA और Win32 से दो बार लक्ष्य मिलाता है और click-through परत बनाता है। S3 के task और step वाले move और click संदेश स्थानीय HUD में रहते हैं। Text की मैनुअल पुष्टि main process से एक निश्चित मूव देती है। Classic में Desk और समर्थित Live में AgentBrain अपना अलग वॉइस मार्ग रखते हैं। वे Guide और चैट dispatcher से अलग हैं।

[#41 Agent S3](ADVANCED_COMPUTER_USE.md) · Desktop manager → कार्य ID वाला HUD और Python sidecar → हर reset पर मौजूदा Worker में स्थानीय जाँच → अनुमत ACI विधि → ज़रूरत पर Gemini या OCR → अंतिम GUI जाँच और दृश्य पुष्टि। Stop से प्रगति रुकती है। पहले भेजी OS कॉल वापस नहीं ली जा सकती।

[S4 से प्रेरित ऑफलाइन तुलना](ADVANCED_COMPUTER_USE.md#offline-rehearsal) · केवल अलग test process में synthetic screen → mock HTTP → S3 Worker → मौजूदा सत्यापन → नकली इनपुट → अंतिम स्थिति की स्वतंत्र जाँच। उत्पादन में कोई नया IPC, मॉडल, native input या storage नहीं जुड़ा।

[S3 पंक्ति चयन](ADVANCED_COMPUTER_USE.md#s3-row-selection-check) · हर S3 काम में अस्थायी RowProof → क्लिक से पहले Windows UIA में सतह और नाम → एक कार्रवाई → पंक्ति की पहचान और SelectionItem की पुष्टि → दृश्य व मॉडल पुष्टि → अंतिम दोबारा जाँच। कोई नया IPC, मॉडल, डेटा संग्रह या installer नहीं।

[S3 कीबोर्ड फ़ोकस](ADVANCED_COMPUTER_USE.md#s3-keyboard-focus) · चुनी पंक्ति पर कीबोर्ड कार्रवाई से पहले फ़ोकस और नाम मिलाते हैं। हर अगले 12 अक्षरों से पहले फिर जाँच होती है।

[S3 की Windows जाँच](ADVANCED_COMPUTER_USE.md#s3-windows-device-check) · ऑप्ट-इन Win32 टेस्ट → EscGuard → टेस्ट संकेत → अलग Electron host → ComputerManager और ComputerOverlay। नकली sidecar, कोई वास्तविक डेस्कटॉप इनपुट नहीं भेजता।

[#33 Offline Voice Commands और #29 Personal Voice Dictionary](OFFLINE_VOICE_COMMANDS.md) · चैट में **+ → Local AI → ऑफलाइन वॉइस**। पहचाने शब्द पढ़कर चलाएँ। माइक या आवाज़ उपलब्ध न हो तो टेक्स्ट इस्तेमाल करें।

`source/dist/offline-voice.js` और `local-ai.js` → `preload.js` का `local-voice:request` → `main.js` की सक्रिय चैट, लॉक, लॉगिन और मुख्य विंडो की जाँच → `services/offline-voice.js`। अलग प्रक्रिया में `offline-asr.py` हिंदी में Silero VAD और स्थानीय Whisper small, base या tiny, अंग्रेज़ी में tiny और `speak` के लिए वैकल्पिक Piper Pratham चलाता है। Windows की उपलब्ध स्थानीय आवाज़ पहले चुनी जाती है। `voice-dictionary-v1.bin` प्रोफ़ाइल के भीतर safeStorage से सुरक्षित है। `local-ai:stop` से पैनल बंद होता है। मौजूदा Voice Beta, Classic Voice और मोबाइल का रूट नहीं बदला।

[#54 Local AI Mode](LOCAL_AI_MODE.md) · चैट में **+ → Local AI** खोलें। निजी टेक्स्ट इसी पैनल में लिखें। सामान्य चैट की मॉडल पसंद बनी रहती है।

`source/dist/local-ai.js` और CSS → `preload.js` का `local-ai:request` → `main.js` के लॉक, चैट और फ़्रेम गार्ड → `services/local-ai.js`। स्थानीय Ollama के लिए निश्चित loopback, मॉडल पहचान और RAM जाँच। योजना और टूल ड्राफ़्ट सीधे स्थानीय हैं।

[#46 Automation Recorder](AUTOMATION_RECORDER.md) · चैट में **+ → Task Planner → Recorder**। Jasmine की पढ़ने की सेटिंग या समर्थित Windows विंडो का लेआउट रिकॉर्ड करें। सूची जाँचकर सेव करें और एक-एक चरण की पुष्टि करें।

`source/dist/automation-recorder.js` और CSS → `preload.js` में `computer:recorder` → `main.js` का मुख्य फ़्रेम, लॉगिन व FaceLock → `source/electron/services/automation-recorder.js`। चैट के हिसाब से सुरक्षित रिकॉर्डिंग। `recorder-window.ps1` चुनी विंडो का आकार और स्थिति जाँचता है। `computer-manager.js` में Stop सत्र रोकता है। दायरा और सीमाएँ ऊपर की गाइड में हैं।

[#15 Task Recovery और #45 Visual Workflow Builder](TASK_RECOVERY_AND_VISUAL_WORKFLOW_BUILDER.md) · चैट चुनें → **+ → Task Planner → Workflow Builder**। अधूरे चरण पर पहले नतीजा जाँचें।

`dist/task-planner-ui.js` → `workflow-builder.js` और `workflow-builder.css` → `preload.js` के `organization:workflow` → `main.js` में मुख्य विंडो, लॉगिन व FaceLock → `electron/services/workflow-state.js`। सक्रिय चैट के लिए एन्क्रिप्टेड फ़ाइल रखता है। एक ही क्रमांक या पुराने रन की दोबारा पुष्टि खारिज होती है। परीक्षण `tests/workflow-state.test.cjs`, `workflow_ui.py` और `reopen_ui.py` में हैं।

[#24 Smart Task Planner और #25 Answer Verification](SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md) · Chat में **+ → Task Planner**। बिना API के स्थानीय `/plan` और `/verify`।

`source/dist/task-planner.js` में plan, compare, matchSource, verifyFact। `task-planner-ui.js` में स्थानीय संवाद, चयन, मिलान और सफ़ाई। `index.html` और `chat-workspace.js/.css` में मेन्यू और स्टाइल। `source/electron/services/desktop-text-chat.js` में localOnly कमांड। `computer-manager.js` और `computer-overlay.js` में योजना और फ़ाइल प्रमाण की अलग जाँच। `resources/jasmine-voice/jasmine_voice/task_plan.py` में Review और planning_note, `work.py` में Write के परिणाम, `agent_service.py` में निर्देश। IPC, FaceLock और schema अपरिवर्तित।

**पिछली रिलीज़ · #41** — v3.15.0 Stage 2 पूरा। [v3.15.0 का मिलान](../output/315-desktop-match.log) · 46/46 पैच फ़ाइलें और [सामान्य smoke 3/3](../output/project-smoke-20261220-181609-2092/REPORT.md)। #41 के लिए दोबारा पैच न लगाएँ।

[#41 Advanced Computer Use](ADVANCED_COMPUTER_USE.md) में विंडो, Explorer का चयन, माउस, Esc और अधूरे परिणाम की जाँच है।

`source/electron/services/{computer-manager,computer-overlay,voice-beta-manager}.js` परिणाम और Stop संभालते हैं। `resources/jasmine-computer/{runner,esc_guard,target_guard,overlay_hud}.py` और `resources/jasmine-voice/jasmine_voice/{hands,screen,config}.py` बाहरी फ़ाइलें हैं। `target_guard.identity` से स्थानीय लक्ष्य मिलता है। `ComputerAgent._loop` अधूरे कदम पर रुकता है। `ScreenTools._guard` व `Hands.verify_target` अंतिम इनपुट की जगह मिलाते हैं। [टेस्ट](VERIFY.md) में नकली घटनाएँ प्रयोग करें।

**पिछला मिलान** · **20 दिसंबर 2026 · इंटरफ़ेस 2F · v3.14.0** — Project Test और Installed Desktop दोनों पर `661c5230`। MATCH=True। मालिक की अनुमति से Stage 2 पूरा।

[2F](INTERFACE_AUDIT_AND_PLAN.md) में `source/dist/assets/index-DvzbtQSu.js` का `BBe` स्थानीय और parent input को साथ बदलता है। टाइपिंग के लिए पुराने transition को दोबारा न लगाएँ। उसी bundle की visible messages सूची और `historyCards` का उपयोग दोबारा होता है। `chat-workspace.js` में `MessageActionBar` अपने संदेश की स्थिति पढ़ता है। `PhotoPreview` composer और conversation में एक ही native dialog है। `chat-workspace.css` में लम्बे नाम व focus। `source/electron/services/desktop-presence.js` में `_overlayPosition` उपलब्ध work area और `_syncOverlay` lock फिर जाँचते हैं। [4 बदली फ़ाइलें](../output/ui2f-hashes-final.log) · [टेस्ट](VERIFY.md)।

[2E](INTERFACE_AUDIT_AND_PLAN.md) में `source/dist/assets/index-DvzbtQSu.js` के `draftChatRef` से चैट बदलने पर खाली composer पहले सहेजा हुआ text पढ़ता है। सामान्य editing और clear बाद के बदलाव हैं। `sidebar.js` में `lastVisiblePreview`, `sidebar.css` में drawer, `chat-workspace.js` में `useHistoryExit` और `chat-workspace.css` में History और Logs हैं। `source/electron/login.html` और `services` के दस पैनल छोटे आकार में भी चलने चाहिए। `tests/auxiliary_ui.py`, `tests/reopen_ui.py` और `tests/interface_ui.py` Verify के चरण 5 में हैं। `tests/long_history_ui.py --packed --mixed` अलग चलाएँ। [फ़ाइल सूची](../output/ui2e-compare-final.log)

[2D](INTERFACE_AUDIT_AND_PLAN.md) में `source/dist/chat-workspace.js` के `historyRows` से 240 से ज़्यादा संदेशों पर 24-24 के समूह बनते हैं। `chat-workspace.css` में `.jhistory-block` Chromium को स्क्रीन से बाहर का लेआउट टालने देता है। `readingAnchor`, `align` पहली दिख रही पंक्ति और छलाँग की जगह सँभालते हैं। `floatingProps` और `placeFloating` मेन्यू को दृश्य सीमा में रखते हैं। `useVisualDraft` का एक अस्थायी मान सामान्य व फ़ुलस्क्रीन दृश्य में साझा है। चैट बदलने या लॉक संकेत पर साफ़ होता है। `visualProps` और `promptVisual` कीबोर्ड व फ़ोकस सँभालते हैं। `assets/index-DvzbtQSu.js` में React नियंत्रण और `sidebar.js` में Ctrl+K का दायरा जुड़ा है। `tests/interface_ui.py` का `check_secondary_panels` व `tests/long_history_ui.py` इन्हें जाँचते हैं। मॉडल, माइक्रोफ़ोन और OS presence के मूल क्रियापथ यथावत।

[2C](INTERFACE_AUDIT_AND_PLAN.md) में `source/dist/chat-workspace.js` के `panelProps`, `panelRefs` और `PanelHint` को `assets/index-DvzbtQSu.js` में मौजूदा पैनलों से जोड़ा है। CSS उसी फ़ोल्डर में `chat-workspace.css` है। `sidebar.js` में Ctrl+K का दायरा सीमित है। `ReadingTools` पूरे नक्शे में खोज कर 60 पंक्तियाँ दिखाता है। 240 से अधिक संदेशों में `jlong-history` स्क्रीन से बाहर का लेआउट टालता है। `chat-context-helpers.js` व `formatShortTime` में Intl फ़ॉर्मैटर पुनः इस्तेमाल होते हैं। `useMessageResponder` चैट बदलते समय पुरानी प्रतिक्रिया रोकता है। `tests/interface_ui.py` में `check_panels`, `tests/chat-workspace.test.cjs` में callback जाँच, `tests/long_history_ui.py --packed` में अलग बड़े इतिहास का माप। IPC, मॉडल, चैट रिकॉर्ड और अनुमति नहीं बदले।

[इंटरफ़ेस 2B](INTERFACE_AUDIT_AND_PLAN.md) में `source/dist/chat-workspace.js` के `ReadingTools`, `answerMap`, `readingStyle`, `ReplyIdentity` और `MessageActionBar` हैं। `chat-workspace.css` में responsive Modern/Classic। `assets/index-DvzbtQSu.js` चैट की आईडी, नाम और लॉक संकेत जोड़ता है। `source/electron/services/desktop-text-chat.js` में `collectGrounding` खोज का संकेत लौटाता है। `tests/interface_ui.py` और `tests/chat-workspace.test.cjs` व्यवहार जाँचते हैं।

**Project Test · Interface Stability** — [चयन का प्रवाह](INTERFACE_AUDIT_AND_PLAN.md)। Gemini का सक्रिय खाता, मॉडल और स्तर बदलने पर main में बढ़ता revision, और खाता बदलने पर अलग accountRevision। renderer को सिर्फ क्रमांक दिए जाते हैं। वास्तविक मॉडल और स्तर का मिलान भी होता है। Settings और Chat सामान्य Gemini खाते पर एक store पढ़ते हैं। पुराने Voice-only खाते का रास्ता अलग है। कोई नया IPC, storage schema या प्रदाता नहीं है।

**मैनुअल Gemini · v3.14.0 Project Test और Installed Desktop** — [व्यवहार](INTERFACE_AUDIT_AND_PLAN.md) · [फ़ाइलें](CODE_MAP.md) · [बजट](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md)

1. Chat View और AI Hub का एक composer → मौजूदा IPC → मुख्य प्रक्रिया में स्थानीय सूची या Gemini ListModels। key के अनुसार session cache रहता है। Custom और saved ID मिलती हैं। Settings का Python फ़िल्टर अलग है।
2. मॉडल और स्तर की बचत की पुष्टि → Send → `chat:send-text` में `manual` और `verifySelection` → ऑनलाइन अनुरोध से पहले चयन, Privacy Shield, अनुमति और बजट जाँच → एक मॉडल, एक स्तर, एक key और वही Web विकल्प → stream और उपलब्ध usage। शीर्षक स्थानीय बनता है। preload allowlist में बदलाव नहीं।
3. अन्य कंपनी और My PC के टैब अभी केवल जानकारी देते हैं। [मूल प्रस्ताव](../output/Jasmine-Model-Plan.md) में भविष्य के provider और पूर्ण offline mode की शर्तें हैं।

[Chat View और AI Hub](INTERFACE_AUDIT_AND_PLAN.md) साझा message renderer का इस्तेमाल करते हैं। दिखने वाले response steps पहले आते हैं। उनके अभाव में text/content का प्रयोग होता है। Copy, Read, sidebar, export और context उसी पाठ को लेते हैं। मिश्रित उत्तर में स्पष्ट सूचियाँ पंक्ति के अनुसार बदलती हैं। निष्कर्ष को अलग पैराग्राफ़ मिलता है। Model और Attachment मेनू पूरे नियंत्रण से फ़ोकस निकलने पर बंद होते हैं। मूल संग्रह और schema नहीं बदले। `panelWidths` उपलब्ध जगह पर प्रभावी चौड़ाई देता है। `ResizeObserver` अंत अथवा पढ़े जा रहे block का स्थान रखता है और unmount पर हटता है।

[v3.14.0 स्थिरता सुधार](AUDIT_FIXES.md#stability-20261219) · पैकेज digest से नमूना नतीजा, activation से Voice अनुमति और revision से लंबित काम जाँचें। `photoRegistryReady` मौजूदा प्रीसेट के प्रबंधन के लिए है। `photoReady` के लिए runtime और सभी नाम सूचियाँ भी सही होनी चाहिए। `registryIssue` होने पर अधूरी जानकारी से नया टूल न जोड़ें।

[18 दिसंबर के सुधार](../PROJECT_HANDOVER.md#integration-fixes-20261218) · `tests/workspace-integration.test.cjs` में Desktop edits से chat-store तक, नाम, stream रुकना, search fallback, फ़ाइल सीमाएँ, Voice settings, Windows test launcher और WorldFeed 429 की जाँच है।

यह दस्तावेज़ मालिक (Owner) और किसी भी नए AI — दोनों के लिए बनाया गया है, ताकि 2 मिनट में साफ़ समझ आ सके कि **प्रोजेक्ट में कौन-सा फ़ोल्डर/फ़ाइल कहाँ है, हर Function क्या काम करता है, किस फ़ाइल को छूना सुरक्षित है, और अपडेट कैसे होता है।**

---

### चैट, कॉल और बैकअप के मुख्य रास्ते

[J01–J36 व Deep Audit Pass 2 सुधारों का विवरण](AUDIT_FIXES.md), [बाकी जाँच](PENDING_TESTS.md) और [जाँच प्रक्रिया](VERIFY.md) साथ पढ़ें।

- `MobileBridge._selectWorkspace` चयन का क्रम रखता है। `_phoneHistory` चुनी चैट और उसका शीर्षक एक ही सूची से पढ़ता है। `saveDesktopChats` ताज़ी सूची मिलाता है और `renameDesktopChat` चैट रीनेम को `_queueChatWrite` से सीरियलाइज़ करता है। `selection.remove` उपयोगकर्ता का स्पष्ट हटाने का अनुरोध है।
- `organization.js` में `projectContext`, `fileStatus` और async `attachFiles` प्रोजेक्ट निर्देश, फ़ाइल जानकारी और कॉपी संभालते हैं। `snapshot` व `restore` के लिए इंडेक्स के साथ संबंधित एन्क्रिप्टेड हिस्से रखें। प्रोजेक्ट का `schemaVersion: 1` यथावत है। `sidebar.js` में `projectModalEl` `<aside className="jbox">` के बाहर रेंडर होता है (`useState` slots `0..11` सुरक्षित)।
- `cancelLiveMobileTurn`, `_finish_mobile` और `_MobileOutputGate` में उत्तर की ID मिलती है। वॉइस सत्र बंद होने या स्क्रीन लॉक पर `AwarenessManager` लाइव कैप्चर अमान्य करता है। `ears.py`, `tts_gemini.py`, `gemini_relay.py`, `web-search.js` व `mobile-bridge.js` सभी में primary → backup Gemini key failover सक्रिय है। `win_tools.py`/`hands.py`/`runner.py` संवेदनशील पासवर्ड-मैनेजर व सुरक्षा प्रक्रियाओं पर टाइपिंग/कैप्चर रोकते हैं।
- `installer/jasmine-320-pins.isi` CLI और IDE का साझा आधार है। `patch-transaction.cjs` बदली फ़ाइलों की सूची और वापसी रखता है और `apply-local-patch.mjs` पैच के बाद पुरानी Python `__pycache__` साफ़ करता है। `backup-profile.ps1` निजी ZIP जाँचता है और `check-backup.py` केवल अलग निकाली गई डेटाबेस कॉपी पढ़ता है।

## 1. Complete Top-Level Folder Map (प्रोजेक्ट का पूरा नक्शा)

| Folder / File | Purpose (क्या काम है?) | Status / Safety Rule |
|---|---|---|
| `source/` | **मुख्य Desktop + UI + Mobile PWA का सोर्स कोड** (`electron/`, `dist/`, `package.json`, `node_modules/`). हर कोड बदलाव यहीं होता है। | **Active Source** — यहीं एडिट करें |
| `resources/` | **Compiled Runtime & Python Engines** (`app.asar`, `app.asar.unpacked/`, `jasmine-voice/`, `jasmine-computer/`, `voice-runtime/`, `computer-runtime/`, `python-runtime/`, `python-embedded/`, `wake_word_bg.py`, `public/`, `mobile/`). | **Critical Runtime** — `app.asar` हाथ से न बदलें; Python कोड `jasmine-voice/` व `jasmine-computer/` में एडिट करें |
| `tests/` | **Automated Test Suite** (Node `*.test.cjs` + Python `*_test.py` + Playwright `documents_ui.py` & `mobile_notices_ui.py` + `phase7-soak.cjs`). | **[Test results](../PROJECT_HANDOVER.md)** |
| `remote/` | **Cloudflare Worker Relay** (`jasmine-remote/worker.mjs`, `wrangler.jsonc`, `local-verifier.html`, `phone-approval.test.cjs`, `worker.test.mjs`). 4G/5G पर Phone PWA को Laptop से जोड़ता है। | **Active Mobile Relay** |
| `mobile/` | **Dedicated Mobile Hub** (`README.md`, `MOBILE_ARCHITECTURE_AND_API.md`, `Start-Jasmine-Remote.cmd`). पूरा Mobile PWA + Cloudflare गाइड। | **Active Mobile Docs & Launcher** |
| `AI_HANDOVER/` | **AI Onboarding, Roadmap & Verification Docs** (`START_HERE.md`, `FULL_ARCHITECTURE_AND_FUNCTIONS.md`, `CODE_MAP.md`, `VERIFY.md`, `DOCUMENT_TOOLS.md`, `ROADMAP/` (`v3.3.0`→`v3.32.0` master plan), `export_review.py`). | **Keep Updated** (`ROADMAP/` की 4 मूल प्लान फ़ाइलें न बदलें) |
| `installer/` | **Build, Patch & Inno Setup Scripts** (`rebuild-shortcut.cjs`, `start-project.cjs`, `publish-update.mjs`, `apply-local-patch.mjs`, `build-full-320.cjs`, `create-delta.mjs`, `protected-upgrade.cjs`, `bundle-320/`, `prepared/`, `*.iss`, `test-full-320.cjs`, `incremental.test.mjs`). | **Critical Build/Test** — `bundle-320/` और `prepared/` tests के लिए ज़रूरी हैं |
| `releases/` | Local patch ZIP feed और `latest.json`। | Stage 1 में feed नहीं बदलें। [वर्तमान स्थिति](../PROJECT_HANDOVER.md) |
| `protected-upgrades/` | `3.1.27 -> 3.1.28` protected upgrade fixture (`protected-upgrade.cjs` व `first-upgrade.test.cjs` द्वारा इस्तेमाल)। | **Keep for Tests** |
| `Optional-Tools/` | `cloudflared-windows-amd64.msi`, `Connect-Jasmine-Tunnel.cmd`, `launch.bat`. | Helper Tools |
| `Previous-Updates/` | **Recovery & Backups:** `Recovery/Installed-3.1.29` (रोलबैक कॉपी), `Recovery/private-profile-before-320.zip` (निजी डेटा), `Recovery/Jasmine-320-Recovery/*.dpapi`, `Legacy-Android-Signing/` (keystore), `Shortcut-before-320/`, `Shortcut-builds/`. | **PRIVATE — कभी Git/ZIP में न डालें!** केवल पुराने temp टेस्ट फ़ोल्डर व अतिरिक्त `Shortcut-builds` snapshots अनुमति लेकर साफ़ करें |
| `locales/` & root `*.dll`/`*.pak`/`Jasmine AI.exe` | Electron Desktop binary & Chromium runtime files. | **Critical Runtime — नाम/जगह न बदलें** |
| **User Profile (बाहर, PC पर)** | `%APPDATA%\jasmine_ai\` (`chats.json`, `chat-organization.json`, `project-files/`, `voice_beta.json`, `memory/`, `logs/voice-beta.log`, `awareness/awareness.log`). | **Live User Data — कभी delete न करें** |
| **Installed Desktop App** | `%LOCALAPPDATA%\Programs\Jasmine AI\` (रोज़ाना चलने वाला app). | **Stage 2 Only** — पहले Project Test में जाँच के बाद ही अपडेट करें |

---

## 2. Two-Stage Update & Build Lifecycle (अपडेट कैसे काम करता है?)

```
[Code Edit in source/ or resources/jasmine-voice/]
                     │
                     ▼
     STAGE 1: Project Test Copy ONLY
     1) Run automated tests (Node + Python + export_review.py)
     2) Run: .\Rebuild-Project-Test-App.bat
        -> Packs source/ -> resources/app.asar + Python bytecode
        -> Updates Open Jasmine AI - Project Test.lnk
        -> Installed Desktop App stays 100% UNTOUCHED!
     3) Run Verify-All-Tests.cmd --quiet including the packaged plugin panel
     4) Quit tray app -> Open "Open Jasmine AI - Project Test.lnk" -> Test Live!
                     │
        [Only after Owner approves test!]
                     ▼
     STAGE 2: Installed Desktop Copy Update
     1) Run: node installer/publish-update.mjs --no-bump --skip-asar --skip-apk
     2) Run: node installer/apply-local-patch.mjs
        -> Syncs resources/app.asar + jasmine-voice/ + wake_word_bg.py + public/
           to %LOCALAPPDATA%\Programs\Jasmine AI\resources\
     3) Verify identical SHA-256 on both app.asar & edited Python files
     4) Update PROJECT_HANDOVER.md
```

---

## 3. Detailed Module & Function Reference (कौन-सी फ़ाइल और Function क्या करती है?)

### A. Electron Main Process, Startup & IPC Security
| File | Key Functions / Responsibilities |
|---|---|
| `main.js` (root) | Thin shim — loads `source/electron/main.js`. |
| `source/electron/main.js` | Single-instance lock, BrowserWindow creation, System Tray menu (`Screen Control`, `Live Screen Watch`, `Quit`), central IPC Origin + **FaceLock guard** (`ALLOWED_WHILE_LOCKED`), wires all services (`chatStore`, `organization`, `flow-main`, `voiceBetaManager`, `mobileBridge`, `awarenessManager`, `computerManager`, `faceLockManager`, `memoryService`, `fileMemoryService`, `reminderService`, `localUpdater`). |
| `source/electron/preload.js` | `contextBridge` (`window.electronAPI`) की **`INVOKE_CHANNELS` allowlist** में 278 नाम हैं। इनमें `organization:selection`, `organization:merge-chats` और `chat:{get-models,set-model,set-thinking,send-text,abort-text,auto-title}` शामिल हैं। नए चैनल के लिए allowlist, main-process handler और FaceLock guard साथ जाँचें। |
| `source/electron/login-preload.js` | Separate minimal preload for `desktop-google-auth:*` login window (`7` channels). |
| `source/electron/main/bootstrap/jasmine-bootstrap.js` | Initial app/profile setup helpers. |
| `source/electron/main/shared/paths.js` | Central paths resolver (`getChatsPath()`, `getSecretKeyPath()`, `getNotesPath()`, `getTasksPath()`, etc.). |
| `source/electron/main/shared/safe-send.js` | Safe IPC `webContents.send` wrapper preventing destroyed-window crashes. |
| `source/electron/main/ipc/*.js` | Modular IPC handlers: `awareness-handlers.js`, `computer-handlers.js`, `facelock-handlers.js`, `file-memory-handlers.js`, `memory-handlers.js`, `onboarding-handlers.js`, `skills-handlers.js`, `system-handlers.js` (`pick-and-read-files`, `clipboard-*`, system info), `tutorial-handlers.js`, `voice-beta-handlers.js`, `weather-handlers.js`, `whatsapp-handlers.js`, `world-feed-handlers.js`. |

### B. Desktop Renderer UI (`source/dist/`)
> **Important Note:** Main React app (`source/dist/assets/index-DvzbtQSu.js` + `index-BM8KtrZz.css`) pre-bundled है (original `.tsx` सोर्स इस फ़ोल्डर में नहीं हैं)। सभी नए/कस्टम UI फीचर साफ़ unminified मॉड्यूल्स में लिखे जाते हैं और `index.html` से लोड होते हैं।

| File | Key Functions / Responsibilities |
|---|---|
| `source/dist/index.html` | Loads `sidebar.css`, `sidebar.js`, `switch.js`, `quick-replies.js`, `local-recovery.js`, `document-commands.js`, and React bundle `assets/index-DvzbtQSu.js`. |
| `source/dist/sidebar.js` & `sidebar.css` | **Left Sidebar (`Chats` \| `Projects` \| `World`)** (`window.jasminePanel`): relative date/time (`Today`, `Yesterday`, `Previous 7/30 Days`, `Older`), midnight/visibilitychange regrouping, ISO-safe sorting, 1-line last-message previews (`.jpreview`), inline **Rename**, 2-step **Delete**, **Pin/Archive/Move-to-Project** dark popover, debounced **full-text message search** (5,000-chat virtualized `Page`/`Chunk`, `Ctrl+K` surfaces archived matches with `Archived` badge + 1-click `Restore`), duplicate empty `"New Chat"` & unsaved draft filtering, **Project Workspace Modal** (Color Picker, Description, Custom Instructions, Reference Files), sleek dark scrollbar. **⚠️ Safety Rule:** `useState` slots `0..11` का क्रम कभी न बदलें (`tests/phase4-existing.test.cjs` इन्हें सीधे verify करता है)। |
| `source/dist/chat-workspace.js` & `chat-workspace.css` | ChatGPT/Gemini Desktop Workspace controller & UI (`window.JasmineChatWorkspace`): `💬 Chat View` ↔ `✦ AI Hub` toggle, silent streaming text chat, `■ Stop` button, quick Gemini model switcher, per-message Copy/Edit/Regenerate/Read Aloud actions, smart auto-title, and empty starter screen. |
| `source/dist/chat-context-helpers.js` | Pure client/Node module (`window.JasmineChatContext`) powering Section 5 **“हम कहाँ रुके थे?”** (`buildWhereWeLeftOff`, `jumpToMessage` via `data-jasmine-msg-id`) and **“भेजने से पहले संदर्भ दिखाएँ”** (`buildPreSendContext`, `classifyProjectFile`), strictly FaceLock-hidden (`AI_HANDOVER/CHAT_CONTINUITY_FEATURES.md`). |
| `source/dist/switch.js` | `JasmineChatFlow.coordinator` & `useSwitch`: safe chat switching with draft preservation, busy/lock holds, voice stop/reconnect retry, and stale-selection guards. |
| `source/dist/quick-replies.js` & `local-recovery.js` | Offline local composer answers (`JasmineLocal.compose`) & microphone recovery (`watchMic`). |
| `source/dist/document-commands.js` | Hindi/Hinglish/English voice command parser (`parse`) for Document Tools (`crop`, `rotate`, `passport size`, `50 kb`, `PDF`, etc.). |
| `source/dist/assets/index-DvzbtQSu.js` | Main bundled React app: Top Navbar (`SSe`), Left wrapper (`UTe` + `LTe` World tab `ETe`/`QTe`/`G7e`/`P7e`), Center Hub (`Bje` — Hologram, `START AI`, `MEMORY/SKILLS/CHARACTER/SETTING`, `VISUAL HUB`), Right Chat/Notes/Logs panel (`Fze`/`vze`/`LBe`/`HBe`/`BBe`), Awareness engine (`TFe`). |

### C. Chats, Projects & Organization Persistence
| File | Key Functions / Responsibilities |
|---|---|
| `source/electron/services/actions/` | `#20 Emergency Stop` (`emergency-stop.js`: `stopEpoch` कतार गेट + सभी लेन एक साथ रोकना), `#16 Action History` (`action-history.js`: सैनिटाइज़्ड स्थानीय रिकॉर्ड — `alreadySent` बनाम `cancelled`), व isolated Tray window (`panel-*`)। |
| `source/electron/services/preview/` | `#51 Preview Mode` (`preview-service.js`: बदलने वाली फ़ाइलें, गंतव्य, असर व अपरिवर्तनीय चेतावनी), `#17 Universal Undo` (`undo-service.js`: केवल पलटने योग्य बदलावों पर hash-verified Undo, बाद के एडिट की सुरक्षा), Studio/Documents एकीकरण व isolated Tray window (`panel-*`)। |
| `source/electron/services/sandbox/` | `#18 Sandbox / Test Mode` (`isolated-runner.js` + `sandbox-worker.cjs`: अलग चाइल्ड प्रोसेस, शून्य env/keys, बंद नेटवर्क, अस्थायी सिंथेटिक फ़ोल्डर, हार्ड टाइमआउट), `#10 Automatic Testing` (`auto-tester.js`: सख्त fail-closed install gate) व isolated Tray window (`panel-*`)। |
| `source/electron/services/api-cost.js` | [API Cost Manager और Smart Model Router](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) · `CostManager.snapshot/save/reserve` reads and updates a shared SQLite daily ledger. `rendererRequest` guards renderer Gemini POST and WebSocket starts. `routeChat` in `gemini-models.js` selects a lower estimate only on opt-in. Voice and Computer use the same SQLite trigger through `JASMINE_COST_DB`. |
| `source/electron/services/plugins/tool-health.js` | [Tool Dependency Manager और Tool Health Monitor](TOOL_DEPENDENCIES_AND_HEALTH.md) · Separate short-lived contexts for trusted text functions, pinned Python and Pillow checks, per-preset sandbox probes, Voice filtering and isolated failures. |
| `source/electron/services/plugins/tool-updates.js` | [Tool Update Assistant और Smart Rollback](TOOL_UPDATES_AND_SMART_ROLLBACK.md) · Host-defined upgrades, sandbox evidence and old/new comparison. The registry keeps the original tool, verifies the selected version and revokes stale handles. Rollback changes only plugin state. |
| `source/electron/services/plugins/photo-builder.js` | [AI Tool Builder](AI_TOOL_BUILDER.md) · `photoPackage` generates a plan and cases. The sandbox evaluates byte counts. `photo-codec.js` passes image bytes to the trusted `jasmine_voice/photo_batch.py` worker. Desktop selects files and creates new JPEG copies. |
| `source/electron/services/plugins/` | [#42 Tool Manager और #50 Personal Plugin Store](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md)। `PluginRegistry.snapshot/mutate` वर्तमान सूची, local catalog, sandbox और Desktop पुष्टि को जोड़ते हैं। `prepare/dispatch/runQueued` खुली अनुमति और नया revision जाँचते हैं। `createPluginPanel` अलग Tray window और सीमित IPC देता है। |
| `source/electron/services/updater/` | `#19 Update Manager` (`update-manager.js`: डिस्क से वास्तविक Project Test बनाम Installed Desktop `app.asar` निरीक्षण, बदली सुविधाएँ व रोलबैक बैकअप, fail-closed पैकेज/टेस्ट गेट, पोस्ट-अपडेट वास्तविक वर्ज़न रीड) व isolated Tray window (`panel-*`)। |
| `resources/jasmine-computer/skydive_drive.py` + `source/electron/services/skydive/` + `source/electron/services/ipc-panel-guard.js` | `Skydive 2.0 Real-Time AI Desktop Agent`: मॉडल-एग्नॉस्टिक (चुना मॉडल + 100% Local Vision ready) Cross-App Multi-Step AI Drive (Hybrid Vision+UIA, Smart Gate, Live Mid-Task Steering, 50ms Esc/Mouse टेकओवर), `Ctrl+Shift+Space` Floating Bar, Live Voice `jplugin_skydive_*` ब्रिज, Fast-Path, Dry-Run, 9-App Guide Mode, और सभी 9 अलग विंडो का per-panel IPC origin guard। |
| `source/electron/services/permissions/` | `#6 Permission Manager` (`permission-manager.js`: 4 alag scopes + project/lock auto-revocation), `#5 Privacy Shield` (`privacy-shield.js`: secret/path/custom-marker redaction + sensitive-file block + pre-send preview), व isolated Tray window (`panel-*`)। |
| `source/electron/services/capabilities/` | `#53 Live Capability Registry` (`registry.js`: read-only live inventory, privacy sanitization, deterministic Hindi/Hinglish/English replies) व `#13 Feature Manager` (`feature-manager.js`, `panel-preload.js`, `panel.html/css/js`: isolated Tray status window, desktop custom-skill toggles, reversible UI fallback flag)। |
| `source/electron/services/desktop-text-chat.js` | Silent streaming Gemini text chat service (`chat:send-text`, `chat:abort-text`, `chat:auto-title`, `chat:get-models`, `chat:set-model`) with primary→backup key failover, `AbortController`, Project context injection, zero-cloud capability replies, and `voice_beta.json` model sync. |
| `source/electron/services/chat-store.js` | Atomic temp+rename `chats.json` read/write (`createChatStore`, `parseChatsText`, `load`, `save`, `flushSync`) with automatic duplicate message-ID sanitization via `chat-merge.js`, UTF-8 BOM + single-object normalization, disk SHA-256 fingerprint, and live `watchExternalChanges`. |
| `source/electron/services/chat-merge.js` | Shared pure helpers (`parseTimestamp`, `dedupeMessages`, `mergeChatMessages`, `mergeChatRow`, `chatLatestTimestamp`, `normalizeChatsSnapshot`) preventing stale autosaves from wiping newer Desktop/voice messages, reverting confirmed renames (`titleUpdatedAt`), or dropping ISO timestamps. |
| `source/electron/services/chat-selection.js` | Profile-scoped atomic durable active chat selection (`%APPDATA%\jasmine_ai\chat-selection.json` — metadata only, 0 messages/secrets), 1-time safe legacy `localStorage` migration, `.corrupt-*` recovery, and archived-chat startup rejection (`resolveStartupSelection`). |
| `source/electron/services/organization.js` | Atomic `chat-organization.json` manager (`schemaVersion: 1` strictly preserved for rollback safety `D01–D05`/`R03`). Handles projects (`id`, `name`, `color`, `position`, optional `description`, `instructions` ≤12k chars, `files` ≤15 files), chat `links` (`projectId`, `pinnedAt`, `archivedAt`), `attachFiles()` (atomic copy into `%APPDATA%\jasmine_ai\project-files\<projectId>\`), `resolveFilePath()`, `getProjectForChat()` (returns instructions + file paths + UTF-8 text excerpts), `snapshot()`/`restore()` encrypted recovery. |
| `source/electron/services/flow-main.js` | Coordinates `organization:active`, `organization:selection` (FaceLock-guarded), `organization:hold`, `organization:release`, `organization:select` (including `clear: true` on last-chat delete), `organization:rename-chat`, `onChatsSaved` first-save promotion, `onChatArchived`, `bootstrapBridgeSelection`, and `getActiveChatId()` for Voice Engine project injection. |

### D. Voice Engine (Node Manager + Python Pipecat Pipeline)

| File | Key Functions / Responsibilities |
|---|---|
| `source/electron/services/voice-beta-manager.js` | Manages Python voice engine lifecycle, user config (`voice_beta.json`, Gemini keys, model, thinking, character, screen/live_watch), `getActiveCharacter()`, `_agentPayload()` (injects active Project instructions & reference files!), `start()`, `hangup()`, `workTask()`, `stageFiles()`, `speakerId` enrollment/verify. |
| `resources/jasmine-voice/server.py` | FastAPI + SmallWebRTC local voice server (`POST /beta/config`, WebRTC offer/answer, `/beta/cue`, work endpoints). |
| `resources/jasmine-voice/settings.toml` | Tuned STT/VAD/SmartTurn/Voice defaults (`gemini-3.5-transcribe-live`, `hi-IN`/`en-IN`, `vad_stop_secs = 0.50`, `gemini-3.8-flash-tts`, `gemini-4-live`). |
| `resources/jasmine-voice/jasmine_voice/config.py` | Parses app config (`parse_app_config`, `Agent.project`), builds full prompt via `agent_system_prompt()` (character + work + awareness + **active Project context** + memory + history). |
| `resources/jasmine-voice/jasmine_voice/pipeline.py` | Pipecat pipeline (`SmallWebRTCTransport` audio-only, STT, VAD, SmartTurn, Agent/LLM, TTS, idle timeout, disconnect logging). |
| `resources/jasmine-voice/jasmine_voice/agent.py` & `agent_service.py` | Agent session/notebook management (`claude` harness via `gemini_relay.py` running user's Gemini model), background jobs, tool calls, floor control. |
| `resources/jasmine-voice/jasmine_voice/gemini_relay.py` | Translates Agent SDK requests cleanly to user's Gemini API (`gemini-4-hydrogen` etc.) with fallback. |
| `resources/jasmine-voice/jasmine_voice/tts_gemini.py` | `GeminiLiveSpeech` / `KeySpeech` / `ExpressiveSpeech` / `GeminiDirectedTTSService` — emotion-aware TTS with timeout-guarded session close (`2.5s`) and clean cancellation. |
| `resources/jasmine-voice/jasmine_voice/ears.py` | `SeamlessGeminiSTTService` — live transcription with standby rotation, audio replay buffer, and 7-step `1006`/`1011` recovery. |
| `resources/jasmine-voice/jasmine_voice/turns.py` | `JasmineTurnStopStrategy` — Hindi/Hinglish/Urdu pause & single-word answer awareness on top of SmartTurn. |
| `resources/jasmine-voice/jasmine_voice/screen.py`, `hands.py`, `aim.py`, `win_tools.py` | Screen vision (`live_screen_context`), safe focused-window click/type guards, Windows helper tools. |
| `resources/jasmine-voice/jasmine_voice/speaker_id.py` | Local ONNX owner voice verification (`speaker_id.onnx`). |
| `resources/wake_word_bg.py` | Background wake-word listener process. |

### E. Mobile Remote (Browser PWA + Cloudflare Worker)
> पूरा तकनीकी विवरण: [mobile/README.md](../mobile/README.md) और [mobile/MOBILE_ARCHITECTURE_AND_API.md](../mobile/MOBILE_ARCHITECTURE_AND_API.md)

| File | Key Functions / Responsibilities |
|---|---|
| `source/electron/pwa/` (`index.html`, `app.js`, `styles.css`, `sw.js`, `manifest.webmanifest`, `icon.svg`) | Stonic-style Browser PWA (`sw.js` `v9`): Talk + **Desktop Chats & Projects Switcher** + **XSS-safe Rich Markdown (code blocks + copy)** + PDF/Image QA, Live Hands-Free Voice Call (Pocket Mode + Bluetooth MediaSession + waveform + rolling log), Live Screen view/zoom/touchpad/fullscreen, PC Control, Files upload/download/remove/search. |
| `source/electron/services/mobile-bridge.js` | Local HTTP/WebSocket bridge (`127.0.0.1:18765`), QR `webPairUrl`, device pairing/revocation, desktop-mobile chat sync (`saveDesktopChats`, `selectDesktopChat`), Desktop Workspace actions (`list_workspace`, `switch_chat`, `new_chat`), `_resolveDesktopVoiceProfile()`, `_buildJasmineSystemPrompt()` (includes active Desktop Project context!), `_runGeminiChat()`, `_synthesizeSpeech()`, PC actions & file ops. |
| `source/electron/services/phone-approval.js` | 1-time 6-digit laptop approval codes & persistent device session verification. |
| `remote/jasmine-remote/worker.mjs` & `wrangler.jsonc` | Cloudflare Worker relaying HTTPS/WSS through VPC Service `JASMINE` to laptop bridge, verifying `PAIR_SHA256`, serving PWA assets cleanly. |

### F. Memory, Awareness, World, Computer, Documents, Studio & Protection
| Folder / File | Key Functions / Responsibilities |
|---|---|
| `source/electron/services/memory/` | SQLite WAL memory engine (`db.js`, `schema.js`, `store.js`, `search.js`, `selective.js`, `consolidate.js`, `recall-agent.js`, `secrets.js`, `service.js`) — Hindi/Hinglish/English deduplication & private-turn exclusion. |
| `source/electron/services/file-memory/` | Markdown auto-memory files (`service.js`, `store.js`, `official.js`, `migrate.js`, `sync-bridge.js`). |
| `source/electron/services/awareness-manager.js`, `awareness-focus-watch.js`, `awareness-timeline.js` | Active window/idle tracking, focus timeline, Live Screen Watch signals (no LLM key stored here). |
| `source/electron/services/world-feed.js` & `weather.js` | Main-process GDELT 2.0 news fetcher/thumbnailer (`world-feed.json` cache) & MET Norway weather forecast (`weather:get`). |
| `source/electron/services/computer-manager.js`, `computer-overlay.js`, `desktop-manager.js`, `windows-automation.js`, `command-safety.js`, `resources/jasmine-computer/runner.py` | Safe desktop automation, focus/private-window guards, interactive stop overlay, sensitive-path blocking (`isSensitiveOrSystemPath`). |
| `source/electron/services/documents/` | Document Tools UI & engine (scan crop, rotate, passport/signature resize, KB compression, PDF/JPG/PNG export — see `AI_HANDOVER/DOCUMENT_TOOLS.md`). |
| `source/electron/services/studio/` | Jasmine Studio self-diagnostics, bounded edits, backups, approvals & undo (`controller.js`, `workshop.js`, `rules.js`, `watch.js`, `routine.js`). |
| `source/electron/services/facelock-manager.js` & `facelock-core.js` | Face + PIN lock gating all sensitive IPC handlers. |
| `source/electron/services/notes-tasks-store.js` & `reminder-service.js` | Atomic concurrent-safe Notes, Tasks, and Reminders storage & firing. |
| `source/electron/services/backup/`, `recovery/`, `health/` | DPAPI-encrypted personal backups, transient Gemini fallback controls, health metrics & offline Hindi fallback panel. |
| `source/electron/services/skills/builder.js` | [Skill Builder और Smart Tool Selection](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) · `findPlan` matches existing names and bilingual aliases, then checks ordered steps. `readSkills/writeSkills` handle `personal-skills.json` separately. |
| `source/electron/services/skills/library.js` | Local user Skills (`SKILL.md` plugin generator for agent). |
| `source/electron/services/gemini-models.js`, `key-store.js`, `web-search.js`, `media-finder.js`, `media-browser.js` | Gemini model selection (`gemini-4-hydrogen` default), local key reading, Google web search formatting, YouTube/media playback. |

---

### G. Plugin dispatch and budget in v3.14.0

- `main.js` checks the exact panel file and sender frame for `plugins:list/plan/change/run/cost/photo`. Only the main app frame handles `plugins:voice`. All seven calls require sign-in and unlocked access. Panel refresh carries no records.
- `plugins:photo-open` opens a draft or an existing preset. Only a native Desktop confirmation can install the tested package. Batch runs require separate input, destination and confirmation.
- `PluginRegistry.plan` previews a fixed sample. `_compose` checks the sandbox, approval and one-use save grant. Each step checks its live dependencies. Saved sequences stay on Desktop.
- `desktop-text-chat.js` handles `/cost`, local time, date, arithmetic, `/find-tool` and `/tool` before Gemini. `chat-workspace.js` marks local tool pairs, skips automatic titles for local replies and omits tagged pairs from later Silent Chat requests. Stored chats and project schema stay compatible.
- `voice-beta-manager.js` offers opt-in counts as opaque agent tools. Bundled `IEe` sends the call to the host. `skills/library.js` supplies separate legacy Skill metadata. `agent.py` reads live skill state supplied through `pipeline.py` and `work.py` even when skills-sync is delayed.

## 4. Test Suite Quick Map (`tests/`, `remote/`, `installer/`)

| Test File | What It Verifies |
|---|---|
| `tests/chat-workspace.test.cjs` | ChatGPT/Gemini Workspace tests: silent streaming + primary→backup failover + project context, abort/stop, smart auto-title + model switcher, Copy/Edit/Regenerate/Read Aloud controller, FaceLock IPC guard. |
| `tests/chat-continuity-features.test.cjs` | Section 5 tests: “हम कहाँ रुके थे?” grounded extraction & delete cleanup, “भेजने से पहले संदर्भ दिखाएँ” PDF name-only vs UTF-8 excerpt truth, `jumpToMessage`, FaceLock hiding, `data-jasmine-msg-id`. |
| `tests/chat-session-persistence.test.cjs` | T01–T13 synthetic persistence tests: 20 restart/port-change cycles via `chat-selection.json`, duplicate message ID dedup, stale autosave protection, ISO timestamps & sidebar previews/midnight regrouping, character switch fix, first-save phone promotion & >12h confirmed Desktop routing, rename/delete safety, archived rejection & `Ctrl+K` restore, 10k-message & 5k-chat performance, FaceLock guard, legacy backward compatibility. |
| `tests/sidebar-projects.test.cjs` | Project instructions/files/`schemaVersion: 1` rollback safety, `rename-chat`, Voice project prompt injection, relative dates, ISO sort, full-text search, duplicate `"New Chat"` deduplication. |
| `tests/phase4-existing.test.cjs` | `sidebar.js` 5,000-chat virtualization & hook slots, narrow drawer, web-search, weather, World dates, Hindi skills, Mini presence. |
| `tests/quality-storage.test.cjs` | `organization.js` missing-history guard, `switch.js` voice retry/cancel/draft restore, Notes/Tasks merge, Reminders persistence. |
| `tests/mobile-chat-history.test.cjs` | Desktop-Mobile bidirectional chat merge, out-of-order replies, delete/clear race protection. |
| `tests/mobile-pwa-e2e.test.cjs` & `tests/mobile-tunnel-qr.test.cjs` | PWA DOM IDs, QR `webPairUrl`, 6-digit pairing, device revocation, PC actions. |
| `remote/phone-approval.test.cjs` & `remote/jasmine-remote/worker.test.mjs` | 6-digit approval security & Cloudflare Worker relay auth/WS/API tests. |
| `tests/quality-memory.test.cjs` & `tests/quality-files.test.cjs` | Selective memory dedupe, private-mode exclusion, file recall. |
| `tests/documents.test.cjs` & `tests/documents_ui.py` | Document Tools crop/resize/KB/voice commands & Playwright UI test. |
| `tests/studio.test.cjs` & `tests/studio_voice_test.py` | Jasmine Studio approvals, conflict checks, backups, undo & voice commands. |
| `tests/owner-voice.test.cjs` & `tests/owner_voice_test.py` | Owner speaker ID enrollment & non-owner rejection. |
| `tests/continuity.test.cjs`, `tests/continuity_test.py`, `tests/quality_screen_test.py`, `tests/quality_files_test.py` | Feature inventory, Python voice continuity, screen focus/private-window safety. |
| `tests/first-upgrade.test.cjs`, `tests/protection-health.test.cjs`, `tests/selective-recovery.test.cjs` | DPAPI backups, incremental rollback supervisor, offline panel, Gemini quota fallback. |
| `installer/test-full-320.cjs` & `installer/incremental.test.mjs` | Full Inno Setup contract & incremental delta patch reconstruction. |
