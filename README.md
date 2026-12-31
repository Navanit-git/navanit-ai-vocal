# nAvanIt AI Vocal

English voice typing for Chrome and Brave. The extension runs TinyASR locally in a Web Worker and previews speech before inserting the final text at the cursor.

## Install version 1.0.0 locally

1. Download the repository ZIP and extract it, or clone this repository.
2. Open `chrome://extensions` or `brave://extensions` and enable Developer mode.
3. Select **Load unpacked** and choose the [extension](extension/) folder containing `manifest.json`.
4. Open the extension settings and enable microphone access. Refresh any already-open website tabs.
5. Focus a text field, click the green microphone and wait for Listening. **Stop** inserts the transcript. **Escape** cancels. The default shortcut is Ctrl+Shift+Y (Command+Shift+Y on macOS) when available.

No build step, server or API key is needed. The WebAssembly runtime and both model files are included.

## Scope and privacy

Standard text inputs, textareas and compatible editable regions on ordinary HTTP and HTTPS pages are supported. Embedded frames and some custom editors are unsupported. Switching tabs cancels capture. Each session is limited to five minutes.

Recognition runs on the device. A website can read text once inserted. See the [privacy policy](https://navanit-git.github.io/navanit-ai-vocal/privacy.html).

## Source

- [Editor controls and insertion](extension/content/dictate.js)
- [Background routing](extension/background.js) and [offscreen capture](extension/engine.js)
- [Audio processing](extension/audio/) and [TinyASR streaming inference](extension/inference/)
- [Third-party notices](extension/notices.txt) and [Apache 2.0 license for TinyASR](extension/Apache-2.0.txt)

The root privacy.html is published through GitHub Pages. Keep it aligned with the policy bundled inside the extension.
