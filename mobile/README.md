# Jasmine Mobile Remote (Browser PWA + Cloudflare)

20 दिसंबर · [2F · दोनों कॉपियाँ](../AI_HANDOVER/INTERFACE_AUDIT_AND_PLAN.md) · मोबाइल में नेटवर्क कटने और लौटने पर हिंदी draft, और अनुमति हटने पर offline व्यवहार का परीक्षण। मुख्य ऐप, Worker और APK की मोबाइल कार्यविधि नहीं बदली।

v3.11.0 का Desktop Bridge साधारण टेक्स्ट में समय, तारीख़ और छोटे हिसाब पहले स्थानीय रूप से हल करता है। Gemini और फ़ोन के लिए आवाज़ बनाने के प्रयास भी लैपटॉप की [दैनिक सीमा](../AI_HANDOVER/API_COST_MANAGER_AND_SMART_MODEL_ROUTER.md) में गिने जाते हैं।

Desktop पर नाम बदलने और Edit / Regenerate के बाद फोन में वही चैट खोलकर जाँचें। [Project Test में जाँच की सूची](../AI_HANDOVER/PENDING_TESTS.md) देखें।

Jasmine AI ka mobile access ab **100% Browser PWA + Cloudflare Remote** architecture par chalta hai. Purana Flutter Android APK aur uske build caches hata diye gaye hain — ab phone par **Chrome / Safari** se hi bina kisi APK install ya rebuild ke seedhe voice call, chat, PDF/file reading, live laptop screen control aur PC control chalta hai.

> Technical protocol, WebSocket actions, HTTP routes aur voice-sync details ke liye [MOBILE_ARCHITECTURE_AND_API.md](MOBILE_ARCHITECTURE_AND_API.md) dekhein.

---

## Architecture Overview

```mermaid
flowchart LR
  Phone["Phone Chrome / Safari PWA\n(source/electron/pwa)"] <-->|"HTTPS / WSS"| Worker["Cloudflare Worker\n(remote/jasmine-remote/worker.mjs)"]
  Worker <-->|"VPC Service Binding\n(cloudflared tunnel)"| Bridge["Desktop MobileBridge\n(127.0.0.1:18765)"]
  Bridge <-->|"Desktop IPC & Tools"| Desktop["Jasmine AI Desktop\n(Voice Beta + Gemini + Windows Control)"]
```

- **Local Wi-Fi ya Remote 4G/5G:** Ghar par LAN/HTTPS par aur bahar se Cloudflare Worker URL (`https://<your-worker>.workers.dev/remote`) par same PWA kaam karta hai.
- **No Mobile Login / No APK Rebuild:** Pairing QR code scan karne ke baad Desktop par sirf **1 baar 6-digit approval** (`phone-approval.js`) deni hoti hai. Uske baad phone `deviceSession` ke saath auto-reconnect karta hai.

---

## Daily Use Guide (Phone & Laptop)

> [Project Test की जाँच](../AI_HANDOVER/PENDING_TESTS.md) के लिए ट्रे से चलती कॉपी Quit करके केवल `Open Jasmine AI - Project Test.lnk` खोलें। दोनों कॉपियाँ एक ही प्रोफ़ाइल इस्तेमाल करती हैं। [मौजूदा बिल्ड और नतीजे](../PROJECT_HANDOVER.md) देखें।
>
> **Cloudflare Worker (`cc4032b7-d2c1-4685-aaec-a913b72331db`) लाइव है (`4xxx` close-code forwarding सहित) · Project Test और Installed Desktop दोनों में मोबाइल v9 है। [बिल्ड की स्थिति](../PROJECT_HANDOVER.md#desktop-sync-0c880dc2)** — फ़ोन पर पुराना टैब रीलोड करें। अगले दिन (>12h बाद भी) फ़ोन संदेश आपकी confirmed Desktop chat में जाते हैं, first-save race व external disk-merge overwrite ठीक हैं, Built-in Merge Chats लाइव है, और archived chats पर फ़ोन कभी नहीं लिखता। सेव विफल होने पर त्रुटि उसी फ़ॉर्म के नीचे दिखती है और ड्राफ्ट बचता है। समय पूरा होने पर रिमाइंडर चारों टैब के ऊपर दिखता है।

1. **Laptop par Jasmine start karein:**
   - सामान्य उपयोग के लिए Desktop शॉर्टकट से Jasmine AI खोलें। अलग से Project Test जाँचना हो तो ऊपर दिया शॉर्टकट इस्तेमाल करें। एक साथ दोनों कॉपियाँ न खोलें।
   - Cloudflare tunnel chalane ke liye Windows par `cloudflared` service active honi chahiye.
2. **Phone Connect / Pair karein:**
   - Laptop Jasmine **Settings -> Jasmine Remote** mein dikhe **QR code** ko phone camera se scan karein (ya **Copy Pair Link** browser mein kholein).
   - Phone aur Laptop par 6-digit code match karke Desktop popup par **Allow this phone** click karein.
   - Chrome/Safari menu se **Add to Home Screen / Install App** karke isse standalone app ki tarah use karein.
3. **Mobile Features:**
   - **Talk:** Hinglish/Hindi chat (XSS-safe **Rich Markdown**: code blocks + 1-tap `Copy`, bold, inline code, bullet lists), **Desktop Chats & Projects Switcher** (`+ New` और project-scoped chats सीधे phone से, Desktop custom instructions + files auto-sync), Mic recording (cancel button `×` ke saath), AI replies par 1-tap `Copy`, Camera/Gallery photo analysis, aur **`+ -> Ask About File (PDF / TXT)`** (seedhe PDF/text padh kar jawab).
   - **Live Call (`Call` button):** Hands-free earbuds conversation (adaptive Bluetooth noise-floor VAD), Desktop character/voice sync (`Jasmine` `Aoede` / `Jarvis` `Charon`, `gemini-4-live` / `gemini-3.8-flash-tts`), **Pocket Mode** (`Double-Tap to Unlock`), `Hide` (background call timer pill), Earbud `MediaSession` controls, aur rolling 3-turn transcript log.
   - **Screen:** Live screen preview (`Snap` / `Live Stream`), **Fullscreen**, Zoom (`1x–2.5x`), Touch click / Double / Right / Trackpad cursor, remote typing aur keyboard shortcuts.
   - **Control:** Laptop CPU/RAM/Battery status, Quick Launch Apps & URLs, Volume/Media/Power controls (confirmation dialog ke saath), Open Windows, Processes, PowerShell command runner, Clipboard Sync, Notes/Tasks/Reminders.
   - **Files:** `Downloads\Jasmine Mobile` ke saath upload/download, silent upload toggle (`Keep out of Chat`), search filter, `Find PC File` shortcut, aur **`Remove`** button (`delete_file` strictly shared folders tak limited).

---

## Important Files Map

| Area | Path | Purpose |
|---|---|---|
| Dedicated Mobile Docs & Launcher | `mobile/` | Yeh guide (`README.md`), API spec (`MOBILE_ARCHITECTURE_AND_API.md`), aur `Start-Jasmine-Remote.cmd` |
| Mobile Browser PWA | `source/electron/pwa/` | `index.html`, `app.js`, `styles.css`, `sw.js`, `manifest.webmanifest`, `icon.svg` |
| Desktop Bridge Server | `source/electron/services/mobile-bridge.js` | HTTP/WS server, pairing, Gemini chat, Live/TTS voice sync, screen capture, PC actions, file sharing |
| Desktop Voice Config | `source/electron/services/voice-beta-manager.js` | Desktop active character (`getActiveCharacter()`) aur `live` / `tts` mode sync |
| Cloudflare Worker & Tunnel | `remote/jasmine-remote/` | `worker.mjs`, `wrangler.jsonc`, `worker.test.mjs`, `local-verifier.html`, `Start-Jasmine-Remote.cmd` |
| Approval Security Helper | `source/electron/services/phone-approval.js` | 1-time 6-digit pairing verification & fail-closed checks |
| Mobile Automated Tests | `tests/mobile-*.test.cjs`, `remote/` | PWA E2E, Chat History Sync, Tunnel QR, Approval, aur Worker security tests |
| Legacy Signing Archive | `Previous-Updates/Legacy-Android-Signing/` | Purane Android build ka archived release keystore (`AGENTS.md` policy ke mutabiq safe backup) |

---

## Project Test पर फ़ोन की जाँच

Jasmine Remote v9 में चुनी चैट की हिस्ट्री मिलती है। प्रोजेक्ट निर्देश, फ़ाइल अंश और रिकॉर्डिंग उसी चयन तक सीमित हैं। फ़ोन का स्विच लैपटॉप के खुले ड्राफ्ट को अपने आप नहीं बदलता। लैपटॉप से अगला स्पष्ट चयन फ़ोन पर आता है। ऐप बदलने पर खुले फ़ोन टैब रीलोड करें। [कॉल और चैट जाँच](../AI_HANDOVER/AUDIT_FIXES.md) नमूना डेटा पर करें।

## Instructions for Next AI (Handover Prompt)

Agar aap kisi naye AI ko is Mobile Remote system par kaam de rahe hain, toh pehle ye prompt aur files padhne ko kahein:

> Jasmine AI ke Mobile Remote (Browser PWA + Cloudflare Worker) par kaam karna hai. Pehle `AGENTS.md`, `PROJECT_HANDOVER.md`, `mobile/README.md` aur `mobile/MOBILE_ARCHITECTURE_AND_API.md` padho. Purana Flutter APK hata diya gaya hai, isliye dubara APK mat banana. Kisi bhi change ke baad `source/electron/pwa/sw.js` ka `CACHE_NAME` bump karo, `node --check` aur mobile/full Node test suite pass karo, `Rebuild-Project-Test-App.bat --quiet` chalao, aur user ke bolne par installed Desktop app update karo. Worker deploy karte waqt `wrangler deploy -c remote/jasmine-remote/wrangler.jsonc --keep-vars` use karo taaki `PAIR_SHA256` secret aur `JASMINE` VPC binding safe rahe.
