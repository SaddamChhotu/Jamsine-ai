# Jasmine AI v3.7.0 — #18 Sandbox / Test Mode & #10 Automatic Testing Guide

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) · Project Test। छोटी खिड़की में controls और status नीचे खिसक सकते हैं। विफल Refresh पर सूचना और फिर से कोशिश। प्रदर्शन के लिए असली tool नहीं चलाया। [ऑफ़लाइन जाँच](VERIFY.md)

**v3.14.0** · [Tool Update Assistant और Smart Rollback](TOOL_UPDATES_AND_SMART_ROLLBACK.md) · Check candidate failure, decline, stale approval, version persistence, old Voice handles, preserved outputs and rollback. Use synthetic fixtures only.

**v3.13.0** · [Tool Dependency Manager और Tool Health Monitor](TOOL_DEPENDENCIES_AND_HEALTH.md) · Check missing runtime, mixed healthy and damaged presets, Voice counts, failing sample and recovery. Use a temporary missing root. Leave the installed libraries untouched.

**v3.12.0** · [AI Tool Builder](AI_TOOL_BUILDER.md) · 5/5 अनिवार्य जाँच, अलग प्रक्रिया में योजना और नमूने की JPEG जाँच के बाद ही पैकेज मंज़ूरी के लिए खुलता है। JS योजना को केवल बाइट संख्या मिलती है। Pillow का अलग वर्कर फ़ोटो के बाइट लेता है।

> **इस गाइड की मूल रिलीज़ का रिकॉर्ड** Stage 1 व Stage 2 Installed Desktop दोनों **`v3.7.0` (`d7b22913`, `MATCH=True`, backup `patch-jAxTSa`)** पर लाइव हुए।
>
> **v3.10.0** · [Skill Builder और Smart Tool Selection](SKILL_BUILDER_AND_SMART_TOOL_SELECTION.md) · `_compose` केवल catalog के तय functions को जोड़ता है। चेन पर उदाहरण और खाली इनपुट चलते हैं। रिपोर्ट में code digest और 5/5 जाँच सही हों तभी सेव की पुष्टि आती है।
>
> **v3.9.0** · [Tool Manager & Personal Plugin Store](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · Store के हर Add पर असली function, दो synthetic cases और पाँच ज़रूरी जाँचें चलती हैं। `tests/plugin_panel_ui.py` packaged sandbox भी चलाता है। [लाइव रिकॉर्ड](../PROJECT_HANDOVER.md)
> **रोडमैप संदर्भ:** [AI_HANDOVER/ROADMAP/Jasmine-Developer-Guide.md](ROADMAP/Jasmine-Developer-Guide.md) · [PROJECT_HANDOVER.md](../PROJECT_HANDOVER.md)

---

## 1. क्या बनाया गया है?

### A. `#18 Sandbox / Test Mode` (`source/electron/services/sandbox/{isolated-runner.js,sandbox-worker.cjs}`)
- **वास्तविक अलग चाइल्ड-प्रोसेस आइसोलेशन (`child_process.spawn`, `shell: false`):**
  - **शून्य होस्ट पर्यावरण (`env: {}` + वर्कर के अंदर `process.env` पूरी तरह साफ़):** कोई भी `GEMINI_API_KEY`, `APPDATA`, `USERPROFILE` या निजी कुंजी अंदर नहीं जाती (`envKeysCount === 0`)।
  - **नेटवर्क पूरी तरह बंद:** `http`, `https`, `net`, `tls`, `dgram`, `dns`, `http2`, `child_process`, `worker_threads` व वैश्विक `fetch`/`WebSocket` अवरुद्ध (`ERR_SANDBOX_MODULE_BLOCKED`)।
  - **केवल अस्थायी नकली फ़ोल्डर (`os.tmpdir()/jasmine-sandbox-*`):** सिंथेटिक फ़िक्सचर के बाहर किसी भी होस्ट/प्रोफ़ाइल फ़ाइल को पढ़ने या लिखने पर `ERR_SANDBOX_FS_BLOCKED`; रन समाप्त होते ही अस्थायी फ़ोल्डर हट जाता है।
  - **सख्त समय व मेमोरी सीमा:** डिफ़ॉल्ट `2500 ms` (अधिकतम `8000 ms`) हार्ड टाइमआउट, `64 KB` आउटपुट कैप व `--max-old-space-size=128`।
  - **Fail-Closed सुरक्षा:** यदि सैंडबॉक्स रनटाइम उपलब्ध नहीं है तो कभी लाइव होस्ट पर कोड नहीं चलता — सीधे `sandboxAvailable: false` लौटता है।

### B. `#10 Automatic Testing` (`source/electron/services/sandbox/auto-tester.js`)
- **अनिवार्य टेस्ट और सख्त Install Gate (`evaluateInstallGate`):**
  1. `sandbox_available`: सैंडबॉक्स रनटाइम की उपलब्धता।
  2. `static_safety`: सिंटैक्स (`vm.Script`), निजी डेटा/सीक्रेट (`studio/rules.privateText`) और प्रतिबंधित मॉड्यूल की जाँच।
  3. `sandbox_functional`: सिंथेटिक टेस्ट केस का अलग सैंडबॉक्स में निष्पादन।
  4. `private_files_untouched`: लाइव/निजी सेंटिनल फ़ाइलों का SHA-256 पहले व बाद में 100% अपरिवर्तित रहना।
- **कड़ा नियम:** अनुपलब्ध सैंडबॉक्स, छूटा हुआ (`skipped`) या अवरुद्ध (`blocked`) या विफल (`failed`) या टाइमआउट हुआ कोई भी ज़रूरी टेस्ट **इंस्टॉल को स्वतः रोक देता है (`canInstall: false`)** — छूटा हुआ टेस्ट कभी पास नहीं माना जाता।
- रिपोर्ट्स `<userData>/sandbox-test-reports.json` में सैनिटाइज़्ड रूप में सहेजी जाती हैं; FaceLock या Sign-out पर सभी रिपोर्ट्स छिप जाती हैं।

### C. डेस्कटॉप Tray विंडो व Capability Registry
- **Tray विंडो:** System Tray → **Sandbox & Automatic Testing** (`source/electron/services/sandbox/panel-*`, `sandbox: true`, `connect-src 'none'` CSP, `textContent`-only DOM, reversible **Classic Summary** fallback) — जिसमें 1-क्लिक **✅ Safe Synthetic Tool Test** और **🛡️ Blocked Escape Test** डेमो बटन शामिल हैं।
- **Capability Registry (`capabilities/registry.js`):** `builtin:sandbox_testing` जोड़ा गया; चैट में `"Sandbox status batao"` पूछने पर बिना क्लाउड कॉल के स्थानीय उत्तर मिलता है।
