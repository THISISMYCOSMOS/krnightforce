# Fonts embedded in the plan map

plan-map.mjs inlines these files into the page as data URLs, so the map renders the same offline and when the HTML file is moved. Both are under the SIL Open Font License 1.1 (license files beside them). The files are unmodified copies from the published packages.

| File | Source |
| --- | --- |
| Outfit-latin.woff2 | npm `@fontsource-variable/outfit` 5.3.1, `files/outfit-latin-wght-normal.woff2` (Midnight brand font) |
| JetBrainsMono-latin.woff2 | npm `@fontsource-variable/jetbrains-mono` 5.3.1, `files/jetbrains-mono-latin-wght-normal.woff2` |

Body text, Korean included (`PROOFKIT_LANG=ko`), uses the system font stack; no Korean font is embedded.
