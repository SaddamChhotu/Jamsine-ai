# Tool Update Assistant और Smart Rollback · #52 और #11

20 दिसंबर · यह सुविधा v3.14.0 में Project Test और Installed Desktop दोनों पर है। [पैच की पुष्टि](../PROJECT_HANDOVER.md) और [मालिक के बचे परीक्षण](PENDING_TESTS.md) देखें।

## पहले क्या देखें

ये अपडेट व्यक्तिगत टूल के हैं। पूरा Jasmine ऐप अलग [Update Manager](UPDATE_MANAGER.md) से जाँचा जाता है। इस रिलीज़ में चार स्थानीय टेक्स्ट प्लगइन और AI Tool Builder के JPEG प्रीसेट के लिए v1.0.0 से v1.1.0 और वापस जाने का विकल्प है। सभी विकल्प ऐप में पहले से मौजूद हैं। कोई बाहरी डाउनलोड, नया अधिकार या मॉडल शुल्क नहीं है।

1. **Tray → Tool Manager → My tools** खोलें। किसी चालू टूल पर **Update available** खोलें। पुराने और नए वर्ज़न, बदलाव, अनुमति, निर्भरता और पैकेज का SHA-256 देखें।
2. **Test & review** से अपडेट में छह और वापसी में पाँच अनिवार्य sandbox जाँच और नमूना चलाएँ। JPEG टूल के लिए कृत्रिम फ़ोटो पर Python वर्कर भी चलता है। विफल जाँच पर पुराना टूल बना रहता है। Desktop की पुष्टि में नतीजा और हैश देखकर ही **Apply tool update** दबाएँ। Cancel से वर्ज़न नहीं बदलता।
3. पहले से बनी फ़ाइलें सुरक्षित रहती हैं। फ़ोटो टूल के नए वर्ज़न में `sun-copy-200KiB.jpg` जैसा नाम बनेगा। 4 बाइट से छोटी फ़ाइल पहले ही छूटेगी। Voice के लिए दोबारा कनेक्ट करें।
4. वापस जाने के लिए **Restore → Test & restore** चुनें। पुराना संस्करण जाँच पास करने के बाद **Restore previous tool** की पुष्टि करें। पुराना नामकरण वापस आता है। बाद में बदली गई फ़ोटो भी नहीं छुई जातीं। लाइब्रेरी खराब हो तो [पहले उसे ठीक करें](TOOL_DEPENDENCIES_AND_HEALTH.md)। Remove से स्थानीय टूल और उसकी वर्ज़न पसंद हटती है।

## विफल होने पर

यदि किसी अनिवार्य जाँच या पुष्टि में दिक्कत आए तो **Refresh** दबाकर चालू संस्करण देखें। जाँच में विफल उम्मीदवार जोड़ा नहीं जाता। सेव के बाद पढ़ने में गड़बड़ी पर ऐप पहले जाँचता है कि किसी और ने रिकॉर्ड तो नहीं बदला। उसी रिकॉर्ड पर ही पुराना टूल बहाल होता है। पूरी सूची पढ़ने में दिक्कत हो तो पहले उसकी सुरक्षित प्रति रखें। जाँच के लिए असली लाइब्रेरी या फ़ाइलें न हटाएँ।

## टेक्स्ट में अंतर

| टूल | v1.1.0 में बदलाव |
|---|---|
| Word Count | ज़ीरो-विथ स्पेस दो शब्दों को अलग करता है। |
| Clean Spacing | ज़ीरो-विथ स्पेस को भी सामान्य स्पेस बनाता है। |
| Character Count | Unicode code point गिनते समय पूरी सूची बनाने की ज़रूरत नहीं है। |
| Unique Lines | पुराने Mac के अकेले CR वाले लाइन ब्रेक भी पहचानता है। |

स्थानीय स्किल के क्रम में मूल v1.0.0 का व्यवहार बना रहता है। मनमाने कोड, बाहरी पैकेज, मॉडल के निर्देश या किसी नई अनुमति को यह सुविधा स्वीकार नहीं करती।

## तकनीकी जाँच

- `services/plugins/tool-updates.js` builds a host-defined candidate and runs independent sample checks. The existing `plugins:change` handler accepts only the tool identity, proposed digest, action and revision for version changes. The host rechecks the current project, session, Stop, tool, runtime and a single-use install grant. Approval expires after five minutes.
- The original approved record remains intact. An optional `release` selects the new host-defined version by digest. A missing or invalid selector falls back to the baseline. A successful switch rotates the Voice handle. On failed readback, the previous record is restored only if the write still matches. A conflicting later edit is preserved. One prior version is retained.
- `tests/plugin-store.test.cjs` and `tests/photo-builder.test.cjs` cover cancellation, failed verification, invalid selectors, replay, all bundled upgrades, stale runtime and output preservation. `tests/plugin-panel-host.cjs` checks the packed UI in a temporary profile. See [verification](VERIFY.md) and [live build](../PROJECT_HANDOVER.md).
