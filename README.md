# TabyCat

A Chrome browser extension prototype for tab management and recovery.

## Run Locally (Unpacked)

1. Download or clone this repository so `manifest.json` is in the root folder.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `TabyCat` folder.
5. Open the extension popup or test pages (`recovery.html` / `recovery-test.html`) to verify it loads.

## Project Files

- `manifest.json` — Extension configuration and permissions
- `background.js` — Background service worker logic
- `page.js` & `watch.js` — Page/tab monitoring scripts
- `popup.html`, `popup.css`, `popup.js` — Extension popup UI
- `recovery.html`, `recovery.css`, `recovery.js`, `recovery-test.html` — Recovery view and test page

## Play / Release
- Releases: https://github.com/batcat505/TabyCat/releases
