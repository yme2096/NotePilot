# Architecture

```mermaid
flowchart TD
  A["Microphone, browser tab or file"] --> B["Web Audio decode and resample"]
  B --> C["Whisper worker"]
  C --> D["Transcript segments"]
  E["Pasted transcript"] --> D
  D --> F["Extractive notes and passage search"]
  D --> G["IndexedDB"]
  F --> G
  G -->|"Explicit cloud save"| H["Spring Boot API"]
  H --> I["PostgreSQL"]
```

The extension records tab audio in an offscreen document and downloads WebM for import. The browser decodes media, renders 16 kHz mono PCM and sends it to a Web Worker. Whisper processes 120-second windows with internal overlaps. UI progress and timestamped chunks stream back to the workspace. The UI commits notes and transcripts locally as they change. The server serves the production web build and handles explicit cloud copies. The server receives no media blobs.

The selected speech model runs on CPU through WASM. Core notes and retrieval use extractive algorithms and run in the browser. Meeting classifications use English phrase patterns and require user review.