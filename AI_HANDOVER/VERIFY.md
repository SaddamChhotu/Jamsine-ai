# Verification & 2-Stage Testing Guide

**Work25** · [Verify-All-Tests.cmd --quiet](../output/work25-check/verify.log) exit 0 · 439 Node, 186 Python, privacy, UI और Setup preflight। अलग named.py Windows जाँच विफल है।

## Work25 · Stage 1 · 25 दिसंबर

[स्रोत, archive और tests](../output/work25-check/hash.json)। Safe25 की अलग कॉपी में दोनों venv home बदले। Work25 में `Rebuild-Project-Test-App.bat --quiet` [exit 0](../output/work25-check/build.log) 4648 entries। चार JS बदलाव और तीन अलग Python फाइलें। केवल इसी copy की AppHash pin बदली।
- `node --test tests/workflow-state.test.cjs` [4/4](../output/work25-check/workflow.log), `node --test tests/advanced-computer.test.cjs` 20/20 exit 0। स्थानीय voice-runtime Python में `-B -m unittest discover -s tests -p` के साथ advanced_computer_test.py 52/52, s3_runtime_test.py 1/1, voice_guide_test.py 9/9, continuity_test.py 6/6, emergency_stop_voice_test.py 1/1 exit 0। शुरुआती mock में time import सुधारा गया।
- अलग passive Win32 नमूना, Work25 computer Python `-I -B -X utf8 ../work25-check/named.py`। [पहला](../output/work25-check/named.log), [दूसरा](../output/work25-check/named2.log), [तीसरा](../output/work25-check/named3.log), [चौथा](../output/work25-check/named4.log) सभी exit 1। पहले संयुक्त invariant विफल, फिर अलग माप में pointer changed, focus और clipboard sequence समान। आखिरी में duplicate व missing rejected, unique accepted once। कोई click/input नहीं भेजा। कारण अज्ञात, वास्तविक परीक्षण PASS नहीं।

**Safe25 अंतिम परिणाम** · [Verify 6/6 exit 0](../output/safety25/verify2.log) · 435 Node, 182 Python, privacy 420, packed UI और Setup preflight। मुख्य लिंक का बैकअप और मिलान पूरा।

## Safe25 · 25 दिसंबर · Stage 1

[बदली 12 फ़ाइलें](../output/safety25/hash.json) और [अलग Python मिलान](../output/safety25/external.json)। output/Safe25 से `Rebuild-Project-Test-App.bat --quiet` [exit 0](../output/safety25/build.log) 4648। `python -B -X utf8 tests/interface_ui.py --packed --planner-only` दो बार exit 1, पहले बदले चरण पर pause, फिर mock API लौटाने में Proxy का Promise। टेस्ट ने अब pause जाँचा, explicit resume किया और Proxy को browser में ही वापस रखा। [पहला Verify](../output/safety25/verify.log) Planner के दोनों आकार पास, चरण 5 पर बीच में रुका, exit अज्ञात। [पूरा पुनः प्रयास](../output/safety25/verify2.log) `Verify-All-Tests.cmd --quiet`, केवल प्रक्रिया में OPENBLAS_NUM_THREADS, OMP_NUM_THREADS, MKL_NUM_THREADS=1, UV_THREADPOOL_SIZE=2 और PYTHONMALLOC=malloc।

- उसी कॉपी के computer-runtime Python में `-I -B -X utf8 tests/desktop_guide_windows.py --passive` [8/8 exit 0](../output/safety25/passive.log)। असली Windows, एक 125% स्क्रीन, अलग नमूना। कोई वास्तविक transcript नहीं।
- root से उसी Python के साथ output/safety25/ में `stop/probe.py --self-test`, `displays/check.py`, `confirmation.py`, `resume_test.py` सभी exit 0। simulated Stop, 5/5 display checks, 8/8 approval, 4/4 resume। नए worker पर असली क्लिक, microphone, held Esc या mixed-DPI का दावा नहीं।

**25 दिसंबर 15:50 · सीमित पुनर्जाँच** · output/Plan25 से निम्न जाँचें।

- [79/79 exit 0](../output/combined25/audit-node25.log) `node --test tests/advanced-computer.test.cjs tests/chat-continuity-features.test.cjs tests/continuity.test.cjs tests/desktop-guide.test.cjs tests/emergency-stop-history.test.cjs tests/selective-recovery.test.cjs tests/task-planner.test.cjs`।
- [पहला लॉग](../output/combined25/audit-python25.log) अधूरा, exit अज्ञात। [दोबारा 177/177 exit 0](../output/combined25/audit-python25b.log) `resources/voice-runtime/venv/Scripts/python.exe -B -m unittest discover -s tests -p "*_test.py"`। [अलग प्रोफ़ाइल](../output/combined25/audit-reopen25.log) `python -B -X utf8 tests/reopen_ui.py --packed` exit 0, दो लॉन्च।
- root से Plan25 computer Python `-I -B -X utf8 output/combined25/stop/held.py --own-panel` exit 1। keyboard cause, heldMs 44.02, continued 0, दोनों released, marker नष्ट। कोई Esc प्रमाण नहीं। [उसी Python में stdin simulation](../output/combined25/stop/audit-sim25.log) exit 0, mock user32 में callback से injected Esc ignore, simulated Esc और mouse_move पर stop, उलटे क्रम से release, thread end और manager replay। mock में किसी वास्तविक कुंजी का उपयोग नहीं।

**25 दिसंबर · अंतिम अलग जाँच** · [तीसरी बार](../output/combined25/stop/held-1798188885527990800.json) --own-panel exit 1 unsafe start, कोई output नहीं। कारण अलग दर्ज करने और तीर के लिए संकेत जोड़ने के बाद [--self-test exit 0](../output/combined25/stop/held-final.log), नया GUI रन नहीं। `node --test tests/desktop-guide.test.cjs tests/task-planner.test.cjs` [33/33 exit 0](../output/combined25/guide-plan25.log)। Plan25 voice runtime में `python -B -m unittest discover -s output/Plan25/tests -p voice_guide_test.py` [7/7 exit 0](../output/combined25/voice25.log)। Plan25 computer runtime में `python -I -B -X utf8 output/combined25/confirmation.py` simulated 8/8 exit 0।

## 25 दिसंबर · Desktop sync के बाद Plan25 पर अलग परीक्षण

प्रोजेक्ट root से Plan25 के resources/computer-runtime/venv/Scripts/python.exe का उपयोग। [लॉग फ़ोल्डर](../output/combined25/)। पहले मालिक की अलग अनुमति लें। केवल --self-test और सिमुलेशन बिना उपकरण कार्रवाई के हैं।

- [एक वास्तविक Windows क्लिक](../output/combined25/own25.log) · JASMINE_OWN_BUTTON_MANUAL_FOCUS=1 और `python -B -u -X utf8 output/Plan25/tests/s3_pointer_windows.py --own-button` exit 0। स्वयं के Check once पर अनुमति, exact focus/hit, movement, marker, WM_COMMAND 1, Checked once, attempted=verified=1, Stop/late marker साफ और मूल स्थान वापस। सामान्य ऐप में कोई क्लिक नहीं।
- `python -I -B -X utf8 output/combined25/stop/held.py --self-test` simulated positive और unsafe refusal exit 0। --own-panel के [पहले रन](../output/combined25/stop/held-1798188581728884900.json) में वास्तविक Shift और left down/up मिले, 686.7 ms release, Esc नहीं आया। [दूसरा](../output/combined25/stop/held-1798188777188372400.json) no start। दोनों के process exit 0 लेकिन JSON pass=false। इसके बाद test exit को JSON से जोड़ा। पुराना probe Smart22 के Runner का चुना हुआ कोड और manager replay इस्तेमाल करता है। runner, target_guard, esc_guard, overlay_hud और computer-manager Plan25 से byte-identical हैं। असली Comet व EscGuard, सीमित input adapter, बाकी HUD और planner doubles हैं।
- `python -I -B -X utf8 output/combined25/resume_test.py` [4/4 exit 0](../output/combined25/resume.log)। Plan25 JS progress को test harness ने Python action fixture से जोड़ा। पुरानी मंज़ूरी, नया इनकार, बदला लक्ष्य, बिना परिणाम और सफल readback। उत्पादन worker integration अभी बाकी।
- `python -I -B -X utf8 output/combined25/displays/check.py` 5/5 exit 0, 192 simulated। Windows पर 1920×1080, 120 DPI, एक monitor।

**25 दिसंबर · v3.20.0 पहले का स्थानीय Desktop** · [Plan25 और Installed मिले](../output/desktop25/match.json) · [अलग Windows TEST Setup](../installer/candidates/TEST-YO89v9/Jasmine-AI-Setup-3.20.0-TEST.exe) · [manifest](../installer/candidates/TEST-YO89v9/TEST-manifest.json)। पहले से अपडेट Desktop पर Setup दोबारा चलाने की जरूरत नहीं। `node installer/build-full-320.cjs "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"` [exit 0](../output/desktop25/setup.log), 572291643 bytes, SHA-256 8a8c8385e328031ebc0b1abe87fdc0ce261222587d7b751c21f45daee58dde6f। manifest में AppHash मिला। Setup चलाकर अलग installation नहीं की।

**25 दिसंबर · वास्तविक स्थानीय patch** · सामान्य Quit और idle मिलने पर दोनों स्थानीय feeds में पहले ZIP और फिर latest.json बदले। `node installer/apply-local-patch.mjs` [exit 0](../output/desktop25/apply.log)। [तीनों ASAR, v3.20.0, 48/48 और 134/134](../output/desktop25/match.json)। Installed के अपने 3.11.15 Python के साथ `-I -B -S` और compile से computer 6/6, voice 28/28 exit 0। असली ऐप या माइक्रोफ़ोन शुरू नहीं किया।

## 25 दिसंबर · Plan25 स्थानीय Desktop जाँच

- पहले की [Plan25 पूरी जाँच](../output/combined25/verify4.log) 6/6 exit 0। उसी archive और दोनों तरफ 240/240 इनपुट मिले। इस कॉपी चरण में अलग से पूरा Node/Python/Playwright रन नहीं।
- `node installer/build-full-320.cjs --check` exit 0 (4648/24)। `node installer/start-project.cjs --check` और Plan25 की उसी कमांड ने 3.20.0 / 05ba060a दिखाया। चलती कॉपी के कारण सामान्य लॉन्च नहीं किया।
- `node --test tests/update-manager.test.cjs tests/audit-install.test.cjs installer/test-full-320.cjs installer/incremental.test.mjs` [32/32](../output/desktop25/installer-tests.log) exit 0।
- `node installer/publish-update.mjs --no-bump --skip-asar --skip-apk --out-dir output/desktop25/feed` exit 0। पुराने पैकेज अपने आप हटने से बचाने के लिए अलग फ़ोल्डर। [48 SHA-256](../output/desktop25/verified.json) सीधे ZIP से root व Plan25 के साथ मिलाए। पुराने पैकेज के 46/46 Installed से मिले। [अलग कॉपी पर applyPatch](../output/desktop25/rehearsal/results.json) exit 0, 15 मूल फ़ाइलें बैकअप में मिलीं और दो नई जुड़ीं। यह वास्तविक installation का प्रमाण नहीं।
- Windows के लिए app.asar.unpacked की 134 फ़ाइलें मिलीं। Installer के नियमानुसार Linux और Darwin के दो JS अलग हैं। Android APK पहले से समान है। Windows में Apps सूची का पुराना 3.2.0 लेबल EXE/installer से आता है। वास्तविक ऐप की पहचान ASAR से करें।

**25 दिसंबर · [Plan25 Verify 4](../output/combined25/verify4.log)** · `Verify-All-Tests.cmd --quiet` exit 0, 6/6। 433 Node, 177 Python, 420 review entries, packed UI और 6000 संदेश, 4648 ASAR entries, 24 Setup checks। [मुख्य shortcut](../output/combined25/shortcut.json) बदलने के बाद `node output/Plan25/installer/start-project.cjs --check` exit 0, 3.20.0 / 05ba060a, installed or other। पुरानी प्रक्रिया बंद नहीं की।

## 25 दिसंबर · Plan25 के अलग परीक्षण

[सभी स्थानीय प्रमाण](../output/combined25/)। ये पुरानी कमांडों का रिकॉर्ड है। सफल GUI नमूना फिर चलाने की जरूरत नहीं। routes/run.py मौजूदा परिणाम पर लिखने से इनकार करती है।

| स्थान | कमांड | नतीजा |
|---|---|---|
| root | `node --test tests/task-planner.test.cjs` | 6/6 exit 0 |
| output/Plan25 | `Rebuild-Project-Test-App.bat --quiet` | exit 0, [archive](../output/combined25/plan-archive.json), [source मिलान](../output/combined25/plan25-files.json) |
| output/combined25/routes | `node prepare.cjs`, `node offline.cjs`, फिर `python -I -B -X utf8 run.py --own-window` | Plan25 exit 0, [offline](../output/combined25/routes/offline-plan25.log) 3/3, [Windows](../output/combined25/routes/windows-retry.jsonl) 3/3। पहले Smart22 Text stale exit 1। |
| root से Plan25 computer-runtime venv | `python -I -B -X utf8 output/combined25/confirmation.py` | 8/8 exit 0, simulated |
| output/combined25/displays से Smart22 computer-runtime venv | `python -I -B -X utf8 check.py` | 5/5 exit 0, 192 simulated positions, Windows पर एक ही स्क्रीन 120 DPI |
| output/combined25/stop से Smart22 computer-runtime venv | `python -I -B -X utf8 probe.py --self-test`, `python -I -B -X utf8 manual.py --manual` | self-test exit 0। दोनों manual exit 1। 2085.62 ms Esc, 3035.5 ms keyboard। दोनों 850 ms बाद, Windows marker हटा। held release mock और manager replay। |

Plan25 से `Verify-All-Tests.cmd --quiet` का पहला लॉग चरण 3 पर अधूरा, दूसरे में cmd PATH के कारण suite शुरू नहीं हुआ। [तीसरा](../output/combined25/verify3.log) exit 1, packed interface में MemoryError। चौथे में उसी suite के child environment में BLAS/OMP/MKL 1 thread, UV_THREADPOOL_SIZE=2 और PYTHONMALLOC=malloc। सिस्टम सेटिंग नहीं बदली।

**25 दिसंबर · keyboard और callback परिणाम** · प्रोजेक्ट root से `.\output\Stop22\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 .\output\stop22-verification\premove_probe.py --keyboard`। [पहला](../output/stop22-verification/premove-keyboard-1798184193151686400.json) और [दूसरा](../output/stop22-verification/premove-keyboard-1798184230514707500.json) exit 0। पहला native_hit false, दूसरा true। केवल वास्तविक hook और marker, कोई वास्तविक dispatch नहीं। पुराने snapshot के runner.py, esc_guard.py, target_guard.py और overlay_hud.py Smart22 व root से byte-identical मिले।

बाकी commands output/smart22-live-check में। `$voice='..\Smart22\resources\voice-runtime\venv\Scripts\python.exe'`।

| Command | Result |
|---|---|
| `node --test ../Smart22/tests/permissions-privacy.test.cjs ../Smart22/tests/quality-memory.test.cjs ../Smart22/tests/task-planner.test.cjs` | [26/26](../output/smart22-live-check/continuity-node.log) exit 0 |
| `& $voice -I -B -X utf8 -m unittest discover -s ..\Smart22\tests -p task_planner_test.py` | [7/7](../output/smart22-live-check/continuity-python.log) exit 0 |
| `node --test worker-callback.cjs` | [4/4](../output/smart22-live-check/worker-callback.log) exit 0 |
| `& $voice -I -B -X utf8 voice_release.py` | पहले exit 1, test AST में Callable annotation नहीं मिली। deferred annotations के बाद [9/9](../output/smart22-live-check/voice-release2.log) exit 0 |

**25 दिसंबर · output/smart22-live-check में `node --test stop-pipe.cjs`** · [पहला exit 1](../output/smart22-live-check/stop-pipe.log) 0/3 क्योंकि mock HUD child और ready state नहीं थे। fixture को writable fake stdin दिया और वास्तविक _send चलाया। [फिर exit 0](../output/smart22-live-check/stop-pipe2.log) 3/3। [Node](../output/smart22-live-check/stop-pipe.cjs) और [Python](../output/smart22-live-check/stop_pipe.py) केवल स्थानीय।

**25 दिसंबर · [अंतिम अलग Windows जाँच](S3_GUIDE_MODE.md#smart22-dec25)** · कार्यस्थल `output/smart22-live-check`। `python -I -B -X utf8 run.py --own-window` exit 0। [नतीजे](../output/smart22-live-check/windows-hwnd-ready.jsonl), [trace](../output/smart22-live-check/branches-hwnd-ready.jsonl), [exit](../output/smart22-live-check/exit-hwnd-ready.json)। पूर्ण हो चुकी विंडो को दोबारा न खोलें। नीचे के सभी commands exit 0।

- `node --test ../Smart22/tests/desktop-guide.test.cjs ../Smart22/tests/emergency-stop-history.test.cjs ../Smart22/tests/advanced-computer.test.cjs` [48/48](../output/smart22-live-check/joined-node.log)।
- `node --test classic-extra.cjs` [16/16](../output/smart22-live-check/classic-extra.log)।
- `& $py -I -B -X utf8 hidden_cleanup.py` [21/21](../output/smart22-live-check/hidden-cleanup.log)।
- Python में हर पंक्ति अलग command `& $py -I -B -X utf8 -m unittest discover -s ..\Smart22\tests -p "${n}_test.py"`। $py के लिए नीचे की runtime को `..\Smart22\resources\<runtime>\venv\Scripts\python.exe` में रखें। कुल 85/85, S3 wrapper एक बार गिना।

| runtime | n | पास |
|---|---|---|
| computer-runtime | s3_cursor | [9/9](../output/smart22-live-check/joined-s3_cursor.log) |
| computer-runtime | s3_pointer_visual | [3/3](../output/smart22-live-check/joined-s3_pointer_visual.log) |
| computer-runtime | desktop_guide | [17/17](../output/smart22-live-check/joined-desktop_guide.log) |
| computer-runtime | advanced_computer | [47/47](../output/smart22-live-check/joined-advanced_computer.log) |
| computer-runtime | s3_runtime | [1/1](../output/smart22-live-check/joined-s3_runtime.log) |
| voice-runtime | emergency_stop_voice | [1/1](../output/smart22-live-check/joined-emergency_stop_voice.log) |
| voice-runtime | voice_guide | [7/7](../output/smart22-live-check/joined-voice_guide.log) |


**25 दिसंबर · output/smart22-live-check** · `python -I -B -X utf8 run.py --own-window` [exit 1](../output/smart22-live-check/exit-hwnd.json), Start से पहले timeout। पहले के logs सुरक्षित। अलग launcher में startup 145 s, ready से Start 90 s, Start के बाद watchdog 28 s। Guide की अवधि व सुरक्षा अपरिवर्तित। नए logs में hwnd-ready होगा। `node --check lab/resources/app/index.js`, Python ast.parse और नीचे सभी commands exit 0। `$py='..\Smart22\resources\computer-runtime\venv\Scripts\python.exe'`।

| Command | Result |
|---|---|
| `node --test identity.cjs` | [10/10](../output/smart22-live-check/identity-ready.log) |
| `& $py -I -B -X utf8 hwnd_cases.py` | [13/13](../output/smart22-live-check/hwnd_cases-ready.log) |
| `& $py -I -B -X utf8 stale_cases.py` | [11/11](../output/smart22-live-check/stale_cases-ready.log) |
| `& $py -I -B -X utf8 trace_mock.py` | [3/3](../output/smart22-live-check/trace_mock-ready.log) |

ये simulated checks, एक असली child और अदृश्य Win32 sample हैं। Visible marker या Live की पुष्टि अलग है।

**23 दिसंबर · [Smart22 की Windows पहचान और teardown](S3_GUIDE_MODE.md#smart22-voice-check)** · working directory `output/smart22-live-check`। `python -I -B -X utf8 run.py --own-window` का पहले वाला [identity exit 1](../output/smart22-live-check/exit-identity.json) है। सुधरा launcher नए windows-hwnd.jsonl, branches-hwnd.jsonl, hwnd-console.log और exit-hwnd.json का उपयोग केवल एक बार करता है। पहले की evidence न हटाएँ।

PowerShell में `$py = '..\Smart22\resources\computer-runtime\venv\Scripts\python.exe'`। नीचे सभी कमांड का exit 0 था।

| कमांड | परिणाम |
|---|---|
| `& $py -I -B -X utf8 hwnd_probe.py` | [अदृश्य असली Win32 window](../output/smart22-live-check/hwnd-probe.log), नष्ट handle पर 1400 |
| `& $py -I -B -X utf8 hwnd_cases.py` | [13/13](../output/smart22-live-check/hwnd_cases-hwnd.log) 12 simulated और एक वास्तविक अदृश्य window के साथ fake पूर्व observation |
| `node --test identity.cjs` | [10/10](../output/smart22-live-check/identity-hwnd.log), 9 fake + असली Python child |
| `& $py -I -B -X utf8 stale_cases.py` | [11/11 simulated](../output/smart22-live-check/stale_cases-hwnd.log) |
| `& $py -I -B -X utf8 trace_mock.py` | [3/3 simulated](../output/smart22-live-check/trace_mock-hwnd.log) |
| `node --check lab/resources/app/index.js` | syntax ठीक। अलग Python compile भी ठीक। |

`..\Smart22\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 trace_mock.py` · [अलग lab में 3/3](../output/smart22-live-check/trace-mock.log) exit 0। असली draw closure के साथ नकली HWND और UIA। normal, stop और replaced पर एक ही पहचान packet मिला।

**22 दिसंबर · [Windows trace जाँच](S3_GUIDE_MODE.md#smart22-voice-check)** · output/smart22-live-check में `python -I -B -X utf8 run.py --own-window` से Windows trace का पुराना exit 1 सुरक्षित है। उसी folder में `node --test identity.cjs` 10/10 और `..\Smart22\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 stale_cases.py` 11/11, दोनों exit 0। `node --check lab/resources/app/index.js` और Python ast.parse भी exit 0। सुधरा run.py अलग windows-identity, branches-identity, exit-identity evidence के लिए है। केवल मालिक की अनुमति पर चलाएँ। एक बार बाद दोबारा चलने से रोकेगा। पुराने नतीजे बचाएँ।

[अलग bitmap की तैयारी](../output/smart22-live-check/render-timing.log) · output/smart22-live-check में `..\Smart22\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 render_timing.py` exit 0। केवल offline timing, Windows display या UIA नहीं।

**22 दिसंबर · शॉर्टकट और trace** · [Launcher व 240 फ़ाइलें](../output/smart22-live-check/shortcut-check.json) फिर मिलीं। मुख्य .lnk का TargetPath node.exe होना अपेक्षित है। सही कॉपी Arguments, WorkingDirectory और ASAR से तय होती है। प्रोजेक्ट की जड़ में `node output/Smart22/installer/start-project.cjs --check` से बिना ऐप चलाए स्थिति जाँचें। `output/smart22-live-check` में `..\Smart22\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 stale_cases.py` exit 0, 11/11 simulated। इस script में line assertions Smart22 के लिए हैं। कोई GUI, क्लिक या API नहीं।

**22 दिसंबर · [Smart22 Voice जाँच](S3_GUIDE_MODE.md#smart22-voice-check)** · नीचे के कमांड output/smart22-live-check से। मौजूदा Smart22 helper और app source केवल पढ़े गए। हर सूचीबद्ध regression का exit 0। Windows नतीजे अलग देखें।

| Command | Result |
|---|---|
| `node prepare.cjs` | ASAR hash और 3 source फ़ाइलें मिलीं। केवल lab का receive.js बनता है। |
| `node offline.cjs` | [9/9](../output/smart22-live-check/offline2.log) |
| `node --test ../Smart22/tests/desktop-guide.test.cjs` | [27/27](../output/smart22-live-check/desktop-guide.log) |
| `..\Smart22\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 -m unittest discover -s ..\Smart22\tests -p desktop_guide_test.py` | [17/17](../output/smart22-live-check/guide-tests.log) |
| `..\Smart22\resources\voice-runtime\venv\Scripts\python.exe -I -B -X utf8 -m unittest discover -s ..\Smart22\tests -p voice_guide_test.py` | [7/7](../output/smart22-live-check/voice-tests.log) |

GUI जाँच के लिए सामान्य Jasmine को शुरू न करें। अलग lab का `python -I -B -X utf8 run.py --own-window` केवल स्पष्ट अनुमति के साथ एक बार। नया evidence पुरानी log पर न लिखें। 

**25 दिसंबर · Work25 · सत्यापित शॉर्टकट** · Project Test v3.20.0 `7063ef06`। [मुख्य शॉर्टकट](../Open%20Jasmine%20AI%20-%20Project%20Test.lnk) → output/Work25। Installed v3.20.0 `05ba060a` अलग है। [लाइव स्थिति](../PROJECT_HANDOVER.md)।

मुख्य शॉर्टकट और Smart22 .lnk का hash मिलाया गया। जड़ का पुराना ASAR ऐप लॉन्च के लिए उपयोग नहीं होता।

पहले की रिपोर्टें और संबंधित विवरण नीचे हैं।

## मुख्य Project Test शॉर्टकट की जाँच

मालिक का स्थायी निर्देश 22 दिसंबर 2026 से लागू है। जड़ में `Open Jasmine AI - Project Test.lnk` नवीनतम पास हुई Stage 1 कॉपी खोले। Windows Desktop पर Jasmine AI.lnk Installed है। उसे न बदलें। इनका भेद नाम और आइकन से नहीं, WorkingDirectory और Arguments से तय करें।

1. बदलाव से पहले मुख्य .lnk और मौजूदा source की अलग सुरक्षित प्रति लें। चालू Live को न रोकें। व्यस्त कॉपी के ऊपर rebuild न करें।
2. अगर अलग candidate है तो उसी फ़ोल्डर से `Rebuild-Project-Test-App.bat --quiet` और `Verify-All-Tests.cmd --quiet` चलाएँ। दोनों का वास्तविक exit, ASAR SHA-256, बाहरी Python और सभी सम्बंधित फाइलें मिलाएँ। यह सुनिश्चित करें कि Python का home पिछले snapshot पर न हो।
3. असफलता पर मुख्य शॉर्टकट पिछली पास हुई कॉपी पर रहे। सफलता पर candidate का स्थानीय launcher पहले `node installer/start-project.cjs --check` से सत्यापित करें। फिर केवल उस .lnk की कॉपी प्रोजेक्ट की जड़ में रखें। TargetPath Node हो, Arguments उसी candidate के installer/start-project.cjs पर और WorkingDirectory उसी candidate पर हो। दोनों .lnk के hash समान हों। जड़ का resources/app.asar अलग रह सकता है।
4. वास्तविक वापसी के लिए पिछले सत्यापित candidate का सहेजा हुआ शॉर्टकट फिर जड़ पर रखें। किसी दूसरे build को मिटाना आवश्यक नहीं है। स्थिति और बचे हुए परीक्षण जड़ के PROJECT_HANDOVER.md में लिखें। अगला AI वहीं से शुरू करे।
5. पहले से पास हुए hardware test बिना संबंधित बदलाव के फिर न माँगें। सत्यापन में mock, synthetic UI, वास्तविक Windows और वास्तविक Live के प्रमाण अलग रखें।

**22 दिसंबर · [Stop22 सुरक्षा जाँच](S3_DESKTOP_POINTER.md#stop22-safety)** · Verify 6/6 exit 0, Node 431/431, Python 173/173, privacy 420, packed UI 6,000 और Setup 4,648/24 पास। हार्डवेयर की पुष्टि तक बाहरी क्लिक का विस्तार रोकें। आठ offline Windows attempts में 0 button notifications, सभी exit 1। पहले दो focus पर रुके। दो में 3 s के भीतर सही input नहीं मिला। दो में move से पहले mouse_move और अंतिम दोनों में प्रतीक्षा के दौरान mouse_other से Stop मिला। माँगे हुए चरण में Esc और mouse_move की पुष्टि बाकी है। कोई automatic retry नहीं।

पहले के चरण नीचे हैं।

**22 दिसंबर · [Action22 · S3 और पुष्टि](PROJECT_HANDOVER.md) · 6/6 पास** · [नया Project Test](../output/Action22/Open%20Jasmine%20AI%20-%20Project%20Test.lnk) · v3.20.0। बाहरी Python बदली है। केवल ASAR hash देखकर Guide22 और Action22 को एक न मानें।

पहले के चरणों का रिकॉर्ड नीचे है।

**22 दिसंबर · [Calculator की वास्तविक ऑफ़लाइन जाँच](PROJECT_HANDOVER.md)** · Guide22 में Seven का केंद्र और marker tip मिले। Eight के लिए simulated voice अनुरोध था। ढका लक्ष्य अस्वीकार हुआ। असली Esc की पुष्टि बाकी है। वास्तविक Live की जाँच बाकी है। नीचे पिछले चरणों का रिकॉर्ड है।

**22 दिसंबर · [Guide22 · नया Stage 1](PROJECT_HANDOVER.md)** · `output/Guide22` में v3.20.0 `339cbc6c` की स्वचालित जाँच 6/6 पास। वास्तविक Voice और Windows ऐप की जाँच बाकी है। पुराने Project Test और Installed Desktop में बदलाव नहीं हुआ। नीचे पहले की जाँचों का रिकॉर्ड है।

**21 दिसंबर · [नया source और सत्यापन](PROJECT_HANDOVER.md)** · स्थानीय Guide की सत्यापन सूची, असफल प्रयास और अंतिम exit अलग दर्ज हैं। वास्तविक क्लिक केवल मालिक की अलग अनुमति से उसी test window में दोहराएँ।

**21 दिसंबर · [P0 source और mock जाँच](S3_GUIDE_MODE.md)** · Undo के बाद Node 37/37 और Python 81/81 mock जाँच पास हुई। इस चरण में बिल्ड और पूरी 6/6 जाँच नहीं चलाई।

**21 दिसंबर · बाहरी Guide** · [6/6 पास](../output/guide-verify.log) · Node 408/408, Python 141/141, गोपनीयता 416 फ़ाइलें, पैक्ड Playwright, 6,000 संदेश, Setup 4,648/24। [Windows 125%](../output/guide-native.log) · [नकली IPC के साथ पैक्ड चैट](../output/guide-ui.log) · [Stage 1 smoke 3/3](../output/project-stage1-smoke-20261221-200530-18172/REPORT.md)।

**पिछला चरण · गोल पॉइंटर · [6/6 पास](../output/rounded-verify.log)** · Node 403/403, Python 131/131, गोपनीयता 411 फ़ाइलें, पैक्ड UI और 6,000 संदेश, Setup 4,648/24। [Stage 1 smoke 3/3](../output/project-stage1-smoke-20261221-130810-31636/REPORT.md) · [Win32 डमी बटन और 125% बफ़र मिलान](../output/rounded-window.log)। वास्तविक Live, अन्य DPI और भौतिक Esc इस बिल्ड पर बाकी हैं।

[Windows Guide · Text और Live/Voice](S3_GUIDE_MODE.md) · अलग Project Test `cbe81be8`। उस चरण का मुख्य शॉर्टकट `72bb677e` और Installed Desktop `963680b0` था। बोलें “सिर्फ देखो Calculator में Eight”। नई कॉपी का रास्ता `output/LiveGuide-Project-Test` है। कोई voice-direct click नहीं। असली माइक और Calculator पर दोबारा जाँच बाकी है।

**पिछला बिल्ड 94559c26** · [S3 कर्सर और Guide · 21 दिसंबर · Verify-All-Tests.cmd --quiet 6/6 PASS](../output/cur-verify.log) · Node 397/397, Python 123/123, [privacy 408](../output/cur-scan.log), Playwright पैक्ड Guide, दोबारा खोलना और 6,000 संदेश। Setup 4,648/24। [Stage 1 smoke 3/3](../output/project-stage1-smoke-20261221-121825-37428/REPORT.md)। 4 घंटे का रन नहीं हुआ।

[डिवाइस सुधार](OFFLINE_VOICE_COMMANDS.md) · `node --test tests/local-ai.test.cjs tests/automation-recorder.test.cjs tests/offline-voice.test.cjs` में [16/16](../output/320-device-focused.log) पास। [हिंदी](../output/320-hindi-flow.log) और [अंग्रेज़ी](../output/320-device-english.log) के कृत्रिम नमूने पास। असली Buds माइक पर तीन में एक छोटा वाक्य समझा गया। [Windows विंडो की जाँच](AUTOMATION_RECORDER.md) और [गणना के 24 मामले](LOCAL_AI_MODE.md) अलग हैं। पुराने टेस्ट के खुले विंडो हैंडल का उपयोग न करें।

`node tests/voice-local-sample.cjs` में Windows SAPI की अंग्रेज़ी नमूना आवाज़ सिर्फ़ RAM में बनती है। वैकल्पिक स्थानीय Whisper tiny चाहिए। `python -B -X utf8 tests/interface_ui.py --packed --planner-only` में नकली माइक और लॉक जाँचे जाते हैं।

[S3 Windows · 21 दिसंबर · Verify-All-Tests.cmd --quiet 6/6 PASS](../output/device-verify.log) · Node 396/396, Python 114/114, [privacy 406](../output/device-scan.log), Playwright 81 लक्ष्य परिणाम सहित UI, दोबारा खोलना, 6,000 संदेश और Setup 4,648/24। [Stage 1 smoke 3/3](../output/project-stage1-smoke-20261221-114022-8812/REPORT.md)। 4 घंटे का रन अलग है।

[S3 फ़ोकस · 21 दिसंबर · Verify-All-Tests.cmd --quiet 6/6 PASS](../output/focus-verify.log) · Node 396/396, Python 114/114, [privacy 404](../output/focus-scan.log), Playwright के 81 लक्ष्य परिणाम सहित UI, दोबारा खोलना, 6,000 संदेश और Setup 4,648/24। [Stage 1 smoke 3/3](../output/project-stage1-smoke-20261221-112820-29860/REPORT.md)। 4 घंटे की जाँच नहीं चली।

[21 दिसंबर · S3 पंक्ति चयन · 6/6 पास](../output/row-verify2.log) · Node 395/395, Python 110/110, [privacy 404](../output/row-scan.log), Playwright, पैक्ड UI, दोबारा खोलना और 6,000 संदेश। Setup 4,648/24। [Stage 1 smoke 3/3](../output/project-stage1-smoke-20261221-110641-37808/REPORT.md)। [पहले रन](../output/row-verify.log) में Skip tour समयसीमा पार हुई। उसी टेस्ट का अगला रन पास हुआ। कारण अनिश्चित।

**पिछला पैकेज** · [v3.16.0 टेस्ट Setup](../installer/candidates/TEST-r79AAG/Jasmine-AI-Setup-3.16.0-TEST.exe) · SHA-256 `02a028664a63fbd65ea615cef9d5c1eab743023685409591aec848821f5d9884` · [24/24 मिलान](../output/316-setup-match.log)। यह फ़ाइल स्थानीय परीक्षण के लिए बनी। इसे चलाया नहीं है।

**21 दिसंबर 2026 · Phase 3 · रिलीज़ 18** — Project Test v3.20.0 `72bb677e`। Installed Desktop v3.15.0 `963680b0`। MATCH=False अपेक्षित। संयुक्त Desktop अपडेट बाद में अलग अनुमति पर।

[S3 कर्सर और Guide Mode](S3_GUIDE_MODE.md) · `python -B -X utf8 tests/interface_ui.py --packed --guide-only` चलाएँ। Windows के भौतिक क्लिक, DPI और Esc के लिए नीचे पुराने परिणाम अलग हैं।

### Target rehearsal checks

[चरण 3 की रिपोर्ट](ADVANCED_COMPUTER_USE.md#target-rehearsal) · 21 दिसंबर 2026

```powershell
.\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 tests/s3_runtime_test.py
python -B -X utf8 tests/target_rehearsal_ui.py
```

पहली कमांड में अब 17 केस हैं। [पहले](../output/row-before.log) गलत पंक्ति पर `done` था। [सुधार के बाद](../output/row-after.log) `ROW_CHECK` में वास्तविक S3 निर्णय देखें। दूसरी कमांड में 27×3 मामलों का अलग Chromium प्रयोग है। दोनों `Verify-All-Tests.cmd --quiet` में हैं। S3 के 17 केस Python suite में एक subprocess test गिने जाते हैं।

### S3 device test

[Windows परिणाम](ADVANCED_COMPUTER_USE.md#s3-windows-device-check) · यह ऑप्ट-इन जाँच 6/6 से अलग है। प्रोजेक्ट की जड़ में पहले साधारण कमांड चलाएँ। दूसरी कमांड मालिक के सामने ही चलाएँ, जब कोई दूसरा computer task न चल रहा हो।

```powershell
.\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 tests/s3_device_windows.py
.\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 tests/s3_device_windows.py --interactive
```

1. पहली कमांड में अलग अस्थायी Electron प्रोफ़ाइल और नकली काम के साथ Stop और HUD स्थिति जाँचते हैं। कोई शॉर्टकट दर्ज नहीं होता।
2. दूसरी में **Jasmine S3 Test** पर START दबाएँ। विंडो को सामने रखें। सूची के अलग आकार और वास्तविक फ़ोकस बदलने की जाँच अपने आप होती है।
3. निर्देश पर केवल Esc दबाएँ। अगले निर्देश पर Ctrl+Alt+Esc दबाएँ। हर कुंजी के लिए अधिकतम 65 सेकंड हैं। फ़ोकस हटने या बंद करने पर परीक्षण रुकेगा। निजी विंडो में कुंजी न दबाएँ।
4. रिपोर्ट में DPI, चारों फ़ोकस परिणाम, Esc, Stop और unregister देखें। समयसीमा को असफल प्रयास मानें। नकली कार्य में वास्तविक मॉडल इनपुट का दावा न करें।

### S3 row selection

```powershell
.\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 tests/s3_row_windows.py
```

[अलग Win32 जाँच](../output/focus-native1.log) · दूसरी प्रक्रिया की अपनी गैर-सक्रिय सूची में असली HWND और UIA बिंदु, चयन, हिंदी और स्क्रॉल जाँचें। भौतिक इनपुट या फ़ोकस नहीं। यह 6/6 से अलग है। [S3 कीबोर्ड फ़ोकस](ADVANCED_COMPUTER_USE.md#s3-keyboard-focus)।

### चरण 2 · S4 से प्रेरित ऑफलाइन तुलना

```powershell
.\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 tests/s3_runtime_test.py
```

[विधि और परिणाम](ADVANCED_COMPUTER_USE.md#offline-rehearsal) · चरण 2 के समय 13/13 में 11 पुरानी और दो नई जाँचें थीं। पूरी Python suite में ये अब भी एक child test हैं। `REHEARSAL` की 5 train और 10 holdout पंक्तियाँ तथा `GUARD` की 16 पंक्तियाँ देखें। हर जोड़ी में सही अंतिम स्थिति और `verified == inputs` अनिवार्य है। एक कॉल प्रति इनपुट, एक अंतिम पुष्टि और हर क्लिक के लिए एक अतिरिक्त grounding कॉल का अस्थायी DB में मिलान होता है। `tests/s4_rehearsal.py` को अकेले न चलाएँ। नकली स्क्रीन और HTTP व्यवस्था parent टेस्ट करता है। समय और API खर्च की वास्तविक तुलना शेष है।

### S4 की संगतता · 20 दिसंबर

[Agent S4 संगतता ऑडिट](ADVANCED_COMPUTER_USE.md#agent-s4-compatibility-audit) में मौजूदा S3 के साथ दो अतिरिक्त, एक बार के स्थानीय परीक्षण दर्ज हैं। `_checked_action` में 8 अस्वीकृत और 4 स्वीकृत [नकली प्रस्ताव](../output/s4-validation.log) तथा `_ground_point` में 1600×900 पर [10 परिणाम](../output/s4-coordinates.log)। Python में इनपुट, नेटवर्क, क्लिपबोर्ड और grounding निष्क्रिय थे। ये S4 का वास्तविक रन या पूरी suite में गिने जाने वाले नए टेस्ट नहीं हैं। नीचे की नियमित S3 जाँचें अलग हैं।

### Agent S3 · केवल स्थानीय जाँच

```powershell
node --test tests/advanced-computer.test.cjs
.\resources\voice-runtime\venv\Scripts\python.exe -B -m unittest discover -s tests -p "*computer_test.py"
.\resources\voice-runtime\venv\Scripts\python.exe -B -m unittest discover -s tests -p "quality_screen_test.py"
.\resources\computer-runtime\venv\Scripts\python.exe -I -B -X utf8 tests/s3_runtime_test.py
```

[Stop 7/7](../output/s3-stop-after.log) · [कंप्यूटर 22/22](../output/row-computer2.log) · [स्क्रीन 23/23](../output/s3-quality_screen_test.log) · [S3 Worker और rehearsal 17/17](../output/row-after.log)। पूरी Python suite में आखिरी 17 जाँचें एक subprocess test के रूप में गिनी जाती हैं। HTTP MockTransport, अस्थायी लागत DB, नकली स्क्रीन, OCR और इनपुट इस्तेमाल होते हैं। असली API, OCR सेवा या Desktop इनपुट नहीं जाँचे जाते। [सीमाएँ और upstream तुलना](ADVANCED_COMPUTER_USE.md)।

[#33 Offline Voice Commands और #29 Personal Voice Dictionary](OFFLINE_VOICE_COMMANDS.md) · चैट में **+ → Local AI → ऑफलाइन वॉइस**। पहचाने शब्द पढ़कर चलाएँ। माइक या आवाज़ उपलब्ध न हो तो टेक्स्ट इस्तेमाल करें।

[#54 Local AI Mode](LOCAL_AI_MODE.md) · चैट में **+ → Local AI** खोलें। निजी टेक्स्ट इसी पैनल में लिखें। सामान्य चैट की मॉडल पसंद बनी रहती है।

[#46 Automation Recorder](AUTOMATION_RECORDER.md) · चैट में **+ → Task Planner → Recorder**। Jasmine की पढ़ने की सेटिंग या समर्थित Windows विंडो का लेआउट रिकॉर्ड करें। सूची जाँचकर सेव करें और एक-एक चरण की पुष्टि करें।

[#15 Task Recovery और #45 Visual Workflow Builder](TASK_RECOVERY_AND_VISUAL_WORKFLOW_BUILDER.md) · चैट चुनें → **+ → Task Planner → Workflow Builder**। अधूरे चरण पर पहले नतीजा जाँचें।

[#24 Smart Task Planner और #25 Answer Verification](SMART_TASK_PLANNER_AND_ANSWER_VERIFICATION.md) · Chat में **+ → Task Planner**। बिना API के स्थानीय `/plan` और `/verify`।

`node --test tests/offline-voice.test.cjs tests/local-ai.test.cjs tests/automation-recorder.test.cjs tests/workflow-state.test.cjs tests/task-planner.test.cjs tests/advanced-computer.test.cjs installer/test-full-320.cjs` और Voice venv में `python -B -m unittest discover -s tests -p task_planner_test.py`। `python -B -X utf8 tests/interface_ui.py --packed --planner-only` से दो चौड़ाइयों पर नमूने, स्क्रीन, स्रोत, Esc और लॉक जाँचें। [हैश](../output/320-hashes.log) में पिछली Project कॉपी से 15 ASAR अंतर हैं। बाहर Voice कोड अपरिवर्तित है। `python -B -X utf8 tests/reopen_ui.py --packed` से अलग प्रोफ़ाइल पर दो बार Electron खोलकर सुरक्षित प्रगति जाँचें।

[Stage 1 smoke 3/3](../output/project-stage1-smoke-20261220-221414-19472/REPORT.md)। `Run-Project-4h.cmd --stage1-smoke 963680b0db54f941a9f6ce007ead499d5b2a03de8b1bb66bbce4694634c39e8d` में स्वीकृत Desktop का SHA दें। पूरा 4h रन नहीं हुआ।

**पिछली रिलीज़ · #41** — v3.15.0 Stage 2 पूरा। [v3.15.0 का मिलान](../output/315-desktop-match.log) · 46/46 पैच फ़ाइलें और [सामान्य smoke 3/3](../output/project-smoke-20261220-181609-2092/REPORT.md)। #41 के लिए दोबारा पैच न लगाएँ।

[Verify-All-Tests.cmd --quiet · 6/6 पास](../output/315-verify-final.log) · Node 367/367, Python 93/93, privacy 365, Playwright Documents, मोबाइल reconnect, Electron Plugin, Chat और AI Hub के 26 दृश्य, सहायक 44 दृश्य, दोबारा खोलना और 6,000 संदेश। Setup 4,633/22। [Stage 1 smoke 3/3](../output/project-stage1-smoke-20261220-161434-19304/REPORT.md)।

[#41 Advanced Computer Use](ADVANCED_COMPUTER_USE.md) में विंडो, Explorer का चयन, माउस, Esc और अधूरे परिणाम की जाँच है।

`Verify-All-Tests.cmd --quiet` में `node --test tests/advanced-computer.test.cjs` और Voice runtime के unittest discovery में `advanced_computer_test.py`, `quality_screen_test.py` व `continuity_test.py` शामिल हैं। [अतिरिक्त ComputerAgent.run जाँच](../output/315-runtime.log) में नकली इनपुट, स्क्रीन और मॉडल से सफलता, केवल DONE, चयन बदलना, माउस, Esc संकेत, स्थिर स्क्रीन और सीमा के सात केस हैं। [Setup](../installer/build-full-320.cjs) में 4,633 और 22 अपेक्षित हैं। उस पुराने Stage 1 रन का आधार `661c5230` था। इस समय शीर्ष पर दिया गया नया Desktop SHA प्रयोग करें। सामान्य smoke केवल दोनों समान होने पर।

**पिछला मिलान** · **20 दिसंबर 2026 · इंटरफ़ेस 2F · v3.14.0** — Project Test और Installed Desktop दोनों पर `661c5230`। MATCH=True। मालिक की अनुमति से Stage 2 पूरा।

[Desktop पैच 45/45](../output/ui2f-desktop-match.log) · [Installed पैक पर Chat, AI Hub और Settings](../output/ui2f-desktop-interface.log) · [सामान्य smoke 3/3](../output/project-smoke-20261220-152659-5860/REPORT.md) · [दोबारा खोलना और 44 दृश्य](../output/ui2f-desktop-reopen.log) · [तेज़ टाइपिंग 24/24](../output/ui2f-desktop-typing.log)।

[Verify-All-Tests.cmd --quiet 6/6](../output/ui2f-verify.log) · Node 363/363, Python 77/77, review 361, Documents, फ़ोन J20/J21 व reconnect, पैक Plugin, 26 Chat/Hub, 18 पैनल मामले, Floating/Visual/Gesture तीन आकारों पर, 44 सहायक दृश्य, दो Electron प्रक्रियाएँ, 6,000 संदेशों के local actions, 4,633 ASAR व Setup की 18 जाँच पास।

### 2F की जाँच

[Stage 1 smoke 3/3](../output/project-stage1-smoke-20261220-150632-32060/REPORT.md) में launcher, chat और Setup जाँचे। [पहला सामान्य smoke](../output/project-smoke-20261220-150326-12116/REPORT.md) दोनों पैक अलग होने से FAIL था। उसका मिलान नियम यथावत है।

`Run-Project-4h.cmd --stage1-smoke <approved-desktop-sha256>` में अंतिम स्वीकृत Desktop रिलीज़ का पूरा SHA-256 दें। इस बार वह 2E के [मिलान रिकॉर्ड](../output/ui2e-desktop-match.log) से लिया। Project Test को Setup के AppHash pin से, Installed को दिए गए पिछले hash से मिलाते हैं। दोनों फ़ाइलों को अंत में दोबारा जाँचते हैं। सामान्य `--smoke` और बिना विकल्प के 4h में दोनों कॉपियों का आपस में मिलान अभी भी अनिवार्य है। Desktop की अनुमति और अपडेट के बाद सामान्य smoke चलाएँ।

- `tests/interface_ui.py` में छह बार हिंदी व अंग्रेज़ी के टुकड़े तेज़ी से डालें। हर बार तुरंत और 180 ms बाद दोनों पंक्तियाँ मिलनी चाहिए। पहले के `dca1c2a1` को release न करें।

- `Verify-All-Tests.cmd --quiet` में Node द्वारा नकली screen और locked window की स्थिति जाँची जाती है। `tests/interface_ui.py --packed` में फ़ोटो preview, Edit, lock, उच्चारण रोकना, हिंदी composition के दौरान Enter, मॉडल, History, पुरानी चैट व नया draft। `tests/reopen_ui.py --packed` में दो अलग Electron प्रक्रियाएँ, अस्थायी storage, chat switch, attachments और native find। `tests/mobile_notices_ui.py` में socket disconnect, reconnect और policy close।
- `python -B -X utf8 -u tests/long_history_ui.py --packed --audit` भी चरण 5 में है। 6,000 संदेशों पर Copy, Edit, typing और composer के दौरान date divider calls शून्य होना चाहिए। समय में Playwright भी शामिल है। बिना `--audit` अलग 500/5,000, नक्शा, resize और उसी स्थान पर वापसी जाँचें।
- [2F योजना](INTERFACE_AUDIT_AND_PLAN.md) और [डिवाइस सूची](PENDING_TESTS.md)। Windows का असली DPI बदलने की जगह Chromium deviceScaleFactor और कम viewport पर अलग परीक्षण किया जाता है।

### पहले 2E की जाँच

[Installed ASAR से 26 दृश्य और पैनल](../output/ui2e-desktop-interface.log) · [Desktop 45/45](../output/ui2e-desktop-match.log) · [smoke 3/3](../output/project-smoke-20261220-143219-6588/REPORT.md) · [Electron दो बार और 44 स्क्रीन](../output/ui2e-desktop-reopen.log) · [स्केलिंग](../output/ui2e-desktop-dpr.log) · [लंबी चैट](../output/ui2e-desktop-history.log)। परीक्षण प्रक्रिया में `interface_ui.ROOT`, `reopen_ui.ROOT` और `auxiliary_ui.ROOT` के लिए इंस्टॉल का पथ लिया। `DIST` और `SRC` को स्रोत पर रखा ताकि पैक के bytes मिलें। अलग प्रोफ़ाइल, नकली IPC और बंद बाहरी नेटवर्क का उपयोग किया। इससे Windows के असली शॉर्टकट पर पूर्ण ऐप की जाँच शेष रहती है।

[अंतिम 6/6](../output/ui2e-verify-final.log) · Node 362/362, Python 77/77, review scan 361, दस्तावेज़, J20/J21, पैक Plugin, 13 आकारों में Chat/Hub, 18 पैनल मामले, 3 आकारों पर Floating, Visual व Gesture, 44 सहायक स्क्रीन, दो Electron प्रक्रियाएँ, Setup 4,633/18। [500 व 5,000](../output/ui2e-large-check.log) · [मिश्रित 20 चक्र](../output/ui2e-mixed-check.log)।

- `Verify-All-Tests.cmd --quiet` के चरण 5 में `python -B -X utf8 tests/interface_ui.py --packed` से Chat History, System Logs, Sidebar, Gesture Guide, Floating और Visual Hub जाँचें। गाइड को End तक ले जाकर Esc दबाएँ। कैमरा चालू नहीं होता।
- `python -B -X utf8 tests/auxiliary_ui.py --packed --shots` में 10 पैनल और Login। 44 स्क्रीन, दो फ़िल्टर, छह खाली व त्रुटि स्थितियाँ और चार retry। नियमित Verify में `--shots` वैकल्पिक है।
- `python -B -X utf8 tests/reopen_ui.py --packed` में दो बार अलग Electron प्रक्रिया शुरू होती है। अस्थायी profile समान है। चैट, model और effort के IPC नकली हैं। Win32 व Electron का सामान्य Jasmine startup और account नहीं खुलता। [विस्तार](INTERFACE_AUDIT_AND_PLAN.md)।
- `python -B -X utf8 -u tests/long_history_ui.py --packed --mixed` और बिना `--mixed` के सामान्य लंबी जाँच अलग चलाएँ। 500 और 5,000 पर 20 view switch और 20 Settings/Feedback खुलने के बाद एक ही जगह garbage collection कराएँ। `--packed` स्रोत और पैक अलग होने पर रुकता है। बदलाव करते समय पुराने परिणामों को नई जाँच में न मिलाएँ।

**20 दिसंबर · इंटरफ़ेस 2D · v3.14.0** — [Project Test 700590e8](../output/ui2d-build.log), [Installed Desktop 700590e8](../output/desktop-2d-match.log)। MATCH=True। [Stage 2 smoke 3/3](../output/project-smoke-20261220-130806-32528/REPORT.md)। [Verify-All-Tests.cmd --quiet](../output/ui2d-final.log) 6/6 पास। Node 362/362, Python 77/77, review scan 359, Documents, J20/J21, plugin, 26 दृश्य, 18 पुराने पैनल मामले और 3 आकारों में Floating व Visual Hub, Setup 4,633 entries और 18 checks। 2C की तुलना में केवल 4 renderer फ़ाइलों के SHA बदले हैं।

- `python -B -X utf8 tests/interface_ui.py --packed` में `check_secondary_panels` Floating के किनारे, Tab से बाहर, Esc, बाहर क्लिक और Visual Hub का एक इनपुट, फ़ुलस्क्रीन ड्राफ़्ट, Ctrl+K और lock संकेत जाँचता है। केवल synthetic IPC है। असली presence, wallpaper, चित्र बनाना और Voice अलग रखें।
- `python -B -X utf8 -u tests/long_history_ui.py --packed` अलग चलाएँ। [500 व 5,000](../output/ui2d-large.log) में पहली और दो अतिरिक्त टाइपिंग, 60 पंक्तियाँ, नक्शा, वही संदेश व 3 px से कम अंतर, 21 px, resize और अंतिम शीर्षक जाँचे। [पहली विफलता](../output/ui2d-extended.log) के बाद `align` को सुधारा गया।
- `python -B -X utf8 -u tests/long_history_ui.py --packed --cycles` में [खाली व एक संदेश और 20 चक्र](../output/ui2d-cycles.log)। माप और बाकी काम [योजना](INTERFACE_AUDIT_AND_PLAN.md) में। ये दोनों अतिरिक्त जाँचें 6/6 में शामिल नहीं हैं।

**पिछला 2C रिकॉर्ड**

**20 दिसंबर · इंटरफ़ेस 2C · v3.14.0** — [Project Test 8916cefc](../output/ui2c-rebuild.log), Installed Desktop 38a31e72। MATCH=False। [अंतिम Verify-All-Tests.cmd --quiet](../output/ui2c-final.log) 6/6 पास। Node 362/362, Python 77/77, privacy scan 359, दस्तावेज़, मोबाइल J20/J21, packed plugin, 26 chat/Hub दृश्य, 3 आकार × 6 पैनल, Setup 4,633 entries और 18 जाँच पास। [डिज़ाइन, माप और सीमाएँ](INTERFACE_AUDIT_AND_PLAN.md)।

**दोहराने का तरीका**

1. `python -B -X utf8 tests/interface_ui.py` से source जाँचें। `.\Rebuild-Project-Test-App.bat --quiet` से Project Test बनाएँ। बैकअप और source से ASAR की फ़ाइलें जाँचे बिना पिन न बदलें। `.\Verify-All-Tests.cmd --quiet` के पाँचवें चरण में `tests/interface_ui.py --packed` शामिल है। Settings की पाँच टैब और Feedback का पूरा फ़ॉर्म भी जाँचता है।
2. `python -B -X utf8 -u tests/long_history_ui.py --packed` अलग चलाएँ। [अंतिम 500 और 5,000 का लॉग](../output/ui2c-large-final.log)। 500 और 5,000 नमूने, एक दृश्य परिवर्तन, पन्ने, फ़िल्टर, शीर्षक, वापसी और हिंदी ड्राफ़्ट। समय तुलना के दौरान कोई दूसरा भारी टेस्ट न चलाएँ। माप निरीक्षण के लिए है। सफलता की शर्तें खोज, दृश्य स्थिति और डेटा से जुड़ी हैं।
3. `python -B -X utf8 -u tests/long_history_ui.py --packed --cycles` खाली और एक संदेश वाली चैट जाँचता है। एक warm-up के बाद 20 दृश्य बदलाव और 20 पैनल खोलने पर JS heap, DOM, JS timers और listener गिनता है। DevTools console में पुराने references छोड़कर garbage collection के बाद नमूना लेता है। [लॉग](../output/ui2c-cycles-final.log)। दोनों history स्क्रिप्ट मोड 6/6 से अलग हैं। नेटवर्क व WebSocket बंद हैं, IPC और संदेश नकली हैं।

**पहले के रिकॉर्ड**

20 दिसंबर 2026 · 02:49:42–06:49:46 IST · [चार घंटे की जाँच](../output/project-4h-20261220-024942-11664/REPORT.md) **PASS**। 42/42 समूह सफल, 0 विफल। 2,877 सेवा चक्र, अधिकतम अंतर 5.018 सेकंड। दोनों कॉपियाँ v3.14.0 38a31e72, MATCH=True। Node 361/361 × 3, Python 77/77 × 5, चैट 67/67 × 4, packed UI 26 दृश्य × 6, Documents, Mobile व Plugin प्रत्येक 5 बार, Launcher व Setup (4,633/18) प्रत्येक 3 बार पास। Review scanner ने पहले 356 और गाइड व CMD जुड़ने पर 358, 358 फ़ाइलें जाँचीं।

**20 दिसंबर · 2B · Project Test 38a31e72** — [बिल्ड](../output/ui2b-build.log) · [Verify-All-Tests.cmd --quiet](../output/ui2b-final.log) 6/6 पास। Node 361/361, Python 77/77, review 354, दस्तावेज़, J20/J21, plugin, चैट 26 दृश्य व Settings/ड्राफ़्ट, Setup 4,633/18। Installed अब 38a31e72। [45 पैच फ़ाइलें](../output/desktop-2b-match.log) और [Installed renderer](../output/desktop-2b-installed.log) पर नमूना डेटा के साथ 26 दृश्य, ड्राफ़्ट और Settings पास। [चार घंटे की जाँच](PROJECT_SOAK.md) अलग है। [व्यक्तिगत जाँच](PENDING_TESTS.md) बाकी।

- `python -B -X utf8 tests/interface_ui.py` और `--packed` में 13 आकार × Chat/Hub। Aa (Classic/Modern, 21 px व Reset), नक्शे की खोज, Enter, पिछली जगह, Esc, लॉक का नकली संकेत, ड्राफ़्ट और बिना मॉडल अनुरोध के नेविगेशन। फ़ॉन्ट व स्क्रॉल, कीबोर्ड, पुराने Settings टेस्ट और उत्तर में स्तर, टोकन और खोज का संकेत। `tests/chat-workspace.test.cjs` में provider का खोज वाक्य बाहर नहीं आता। अलग सत्र में पैक की Classic 7 आकार × 2 दृश्य, Wide 1120 px, Web स्रोत और fallback के नमूने भी पास।
- [पहली जाँच](../output/ui2b-ui.log) में फ़ॉन्ट के बाद 14 px छूटे, streaming follow सुधारा और [दोबारा जाँचा](../output/ui2b-source.log)। [पहले पैक परीक्षण](../output/ui2b-full.log) में 5/6 पास, Setup पुराने pin पर रुका। `Previous-Updates/Interface-2B-before-1c1faf8a` और नए archive में 4,633/4,633 नाम एक जैसे हैं। सामग्री में चार अपेक्षित अंतर। `installer/jasmine-320-pins.isi` में सिर्फ AppHash बदलकर [Setup](../output/ui2b-setup.log) व पूरा सूट दोबारा चलाया। कोई Desktop publish या वास्तविक paid अनुरोध नहीं हुआ।

**20 दिसंबर · अलग ऑफलाइन प्रीव्यू 2A** — [ऑफलाइन प्रीव्यू](../output/Jasmine-Interface-2A.html) · [गाइड](../output/Jasmine-2A-Guide.md) · [पूरा किट](../output/Jasmine-Interface-2A-Kit.zip)। `python -B -X utf8 output/Jasmine-2A-Check.py` (Playwright Chromium offline) पास। 17 आकार × Modern/Classic × Chat/Hub = 68/68। 820 px तक Hub में छिपते इनपुट की ऊँचाई ठीक की और जाँच फिर चलाई। सेव, Retry, Cancel, Send/Stop, फ़ाइल, ड्राफ़्ट, provider, लंबे टेक्स्ट, स्क्रॉल, 21 px और Esc पास। 0 पेज त्रुटि, 0 बाहरी अनुरोध। यह Electron या लाइव मॉडल का परिणाम नहीं है। नीचे के 6/6 पहले चरण के हैं।

**20 दिसंबर · Interface Stability · Project Test 1c1faf8a** — [पूरी जाँच](../output/ui20-full.log) 6/6 पास। Node 361/361, Python 77/77, review 354, documents, J20/J21, packed plugin, 26 दृश्य, Settings और draft, Setup 4,633/18। [पहली विफलता](../output/ui20-before.log) और [केंद्रित परिणाम](../output/ui20-unit.log) देखें।

`node --test tests/model-selection.test.cjs` में पुराने model/level/config event, खाता, privacy preview, चयन बदलकर वापस जाना और अस्वीकृत Edit जाँचें। `python -B -X utf8 tests/interface_ui.py --packed` में असली पैक किए हुए Brain control को नकली config और IPC के साथ अलग mount किया गया। उसमें सूची, असफल save और Retry, दोनों दिशाओं में बदलाव, sample.txt drop, हिंदी चयन, stale Send और नए draft की जाँच है। असली खाते और उपकरण की जाँच अलग है।

**20 दिसंबर · v3.14.0 Stage 2** — [नया 6/6 रन](../output/desktop-314-precheck.log) पास। Node 352, Python 77, review 354, documents, J20/J21, plugin, 26 UI दृश्य और Setup 4,633/18। [Installed की अलग जाँच](../output/desktop-314-installed-final.log) में 1/1 मॉडल फ़िल्टर, isolated Electron panel और 26/26 Chat View व AI Hub दृश्य पास। Project launcher और Setup फिर पास।

- अतिरिक्त जाँच के लिए `tests/model_catalog_test.py` का आयात Installed `resources/jasmine-voice` पर रखें और उसी कॉपी का `resources/voice-runtime/venv/Scripts/python.exe -B` चलाएँ। सिस्टम Python में `loguru` उपलब्ध नहीं था। Installed में Python 3.11.15 पर Google लाइब्रेरी ने भविष्य के समर्थन की चेतावनी दी। कोई dependency नहीं बदली।
- `tests/plugin_panel_ui.py` का परीक्षण host प्रोजेक्ट से और executable व TEST_ROOT Installed से लिए। `tests/interface_ui.py --packed` में archive Installed का और तुलना के assets Project के रखे। बदलाव केवल परीक्षण प्रक्रिया की मेमोरी में थे। असली लॉगिन, निजी प्रोफ़ाइल, paid API या hardware नहीं लिया।

**19 दिसंबर · Project Test 0cd9280e** — `Verify-All-Tests.cmd --quiet` 6/6 पास। Node 352/352, Python 77/77, समीक्षा 354, document, J20/J21, packed plugin, 26 chat UI दृश्य और Setup 4,633/18। Gemini के लिए नकली fetch, SDK, IPC और जवाब इस्तेमाल हुए। Low, Balanced, High को LOW, MEDIUM, HIGH के रूप में और त्रुटि पर कोई दूसरा अनुरोध न होना जाँचें। डिवाइस और वास्तविक बिल अलग जाँच हैं। [पुराने प्रीव्यू](../output/Jasmine-Model-Preview.html) की जाँच अनुभाग 6 में है।

[इंटरफ़ेस के परिणाम](INTERFACE_AUDIT_AND_PLAN.md) · [नया पूरा रन](../output/models-full.log) · `Verify-All-Tests.cmd --quiet` में चरण 2 पर Node regression और चरण 5 पर packed UI भी चलती है। चैट के केंद्रित परीक्षण दोहराने के लिए प्रोजेक्ट रूट से चलाएँ।

```powershell
node --test tests/interface-layout.test.cjs tests/audit-regression.test.cjs tests/model-selection.test.cjs
python -B -X utf8 -m unittest discover -s tests -p model_catalog_test.py
python -B -X utf8 tests/interface_ui.py --packed
```

UI-07 में 8 Tab/Shift+Tab निकास, Escape, Home/End और नकली IPC पर प्रत्येक क्लिक का एक अनुरोध देखें। UI-01 में अंतिम पैराग्राफ़ सीधे उत्तर के अंदर हो। Copy और नकली Read को निष्कर्ष भी मिलना चाहिए। Node में text, response step और Markdown export के साथ LF/CRLF/CR जाँचें।

तीसरा आदेश source से ASAR के पढ़े हुए assets मिलाता है। isolated Chromium, नकली IPC, clipboard, speech और offline chat का प्रयोग है। पैकेज का सामान्य startup, Windows DPI व उपकरण [अलग जाँचें](PENDING_TESTS.md)।

**19 दिसंबर · [स्थिरता ऑडिट](AUDIT_FIXES.md#stability-20261219)** — `c84ebc5d` पर [6/6](../output/v3140-s123-project-final.log) में S1–S3 के पाँच Node टेस्ट और `tests/plugin-panel-host.cjs` की पैक पैनल जाँच शामिल हैं। अलग से दोहराने के लिए `node --test --test-name-pattern="^S[123]:" tests/photo-builder.test.cjs tests/plugin-store.test.cjs tests/capability-registry.test.cjs` चलाएँ। निजी फ़ाइलें या स्थापित runtime न बदलें।

## v3.14.0 · Phase 2, Release #12

[Tool Update Assistant और Smart Rollback](TOOL_UPDATES_AND_SMART_ROLLBACK.md) · Check candidate failure, decline, stale approval, version persistence, old Voice handles, preserved outputs and rollback. Use synthetic fixtures only. Run `node --test tests/photo-builder.test.cjs tests/plugin-store.test.cjs` and `Verify-All-Tests.cmd --quiet`.

## v3.13.0 · Phase 2, Release #11

[Tool Dependency Manager और Tool Health Monitor](TOOL_DEPENDENCIES_AND_HEALTH.md) · Check missing runtime, mixed healthy and damaged presets, Voice counts, failing sample and recovery. Use a temporary missing root. Leave the installed libraries untouched. Run `node --test tests/photo-builder.test.cjs tests/plugin-store.test.cjs` and `Verify-All-Tests.cmd --quiet`.

## v3.12.0 · Phase 2, Release #10

The [second full run](../output/v3120-before-desktop.log) passed before the approved rollout. Check the [live log](../PROJECT_HANDOVER.md) for the subsequent 45-file comparison, backup and installed worker sample. After an interruption, check the actual versions, local feeds and patch journal before resuming.

Follow the [AI Tool Builder](AI_TOOL_BUILDER.md) demo. Run `node --test tests/photo-builder.test.cjs tests/plugin-store.test.cjs` and `Verify-All-Tests.cmd --quiet`. Check the real JPEG sample, package approval, discard, stale runtime, duplicate reuse, locked sessions, Stop, mixed batches and collisions. The packed Electron panel uses synthetic selections. Confirm the two ASAR versions separately and compare `jasmine_voice/config.py` and `jasmine_voice/photo_batch.py` outside ASAR. Before desktop rollout check that the patch contains both files. Owner approval is required for rollout.

## v3.11.0 · Phase 2, Release #9

Follow the [API costs demo](API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md). Run `node --test tests/api-cost.test.cjs` and bundled Python discovery with `api_cost_test.py`. Exercise zero cap, last affordable attempt, racing Python writers, retries, blocked backups, stale approvals and midnight. The packed Electron host uses a temporary budget, synthetic confirmation and two widths. Verify the six changed Python runtime files separately from ASAR before any approved Desktop rollout. Never use a live key for automated tests.

## v3.10.0 · Phase 2, Release #8

Follow the [Skill Builder demo](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md). Check bilingual reuse, a three-word preview, save, duplicate rejection, disabled dependencies and stale requests. Compare `resources/jasmine-voice/jasmine_voice/config.py` separately from ASAR when checking the two copies.

Run `node --test tests/plugin-store.test.cjs` and bundled Python discovery including `plugin_voice_test.py`. Rebuild Project Test before the full suite. Stage 5 also runs `python -B tests/plugin_panel_ui.py`. It copies the Electron runtime to a synthetic temporary directory and opens the packaged panel with its real preload, IPC and sandbox. Confirmation is simulated. Check both sizes, add, run, disable, enable and remove. No owner profile or live provider is required.

[Owner demo and limits](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · [Live totals](../PROJECT_HANDOVER.md). The sidebar test uses local noon on the previous calendar date, preserving the Yesterday assertion after midnight.

For the [PWA v9 checks](../PROJECT_HANDOVER.md#mobile-call-20261218), run `node --test tests/audit-regression.test.cjs` and ensure numeric frame timestamps re-arm the recorder through three silent turns. In an isolated browser, verify the same intervals with a synthetic Web Audio stream. After an approved Desktop patch, compare every ZIP entry against both resources directories and verify unpacked native files separately. See the [18 December verification](../PROJECT_HANDOVER.md#desktop-sync-0c880dc2). The separate 24-hour test is on hold.

Run from the full Windows project (`jasmine-app`). Node 24.18.1 and bundled Python 3.11.15 (`.\resources\voice-runtime\venv\Scripts\python.exe`) are verified locally.

## 1. Mandatory 2-Stage Verification Rule

1. **Stage 1 — Project Test Copy FIRST (`Open Jasmine AI - Project Test.lnk`):**
   - Run automated tests below + `.\Rebuild-Project-Test-App.bat`.
   - Quit any running copy from system tray, then launch **`Open Jasmine AI - Project Test.lnk`** and verify live.
   - **Never update `%LOCALAPPDATA%\Programs\Jasmine AI` before Stage 1 passes and the owner explicitly approves!**
2. **Stage 2 — Installed Desktop Copy (Only After Stage 1 Approval):**
   ```powershell
   node installer/publish-update.mjs --no-bump --skip-asar --skip-apk
   node installer/apply-local-patch.mjs
   ```
   Then confirm matching SHA-256 hashes between project and installed `resources\app.asar` (and any edited `resources\jasmine-voice\jasmine_voice\*.py` files).

---

## 2. Read-Only Checks

```powershell
node installer/start-project.cjs --check
node installer/build-full-320.cjs --check
Get-FileHash resources/app.asar
Get-FileHash "$env:LOCALAPPDATA\Programs\Jasmine AI\resources\app.asar"
python AI_HANDOVER/export_review.py
```

Do not run the Project Test copy and Installed Desktop app simultaneously (both share `%APPDATA%\jasmine_ai`).

Run `Verify-All-Tests.cmd --quiet` from the project root for all six checks. The final two run both Chrome tests for documents and mobile notices and compare the actual archive and unpacked modules with source. A distribution preflight failure blocks the success message. See [current results](../PROJECT_HANDOVER.md) and the [regression matrix](AUDIT_FIXES.md).

### Recovery coverage

Quit both app copies first. The private ZIP uses separate roots for `jasmine_ai/`, `Jasmine AI/Memory/local/` and `Documents/Jasmine Data/` (SOUL, USER and MEMORY Markdown if present). Each entry is rehashed and compared against two inventories. The bundled Python checks extracted copies of memory databases with SQLite quick_check. An incomplete .partial is private and unsuitable for restore. The ZIP itself is not encrypted. Encrypted personal snapshots still cover selected stores.

Keep each new sidebar .bin together with its matching .bin.parts directory when files are attached. Restore only into a fresh directory. Missing or changed parts fail validation. Legacy metadata-only indexes with references require explicit `allowMetadataOnly` and separate original files.

---

## 3. Full Automated Regression Tests

```powershell
# Node, Sidebar/Projects, Chat Persistence (T01-T19), ChatGPT/Gemini Pro Workspace & Upload Suite, Continuity/Merge/Drafts, Mobile PWA, Deep Audit Fixes, Cloudflare Worker & Installer unit tests (including plugin-store.test.cjs)
node --test tests/*.test.cjs remote/*.test.cjs remote/jasmine-remote/*.test.mjs installer/test-full-320.cjs installer/incremental.test.mjs

# All Python Voice Engine & WakeWord tests (via bundled venv interpreter, including audit_relay_test.py, deep_audit_fixes_test.py, studio_voice_test.py & wake_word_import_test.py)
.\resources\voice-runtime\venv\Scripts\python.exe -B -m unittest discover -s tests -p '*_test.py'

# Document Tools UI test (requires Chrome, Playwright, Pillow, PyMuPDF, scikit-image)
python -B tests/documents_ui.py
# Chrome mobile layout with a fake laptop connection (Playwright with route_web_socket)
python -B tests/mobile_notices_ui.py
python -B tests/plugin_panel_ui.py
```

---

## 4. Manual & Long Tests

### Integration checks beyond the standard suite

Run `node --test tests/workspace-integration.test.cjs` for 11 synthetic checks covering I01–I09 and WorldFeed HTTP 429. They are included in the full Node total. Compare the [original findings](../PROJECT_HANDOVER.md#integration-review-20261218) and [Stage 1 results](../PROJECT_HANDOVER.md#integration-fixes-20261218).

| ID | Exercise | Expected result |
|---|---|---|
| I01 | Link `JasmineChatWorkspace` updates to `MobileBridge.saveDesktopChats` with a temporary chat store. Save a single exchange, regenerate it, save, edit the first question and save again. Compare each snapshot with a new read. | The selected conversation matches the visible branch. Unrelated late mobile and voice turns survive. Also run the stale-autosave controls. |
| I02 | Name an empty chat manually, send the first question, then try a rename while a delayed title request is pending. | Neither the main process nor the renderer replaces the chosen name. |
| I03 | Return two chunks successfully, then repeat with a network exception after chunk one. Compare with a deliberate Stop. | A broken stream is marked incomplete and remains distinguishable from a complete reply or a user stop. |
| I04 | With Search on, reject the tool request and let the next plain request succeed. | The user can tell that the final response did not use search. |
| I05 | Send a follow-up after a synthetic assistant row marked `isError: true`. Inspect `buildGeminiContents`. | Error messages stay out of model history. |
| I06 | Simulate the file picker in `anyType` mode for 4 and 5 MiB Python files. Compare a 5 MiB PDF and MP3. | The user sees whether content, an excerpt or just a name is included before sending. |
| I07 | Supply a JPEG with 15 MiB of base64 data, with and without a prompt. Also reject a 21 MiB base64 image and call `abort(requestId)`. | No silent image omission. Failed requests leave no active controller. |
| I08 | Reject both model and thinking saves. Compare `getState()` with the last saved values. Separately deliver a `voice-beta:config` change after initial load. | Failed changes are visible and do not stick. The voice settings and chat controls agree. |
| I09 | Inspect the first lines of `Verify-All-Tests.cmd --quiet` as well as its exit code. | No command parser error before stage one. |

See the [owner and device checklist](PENDING_TESTS.md) for the expected results and the [live log](../PROJECT_HANDOVER.md) before starting a long run. Synthetic Chrome checks cover the mobile layout, mocked connection and recorder lifecycle. Physical audio, pairing and live model behavior require separate checks.

For J20 and J21, keep Control selected throughout a rejected save, a disconnected save and a due reminder with voice disabled. Check the visible page before switching tabs. Verify each draft survives, the error is readable in Control and a reminder appears once. Repeat in Talk. A status update inside a hidden panel alone fails the visibility check.

- Open a synthetic workspace. Switch `Chats` → `Projects` → `World` → `Chats`. Test Rename, Delete, Full-Text Search, Project Instructions + Reference Files, and City change in `World`. Restart and confirm persistence.
- Use a blank local form for computer-use focus/Stop tests. Never submit real forms or send private files.
- Verify Mini, microphone, mute, Bluetooth handover, Mobile PWA pairing (`sw.js` `v9`) and interrupted transfers with real devices.
- Include concurrent desktop and mobile saves, switching projects while a reply is pending, End during audio encoding, three silent call cycles and a delayed screen capture after hangup. Use only synthetic content. See J01-J13 in the [local review](../output/pdf/Jasmine_AI_3.2.0_Audit_2026-12-17.html).
- Check the existing soak log before starting another run. The service test uses an in-memory database. Keep Windows awake and the tested sources unchanged. Only the last record with `status` equal to `complete` passes. A gap over 30 seconds yields `interrupted` at the end. A stale `running` entry requires checking that the process is alive.
- Only if the owner requests a new 24-hour run, after the prior process has exited, use PowerShell from the project root and leave the window open.

  ```powershell
  node .\tests\phase7-soak.cjs (Join-Path $PWD.Path ("output\soak-" + (Get-Date -Format "yyyyMMdd-HHmmss")))
  ```

- Full Setup rollback: test ONLY on a disposable Windows snapshot with synthetic data; never touch the live profile for rollback drills.

---

## 5. 3.2.0 के लिए 19 जाँचें

हर पंक्ति को पास मानने से पहले उसका नतीजा `PROJECT_HANDOVER.md` में दर्ज करें। डेटा बदलने या रोलबैक वाली जाँच केवल अलग टेस्ट वातावरण और नमूना डेटा पर करें।

| क्रम | जाँच | अपेक्षित परिणाम |
|---|---|---|
| D01 | खाली, एक, 500 और 5,000 पुरानी चैट। पुराने content और अतिरिक्त फ़ील्ड भी | गिनती, आईडी, क्रम, संदेश और मूल फ़ाइल का हैश समान |
| D02 | दो बार एन्कोड, अधूरा JSON, गायब फ़ाइल, डुप्लिकेट आईडी | वैध पुराना फ़ॉर्मेट खुले। गलत डेटा पर खाली ऑटोसेव न हो |
| D03 | प्रोजेक्ट बनाना, हिंदी नाम बदलना, instructions/files, move, हटाना और रीस्टार्ट | किसी चैट की सामग्री न बदले। प्रोजेक्ट हटने पर उसके लिंक व `project-files` ही हटें |
| D04 | नई चैट के सेव और लिंक के बीच ऐप बंद करें। डिस्क भरें | एक ही चैट, लंबित लिंक का सुरक्षित समाधान, झूठी सफलता नहीं |
| D05 | पुराना revision, खराब संगठन फ़ाइल और भविष्य का schema | ओवरराइट रुके। `schemaVersion: 1` सुरक्षित रहे और पुराना इतिहास पढ़ सकें |
| U01 | Ctrl+K, हिंदी इनपुट, पिन, कल की तारीख, Archive, Restore, Rename, Delete | सही परिणाम, स्थिर स्क्रॉल और सामान्य सूची में डुप्लिकेट नहीं |
| U02 | 1366×768, 1920×1080, संकरी विंडो, 125%, 150%, 200%, दो मॉनिटर | नियंत्रण न कटें। चौड़ाई, फोकस और पैनल पसंद लौटें |
| U03 | नॉच पर hover, क्लिक, वापसी, लॉक और अनलॉक | ग्राहक नाम न दिखे। एक ही विंडो और एक वॉइस सत्र |
| V01 | बोलते समय फ़ोल्डर खोलें और समेटें | कनेक्शन न टूटे, माउस का काम न रुके |
| V02 | A से B, म्यूट/अनम्यूट, तेज़ A से B से C, देर से पुराना ऑडियो | अंतिम चयन सही, पुरानी आवाज़ या संदर्भ दूसरी चैट में नहीं |
| V03 | नेटवर्क बंद, Bluetooth निकले, माइक्रोफ़ोन अनुमति हटे, बीच में लॉक | माइक सुरक्षित, दोहरे सत्र नहीं, टेक्स्ट और Retry उपलब्ध |
| V04 | ड्राफ्ट, अटैचमेंट, चलती स्ट्रीम, माउस से बहुपृष्ठ रिपोर्ट पढ़ना | पुराना ड्राफ्ट लौटे, कोई पन्ना केवल स्विच के कारण न छूटे, कार्रवाई दोबारा न हो |
| V05 | उपलब्ध Classic और Beta वॉइस रास्ते, पुरानी History और New Chat | सभी रास्तों में एक जैसे चयन नियम। असमर्थ प्रदाता पर स्पष्ट टेक्स्ट मोड |
| M01 | सूची में तीसरी चैट खोलकर फ़ोन संदेश, साथ में pin और नया संदेश | सही चैट में एक बार संदेश। सूची क्रम से रूटिंग न बदले |
| M02 | साझा मोबाइल इतिहास साफ़ कर पुराने epoch का संदेश भेजें | साफ़ थ्रेड वापस न आए। फ़ोन की सामान्य सिंक जारी रहे |
| R01 | स्कैन, वॉइस क्रॉप, फोटो पहचान, Notes, Memory, Skills और World | मौजूदा 3.1.29/3.2.0 परीक्षण उदाहरणों का परिणाम बना रहे |
| R02 | गलत आधार, बाधित अपडेट, दो रीस्टार्ट और अलग शॉर्टकट | गलत आधार सुरक्षित रुके। सही लक्ष्य पर सही संस्करण बना रहे |
| R03 | अपडेट के बाद नई चैट बनाएँ, वापस 3.1.29 और फिर अपग्रेड | नई चैट बचे, पुराने संसाधन हैश मिलें और वैध फ़ोल्डर लौटें |
| R04 | बैकअप खोलने में त्रुटि, कम जगह और अलग फ़ोल्डर में रिकवरी | असफल जाँच पर इंस्टॉल बंद। सफल रिकवरी पर पूरा मिलान |
