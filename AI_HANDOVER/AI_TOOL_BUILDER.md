# AI Tool Builder · #43 · v3.12.0

20 दिसंबर · [इंटरफ़ेस 2E](INTERFACE_AUDIT_AND_PLAN.md) · Project Test। Studio में कम चौड़ाई और keyboard focus की जाँच। generation और उपयोगकर्ता की recipes यथावत हैं। [ऑफ़लाइन जाँच](VERIFY.md)

**v3.14.0** · [Tool Update Assistant और Smart Rollback](TOOL_UPDATES_AND_SMART_ROLLBACK.md) · अपडेट का अंतर देखें और बिना आउटपुट बदले पुराना टूल बहाल करें।

**v3.13.0** · [Tool Dependency Manager और Tool Health Monitor](TOOL_DEPENDENCIES_AND_HEALTH.md) · निर्भरताएँ देखें और Check sample चलाएँ।

इस रिलीज़ में एक तरह का नया टूल बना सकते हैं। चुनी हुई PNG या JPEG फ़ोटो की JPEG कॉपियाँ बनती हैं। हर टूल की अपनी अधिकतम फ़ाइल साइज़ और न्यूनतम JPEG क्वालिटी है। अलग से कोई लाइब्रेरी डाउनलोड नहीं होती।

## Desktop या Project Test में आज़माएँ

1. रोज़ाना इस्तेमाल के लिए Desktop पर `Jasmine AI` खोलें। Project Test चलाना हो तो पहले खुले Jasmine को Tray → Quit से बंद करके `Open Jasmine AI - Project Test.lnk` खोलें। Tray → Tool Manager → AI Tool Builder चुनें।
2. 200 KiB और क्वालिटी 75 से शुरू करें। **Build & test sample** दबाएँ। Voice पर “Jasmine, 200 KiB का फोटो छोटा करने वाला टूल बनाओ” भी नमूना खोल सकता है। बोली गई संख्या और यूनिट स्क्रीन पर जाँचें।
3. नमूना, पहले और बाद के बाइट, टेस्ट, कोड और पैकेज का SHA-256 देखें। **Review & install** से Desktop पर इसी टूल की पुष्टि करें। ड्राफ़्ट पाँच मिनट के लिए है। सेटिंग बदलने या ड्राफ़्ट हटाने पर नया नमूना चलाएँ।
4. **My tools → Choose photos** में 1–20 फ़ोटो और अलग आउटपुट फ़ोल्डर चुनें। पहले दो गैर-निजी नमूने इस्तेमाल करें। सूची और गंतव्य देखकर ही **Create JPEG copies** मंज़ूर करें। Cancel पर कॉपी नहीं बनती।
5. बनी और छूटी फ़ोटो की संख्या व कारण देखें। मूल फ़ोटो और पहले से रखी कॉपी जाँचें। एक ही नाम मिलने पर `name-copy.jpg` के बाद `name-copy-2.jpg` जैसा नया नाम मिलता है। Stop आगे का काम रोकता है। पहले से बनी कॉपियाँ बनी रहती हैं।

## सीमाएँ

- एक KiB में 1,024 बाइट होते हैं। सीमा 16–4,096 KiB है। क्वालिटी 60–95 में पाँच के अंतर पर चुनें। क्वालिटी 95 से शुरू होकर पाँच-पाँच घटती है। तय न्यूनतम तक भी फ़ाइल बड़ी हो तो वह छूटती है। हर कॉपी का मूल से छोटा होना ज़रूरी नहीं है।
- प्रति फ़ाइल अधिकतम 20 MiB, 16 मेगापिक्सेल और एक दिशा में 12,000 पिक्सेल। केवल एक फ़्रेम। ओरिएंटेशन सुधरता है, पिक्सेल घटाए नहीं जाते। पारदर्शी भाग सफ़ेद हो जाते हैं और मेटाडेटा हटता है। JPEG में कुछ विवरण खो सकते हैं।
- अधिकतम आठ स्थानीय प्रीसेट। एक जैसे विकल्प पर मौजूदा टूल देखें। Disable या Remove से बनाई गई फ़ोटो नहीं हटतीं। कॉपियों के लिए स्वचालित Undo उपलब्ध नहीं है।
- अगली Voice कनेक्शन पर जगह होने पर सक्रिय प्रीसेट उपलब्ध होते हैं। कुल 40 टूल की सीमा लागू है। आवाज़ से सिर्फ़ Desktop पैनल खुलता है। टूल इंस्टॉल करने और फ़ोटो चलाने की मंज़ूरियाँ अलग हैं। लोकल प्रोसेसिंग ₹0 है। Voice सेवा का खर्च अलग हो सकता है।
- मनमाना कोड, ऑनलाइन प्लगइन, निर्भरता डाउनलोड, चैट में फ़ाइल पथ देकर चलाना और टेक्स्ट टूल के साथ जोड़ना इस संस्करण में उपलब्ध नहीं हैं।

## Implementation and verification

- `services/studio/workshop.js` generates a fixed plan and cases. `services/plugins/photo-builder.js` checks the canonical package, sample, hash, dependencies, session, project, revision, Stop and fresh grants. The installer saves approved presets in `photo-tools-v1.json` under userData. The draft stays in memory.
- `plugins:photo` is restricted to the Tool Manager frame. Native dialogs select files and the destination. The sandbox tests the generated plan with byte counts. `photo-codec.js` sends bytes to the bundled `jasmine_voice/photo_batch.py` worker using Pillow 12.3.0. A changed worker requires review of its digest. The worker has no user paths. Only the host writes copies with exclusive creation.
- Run `node --test tests/photo-builder.test.cjs tests/plugin-store.test.cjs`, then the [verification suite](VERIFY.md). The synthetic 360 × 208 PNG demo at 200 KiB produced an 11,506-byte JPEG at Q95 from 224,982 bytes on the tested runtime. The five-input fixture checks three saved and two skipped. The Electron test supplies synthetic dialog selections. Verify real Voice and Desktop dialogs separately.
- [Tool Manager](TOOL_MANAGER_AND_PERSONAL_PLUGIN_STORE.md) · [Pending checks](PENDING_TESTS.md) · [Current release state](../PROJECT_HANDOVER.md)
