# NotePilot speech-quality repair checkpoint — 2026-12-22

**Priority: CRITICAL. Product acceptance NOT achieved.** The production site at https://notepilot-yme2096.onrender.com still runs the existing main branch. Do not present it as fixed.

The user's demonstrated speech was incorrectly output as the sentence "I don't know if I can do anything else" at 0, 6, 12 and 18 seconds. That exact audio and authoritative transcript have not yet been supplied; the complete acoustic root cause remains unknown.

## Confirmed code findings
1. Silence detection checked only `sample !== 0`, so even low-level noise could trigger Whisper inference.
2. Default Whisper Tiny was configured without an accuracy benchmark for Indian English accents.
3. No guard existed for recurring suspicious sentences before generation.
4. "Detailed notes" initially reused transcript highlights; local FLAN-T5-small used very short input/output windows.

## Implemented on review branch
- [x] Preserve the current working application and extension while developing separately.
- [x] Add 16 kHz mono PCM gain conditioning and silence-protection unit tests.
- [x] Split ASR audio into overlapping 28-second windows, skip low-activity windows and avoid buffer reuse.
- [x] Add suspicious repetition, missing transcript and invalid timestamp detection without automatically removing repeated speech.
- [x] Block notes generation on flagged transcripts and surface retry with retained original recording.
- [x] Offer Fast (Tiny), Accurate (Base) and Multilingual (Small) browser-local choices; CPU performance and WER remain unverified.
- [x] Replace small FLAN-T5 notes worker with experimental instruction model `onnx-community/Qwen2.5-0.5B-Instruct` and per-section drafting. Clearly label output as a human-verification-required draft.
- [x] Distinguish source excerpts from AI notes; add Action items, Q&A and Revision modes.
- [x] Add regression tests for four-repeat hallucination, silence, preservation of genuine repetition, invalid timestamps, PCM normalization and WER/CER.

## Outstanding release gates
- [ ] CI build, tests and real-model workflows for latest review branch finish successfully.
- [ ] Upload the actual failing NotePilot recording (or an authorized reproduction) and a manually checked transcript; identify exact acoustic failure cause.
- [ ] Benchmark Indian English, Telugu, Hindi and mixed-language speech and measure WER/CER after fixes, against proposed thresholds.
- [ ] Validate that local Qwen notes preserve actual topics and don't invent facts; check long meeting and lecture recordings.
- [ ] Verify physical microphone quality and timing on Windows 11 Intel i5/16GB.
- [ ] Review existing draft PR #1; verify regressions, merge/deploy only after real-audio acceptance passes.
- [ ] Verify real public site after a safe main-branch deployment. No paid resources provisioned.

See QUALITY_BENCHMARK.md for measured-vs-target distinctions.

**Current monetary expenditure via this repair workflow: ₹0.**

## Follow-up: real recording supplied
A 15.06-second WEBA recording is now available privately, and FFmpeg decoding and
real local model comparisons were performed. All tested transcription paths failed
to reproduce the expected topic. The verified spoken-word reference is still
missing. See REAL_SPEECH_CHECKPOINT.md for measured evidence and blockers.
Production remains unchanged and PR #2 must remain draft.
