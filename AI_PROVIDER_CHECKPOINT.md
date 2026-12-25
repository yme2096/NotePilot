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


## 2026-12-24 repair: English Parakeet and real-speech evidence

Release status: **BLOCKED — DO NOT MERGE OR DEPLOY** until the private regression recording and comprehensive factual notes pass.

### Recognition
- Browser English candidate uses pinned Parakeet TDT 0.6B v2 int8 ONNX (`istupakov/parakeet-tdt-0.6b-v2-onnx@13288b36e8b7a7e90d46f10cae60d9c5ec7b1d45`), ONNX Runtime Web 1.31.1, onnx-asr-web 0.1.3, WASM single-thread. Original PCM remains browser-local. First model download ~650 MB, no GPU required.
- 28-second core windows with two-second overlap. Word midpoint ownership gives each word one window; genuine repeats are preserved. Silent windows do not invoke model. Missing coverage, blank results, and timestamp defects prevent notes.
- Actual browser Chromium, running the real model with a locally cached copy of model files: JFK public-domain speech WER 0% (9.98 s including load); FLEURS en_us validation row 0 WER 0% (3.83 s); user's 15.06-second clip returned zero words after 7.98 s, retained original, and explicitly warned. This is safer than unrelated hallucinations but **not an accurate transcription** of the user's intended spoken explanation.
- Independent native Sherpa ONNX int8 Parakeet v2: JFK 0%; six FLEURS en_us validation clips mean per-clip WER 9.40% (0, 12.12, 14.29, 30, 0, 0). 0.15–0.68 s inference per clip; peak RSS 989632 KiB. Proper-name failures remain.
- Distinct continuous LibriSpeech test-clean utterances (470 unique utterances, OpenSLR dataset, manually transcribed references; concatenated sorted utterance IDs, 16 kHz mono, final ~15.4 s silence). Native model, four CPU threads: 30 min prefix 198 complete utterances, 4591 ref words, 3.22% WER; 60 min 10033 ref words, 3.94% WER, 207.79 s inference, peak RSS 1847252 KiB. These numbers are native CPU, not production browser metrics. Read speech is not Indian-accent spontaneous meetings.
- WER computed using Levenshtein word edit distance after lowercase ASCII alphanumeric tokenization, no punctuation. Exact human transcript for private clip unavailable; no WER fabricated.
- FFmpeg/Chromium PCM agreement from prior checkpoint makes decoding corruption unlikely. Independent recognition engines cannot recover clip; source intelligibility/capture remains unconfirmed. Fresh microphone control and exact reference requested.
- Default English candidate switched to Parakeet **on draft branch only**. Whisper alternatives remain for retry and experimental multilingual. No English performance claim for Hindi/Telugu.

### Notes
- Actual 7B Qwen2.5-Instruct Q4_K_M CPU benchmark on real AMI meeting ES2011a, IHM validation excerpts with human transcripts. Content: remote control design goal (original/trendy/user-friendly); agenda (tool training, project plan, closing); functional/conceptual design; convenient easy-to-find remote; TV call button; light/noise; magnet on back.
- Unconstrained 7B notes hallucinated a follow-up meeting and inferred portability. Structured JSON with per-claim source IDs improved quick summary (correct topic and concrete proposals, though agenda citation incomplete), but detailed notes and MoM omitted call button, light/noise, magnet. At temperature 0: 78.44 s detailed, 68.14 s summary, 63.98 s minutes. Peak ~6.9 GiB RAM in earlier 7B run. Strict completeness and factuality gates still failed; no automatic selection of this model yet. Existing 0.5B is visibly experimental; no fake AI success for headings-only or uncited drafts. Local model max output raised to 512 tokens; absent categories omitted, proposals not decisions. This is not yet evidence of generative quality.
- Existing Groq opt-in remains unverified against live provider; no API charges and no private audio sent.
- Added draft evidence guard before app-generated provenance, to reject heading-only or missing timestamp references. A lexical check cannot establish full semantic correctness.

### Other checks
- Frontend build and 45/45 unit tests passed.
- Real-model browser release checks: invalid original preserved, oversized file rejected, model failure, cancel, reload and retry recovery, source-excerpt notes and summaries, all seven exports (Markdown TXT JSON SRT VTT PDF DOCX), persistence after reload. Extractive notes remain explicitly not AI. PDF fixed common typography with WinAnsi and still rejects unsupported scripts instead of corrupting them.
- Actual prior extension live-transfer CI passed; prior Docker/account isolation smoke passed. Do not mistake previous or mocked tests for current full CI.
- No production or infrastructure changes. Total additional money spent ₹0. No private recording or derived text committed.

### Reproduce browser real speech
Install `npm install`, `npm install --no-save playwright@1.56.1`, `npx playwright install chromium`; run the built site with `npm run build` and a static HTTP server. Run `node test/parakeet-real.mjs /path/to/manifest.json` from web/. Manifest is a JSON array of objects with audio pathname and reference text, or audio pathname with utterances [{start,end,text}] (for the 30/60-minute benchmark). For an unintelligible negative QA sample use expectReview:true, not a fabricated reference. Default origin http://127.0.0.1:5173; NOTEPILOT_ORIGIN overrides. Optional PARAKEET_MODEL_MIRROR points to a locally cached copy of the exact pinned HF model files (actual inference, no mocked output). Never commit private audio or transcript references. Use public JFK/FLEURS/LibriSpeech references instead.

### Optional local CPU 7B candidate
Chunking the real AMI material into two topical groups recovered the previously omitted call button, light/noise and magnet proposals in a new actual Qwen 7B run (41.74 s + 31.65 s). Agenda citation still incomplete and the model appended duplicate source excerpts, which the browser adapter strips separately; this does not certify factuality. The new local companion is experimental until complete browser/Windows and notes quality gates pass.

Windows 11 setup (16 GB RAM, CPU only; initial model download ~4.4 GB):
1. Install Python 3.11/3.12 and a CPU-only `llama-cpp-python` wheel; build from source only if necessary. Install from the official project: `py -m pip install llama-cpp-python --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu`. No paid service or GPU.
2. Download both Q4_K_M GGUF shards of official `Qwen/Qwen2.5-7B-Instruct-GGUF` from Hugging Face into one local folder.
3. From the NotePilot repository, run `py scripts/local-notes.py --model "C:/models/qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf" --threads 4`. The process loads the model, prints a fresh session token, and binds only to 127.0.0.1:8765. Never expose this port to the network or share its token.
4. In NotePilot, select Private · local 7B notes (companion), enter the token locally. Browser audio stays in NotePilot; only transcript sections are sent to the local listener. Chrome may request local-network permission. No transcript is logged by the companion; token is not persisted by the UI.
5. Choose the desired output and generate. The model is CPU-bound and hour-long transcripts may take a long time. Keep the model running. No automatic paid or online fallback. Stop the companion with Ctrl+C.

The browser adapter rejects invalid source IDs before substituting source timestamps; missing or unusable drafts preserve previous notes. The companion does not provide a guarantee of semantic faithfulness. `web/test/local-notes-real.mjs` exercises a real audio fixture and guide (NOTEPILOT_COMPANION_TOKEN environment variable); generated content still requires comparison with a verified human reference. Do not use this as a production release shortcut.

Native benchmark reproduction script: after downloading and extracting official OpenSLR test-clean and the native Parakeet v2 int8 model, run `python scripts/benchmark-parakeet.py --librispeech /path/to/test-clean --model /path/to/model --output /path/to/results`. It creates a browser manifest plus public continuous speech audio, records WER/CER/edit counts, time and available memory metrics. The release criterion is measured WER, not nonempty text. No private recording is required for the public benchmark.

The private original additionally had zero clipped samples above 0.99 and RMS -21.51 dBFS, 13.94% of 30 ms frames below 0.0025. Native Parakeet still returned no words for unmodified, highpass/lowpass, spectral denoising, dynamic normalization and pitch variants. Tempo variants returned unrelated, unverified words. No exact root cause established; no changed audio substituted for the original.

Real-speech virtual microphone regression: Chromium was configured with the public JFK WAV as a virtual microphone input, then the actual NotePilot Start recording → MediaRecorder → Stop → Parakeet workflow was exercised. WER 0%; original and transcript persisted after refresh. This validates browser recording plumbing with real speech, not the physical Windows microphone. Reproduce using `node test/microphone-real.mjs /path/to/mono-48k-JFK.wav "And so my fellow Americans ask not what your country can do for you ask what you can do for your country"`; optional RECORD_MS controls duration.

Independent native actual AMI meeting excerpt recognition: 192 reference words, 192 hypothesis words, WER 9.375%, CER 3.664% with lowercase alphanumeric tokens. This is selected dialogue, not a full operational meeting acceptance set.

## Fresh owner-supplied regression (2026-12-24)
The owner provided a different 27.541-second Windows Sound Recorder M4A plus exact spoken reference and confirmed playback. This is authorized private QA, neither media nor reference nor model transcript is committed. 48 kHz stereo AAC; identical channels (correlation ~1), RMS of independent FFmpeg mono 0.00450, no clipping. 440,661 samples after 16 kHz PCM decode; PyAV companion PCM and independent FFmpeg PCM correlation 1.0 (constant gain difference due to downmix). This indicates no waveform corruption in conversion. The old 15.06-second recording remains unrecovered and explicitly fails closed.

Measured CPU int8, no reference prompt, case/punctuation-insensitive WER on the fresh 62-word reference (raw audio):
- Parakeet 0.6B v2 20.97%, 1.27 s native.
- Faster-Whisper Base.en 61.29%, Small.en 20.97%, Medium.en 20.97%, Large-v3 Turbo 17.74%.
- Faster-Whisper Large-v3 **12.90% WER**, CER 9.28%, 7.65 s native, same WER with 8x gain. Name and final phrase still wrong; no fabricated recovery.
- Real Chromium **original M4A → loopback PyAV decode → native Large-v3 with real word timestamps → transcript** produced the same 12.90% WER. The initial direct headless Chromium AAC decode failed; native decoder fallback repairs this format failure without a cloud upload. Browser Parakeet remains the easy browser-only option, not the most accurate model for this regression.

Optional CPU Large-v3 + Qwen 7B companion now loads one model at a time, releases the other, runs only on 127.0.0.1 with random session bearer token and explicit origin allowlist. User selects local processing and enters token; original audio and transcript are sent solely to user's local computer, never an external API. Browser decoding is attempted first; unsupported codecs use PyAV companion decode, preserving original and creating a compatible mono WAV playback copy. Original always used for retry. Model download ~3.1 GB ASR + 4.4 GB notes, CPU and 16 GB RAM recommended. No extra hosting, no cloud database changes.

Updated Windows setup: install Python, then `py -m pip install faster-whisper==1.2.1 huggingface-hub` and CPU llama-cpp-python as above. Download pinned `Systran/faster-whisper-large-v3@edaa852ec7e145841d8ffdb056a99866b5f0a478` with `hf download Systran/faster-whisper-large-v3 --revision edaa852ec7e145841d8ffdb056a99866b5f0a478 --local-dir models/whisper-large-v3`. Download both official Qwen Q4_K_M GGUF shards into one directory, then `py scripts/local-notes.py --model "models/qwen/qwen2.5-7b-instruct-q4_k_m-00001-of-00002.gguf" --asr-model models/whisper-large-v3 --threads 4`. Select Private · CPU Large-v3 + 7B notes and enter printed token. The service is English-only for the validated ASR path. Chrome may request local-network access; do not expose the port or use paid services. Model files must be present locally; no automatic network/model fallback.

Earlier AMI browser real speech WER 8.85% (Parakeet) and original saved; actual detailed notes preserved topics but misattributed light/noise and magnet to call button, quick summary failed citation gate, MoM omitted noise/magnet. Test correctly failed. Prompt now distinguishes acknowledgment from agreement, treats previous context only as reference resolution, rejects source appendix as sole proof, avoids inventing MoM facts. Fresh regression actual notes benchmark still ongoing at this checkpoint. Independent native 60-minute Parakeet passed 3.94% WER; browser 60-minute run interrupted after over ten minutes to prioritize actual notes test, no browser long WER claim. Svarah Indian-accent public dataset request returned HTTP 401, so no claimed broader accent benchmark. 48 frontend unit tests and build passed. Draft only, not deployed.

## Structured notes follow-up (2026-12-25)
Actual owner-recording browser recognition retained 12.90% raw WER; the free-form local 7B detailed draft followed the topic but inherited wrong name and interpreted the unclear final phrase, and quick summary failed citation validation. Changed the local engine to structured JSON with required source IDs per claim; missing, empty or invalid IDs reject the output. Three Python validator unit tests passed. In a separate real browser test the original M4A was transcribed again (12.90% WER), then the owner's explicitly verified reference was applied through the transcript editor (not counted as ASR output). Actual structured detailed notes had a meaningful title and four supported bullets covering developer, problem and contexts, recording/transcription/notes workflow, and stated goal including concentration on speaker. Manual content review verified all four claims against the supplied reference. No private transcript or notes committed. The test environment disconnected before quick summary, MoM, final original-file hash, persistence/export verification could be collected; these gates remain unverified. The older real AMI MoM and quick summary tests failed. Do not merge or deploy on this evidence alone. Windows source checkout path was missing; physical laptop end-to-end remains untested.

### Local service follow-up, 2026-12-25

Re-executed the actual Qwen2.5-7B Q4_K_M CPU service (4 threads, no GPU, pinned official GGUF revision bb5d59e06d9551d752d08b292a50eb208b07ab1f), independently of the browser. On the owner's verified reference as input (not raw ASR), structured quick summary and minutes-format output preserved the product topic and source facts, with no fabricated decisions/actions. In an actual AMI excerpt ASR transcript, agenda and main design goals were preserved but a second section misattributed a call button and changed a magnet proposal into a magnetic base. The source-IDs schema did not detect those semantic errors. Refined the instruction to preserve named components, locations, attachments, relationships and uncertainty, discard acknowledgment-only filler, and avoid merging distinct objects. The actual second-section retry (26.99 s) retained call button on the television, light and sound, and magnetic attachment; wording remained imprecise about ownership of the button and attachment location. No decision or assignment invented. This remains a partial improvement, not a full MoM pass.

The revised prompt generated accurate detailed notes (34.21 s, four supported claims), quick summary (18.73 s, three supported claims), and minutes-format notes (22.95 s, four supported claims, no invented decisions/actions) from the human-reviewed owner reference. No private words or recording committed. This service-only test does not substitute for completed real browser persistence/export or raw-transcript factuality verification. Three Python validation tests continue to pass. Full quality gate remains blocked.

The revised first AMI section also retained all five agenda/design points (24.91 s); no fabricated actions/decisions. These two short excerpts do not establish decision or action extraction accuracy when real commitments exist.
