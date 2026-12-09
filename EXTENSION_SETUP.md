# Chrome extension setup

1. Extract `NotePilot-Chrome.zip`.
2. Open `chrome://extensions` in Chrome 116 or later, enable Developer mode, and choose **Load unpacked**.
3. Select the extracted folder containing `manifest.json`.
4. On the tab you have permission to record, open NotePilot's popup, check consent, and choose **Start tab capture**.
5. Reopen the popup and choose **Stop**. Use **Download WebM** to keep a standalone copy.
6. Open NotePilot and use **New session → Upload media** to transcribe the saved file.

To include your microphone, open **Set up microphone** first, return to the capture tab, and enable **Include microphone**. To transfer directly after stopping, open the NotePilot workspace separately, enter its exact localhost or Render origin and choose **Send to NotePilot**. Keep the pending recording until import finishes. Browser shutdown can interrupt or clear the pending capture. Live recording and transfer are still pending verification.