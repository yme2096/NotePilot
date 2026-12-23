# AI provider and real recording checkpoint (2026-12-23)

**Release status: blocked. No deployment, database changes or extension publication.**

## Evidence

The private uploaded 15.06-second Chrome Opus recording decoded with FFmpeg independently of NotePilot: mono 48 kHz → 240,960 finite float32 samples at 16 kHz, RMS 0.0841, peak 0.976. The user confirmed English speech about NotePilot. No verbatim human reference is available. Independent Chromium AudioContext decoding returned exactly 240,960 samples, 16 kHz, mono, zero nonfinite values, RMS 0.084034, peak 0.973625. Correlation with FFmpeg PCM was 0.9999196 at zero sample lag. This provides direct evidence against browser resampling/PCM conversion being the source of the failure. Independent Vosk Indian English small model (non-Whisper) also returned unrelated text; not a viable replacement.

Whisper Tiny/Base/Small ONNX, Faster-Whisper Base/Small/Medium, and now CPU int8 Distil Large-v3, Turbo and full Large-v3 failed to recover that topic. Turbo repeated unrelated sentences both with and without Silero VAD. The entire clip was submitted in one call (no browser windows or workers); this reproduces the failure *class* independently of duplicate buffer processing. High-pass filtering at 80/150/250 Hz with compression did not rescue recognition. Full Large-v3 also produced unrelated conversation, with or without Silero VAD (4.57–5.87 s inference, peak RSS ~3.00 GiB). Therefore the hosted Large-v3 candidate is not assumed to fix this specific recording. This establishes recognition failure on the input and insufficient prior validation; it does not establish why the audio is difficult or that the original reported exact sentence was generated from this identical clip.

New Faster-Whisper Turbo CPU int8, 4 threads, 3 FLEURS validation clips/language, beam=5, VAD, explicit language, no previous text:
| Language | Mean WER | Mean grapheme CER | Per-clip inference |
|---|---:|---:|---|
| English (US) | 10.45% | 3.41% | 2.79–2.98 s |
| Hindi | 35.61% | 16.10% | 3.82–4.10 s |
| Telugu | 73.93% | 47.39% | 3.27–4.68 s |

Peak process RSS ~1.61 GiB for the public benchmark; separate sequential Distil/Turbo private test peaked ~2.20 GiB. Download and model loading excluded from inference time. This is a small benchmark on a Linux CPU, not the user's Windows laptop. No Indian English or mixed-language acceptance claim. Target WER <=15% English and <=25% Hindi/Telugu; Hindi and Telugu failed. The private clip's WER is unavailable.

Reproduce locally: install FFmpeg and Python faster-whisper, then:
```sh
python scripts/benchmark-faster-whisper.py --model turbo > results.jsonl
python scripts/benchmark-faster-whisper.py --model turbo --audio /path/to/private.weba --language en
```
Compute WER / grapheme CER using web/src/quality-metrics.ts against the emitted reference/hypothesis. Do not commit the private audio or private transcription.

## New candidate: stronger optional online AI

- Private browser processing remains default. The installed Transformers.js version explicitly falls back to English when language is omitted; automatic/mixed detection is offered only for the optional Groq engine, not misrepresented as local support. Experimental Large-v3 Turbo model is available to retry locally (large download, unverified in browser).
- Groq Free BYOK: Whisper Large-v3 and GPT-OSS 120B. The candidate is not yet quality-certified. User must confirm Free plan, enter their key in the UI (session memory only), and approve each audio/transcript transfer. Groq direct HTTPS requests do not use NotePilot servers or store the API key; never silently fall back to paid processing.
- 16-kHz mono WAV with 5-minute overlapping windows; midpoint ownership; silence not uploaded; timestamp and no-speech checks. Free-plan account quotas can interrupt long recordings; the previous outputs and original media remain intact. No automatic billing or paid retry. Free tier availability/limits can change; user must verify their account. The app cannot verify billing settings programmatically.
- Notes use bounded source sections, mode-specific prompts, timestamp and quantity checks, lexical topic relevance, no incomplete response accepted. These checks are not a guarantee of factual correctness.
- Source excerpts explicitly labeled extractive. Empty notes cannot be exported as if generated. Manual segment addition/removal is available; all audio transcripts require explicit review before notes because plausible but wrong transcripts cannot be automatically verified. Genuine repetitions can be explicitly confirmed; stale notes are flagged.
- Public provider docs: https://console.groq.com/docs/speech-to-text and https://console.groq.com/docs/rate-limits.

## Verification

41 automated tests passed and frontend production build passed locally. Browser contract test passed with real public JFK audio **and mocked Groq responses**: declined consent sends zero API calls, original playback persists, retry creates timestamped transcript, notes preserve the simulated topic, exact Markdown export, quota failure retains prior outputs, reload resets provider/key and preserves session. This is NOT live API accuracy evidence.

Live Groq evaluation requires a user-owned Free-plan key and explicit consent for the private audio, neither of which is present in the test environment. Recovering the exact original speech also requires confirming the correct recording/working microphone by listening to the actual audio and supplying a reference or new recording. No private audio was sent to Groq. Existing real-model browser CI quality gates remain in place; they must pass, including notes and multilingual gates, before production deployment. Never treat successful mocks as actual AI quality.

Cost incurred: 0 INR.
