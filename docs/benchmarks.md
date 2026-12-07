# Benchmarks

Numbers and transcripts only; the audio stays on the machine that recorded it.

**Machine:** Ubuntu 26.04, GNOME 50.1 on Wayland, AMD Radeon RX 7900 XTX
(RADV), Intel Core i7-14700K. **Model:** `ggml-large-v3-turbo-q8_0.bin`.
**Method:** `soz transcribe FILE --repeat 5`, which times trimming plus
Whisper for each pass after one load and warm-up. Times are min / median /
max of the five passes.

## English: `third_party/whisper.cpp-1.9.5/samples/jfk.wav` (11.0 s)

| Version | How | Load | Min | Median | Max |
| --- | --- | --- | --- | --- | --- |
| 0.2.0 (baseline) | `SOZ_LANGUAGE=en soz transcribe jfk.wav --repeat 5` | 406 ms | 124 ms | 132 ms | 132 ms |
| 0.3.0 | `soz transcribe jfk.wav --lang en --repeat 5` | 372 ms | 126 ms | 132 ms | 133 ms |

Transcript, identical in every pass of both versions:

> And so, my fellow Americans, ask not what your country can do for you, ask
> what you can do for your country.

Budget (plan §3): ≤ 150 ms. **Holds.**

## Turkish: `~/soz-bench-tr.wav` (the user's own clip, about 6 s)

| Version | How | Load | Min | Median | Max |
| --- | --- | --- | --- | --- | --- |
| 0.2.0 (baseline) | `soz transcribe ~/soz-bench-tr.wav --repeat 5` | — | — | — | — |
| 0.3.0 | `soz transcribe ~/soz-bench-tr.wav --lang tr --repeat 5` | — | — | — | — |

Not measured yet: waiting for the clip. Budget (plan §3): within +10% of the
0.2.0 median.

Transcript: —
