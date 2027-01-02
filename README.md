# nAvanIt AI Vocal

English voice typing for Chrome and Brave, using TinyASR on your device.

## Install version 1.0.1 locally

1. Download and extract this repository, or clone it.
2. Open `chrome://extensions` or `brave://extensions` and turn on Developer mode.
3. Select **Load unpacked** and choose the [extension](extension/) folder containing `manifest.json`.
4. Refresh any open website tabs. Focus a text field and click the green microphone.
5. If asked, allow microphone access in the setup window, then return to the same field. If dictation does not start automatically, click the microphone again.

Words appear as you speak. **Stop** finishes dictation; **Escape** attempts to cancel it. The shortcut is Ctrl+Shift+Y (Command+Shift+Y on macOS) when available.

No build step, account, API key or inference server is needed. The WebAssembly runtime and models are included.

## Changes in 1.0.1

- Dictate in compatible embedded editors, including TinyMCE in Confluence. The microphone follows the focused frame.
- If you move the cursor or change the field during dictation, the extension can offer the full transcript for copying. Check for words already inserted before pasting.
- If recognition falls about 12 seconds behind, capture stops and the extension finishes processing the audio already queued.

## Scope and privacy

The extension supports compatible text and search inputs, textareas and rich-text editors on ordinary HTTP and HTTPS pages, including supported embedded frames. Some custom editors and browser-restricted pages may not work. Only one recording can run at a time; switching tabs stops it. Each recording is limited to five minutes.

Recognition runs on the device. A website can read text inserted into its editor. See the [privacy policy](https://navanit-git.github.io/navanit-ai-vocal/privacy.html).

## Source

- [Editor controls and insertion](extension/content/dictate.js)
- [Background routing](extension/background.js) and [offscreen capture](extension/engine.js)
- [Audio processing](extension/audio/) and [TinyASR streaming inference](extension/inference/)
- [Third-party notices](extension/notices.txt) and [Apache 2.0 license for TinyASR](extension/Apache-2.0.txt)

The root privacy.html is published through GitHub Pages and matches the policy bundled inside the extension.
