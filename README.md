# soz

soz is offline dictation for Ubuntu, in English and Turkish. Hold or tap
Right Alt and speak English, or press Alt + Space and speak Turkish: what
you say is typed into the window you're working in. The key decides the
language, so soz never has to guess it. Dictation is on from login; click
**EN·TR** in the top bar to turn it off.

Speech is recognized on your own GPU by OpenAI's Whisper large-v3-turbo,
through [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and Vulkan.
The model stays loaded while soz is on, so a sentence is typed about 125 ms
after you let go of the key. Nothing you say leaves the machine.

*Söz* is Turkish for "word" or "speech".

## Contents

- [Why](#why)
- [Features](#features)
- [Requirements](#requirements)
- [Install](#install)
- [Using it](#using-it)
- [Command line](#command-line)
- [Speed](#speed)
- [How it works](#how-it-works)
- [Files](#files)
- [Troubleshooting](#troubleshooting)
- [Uninstall](#uninstall)
- [Development](#development)
- [Credits and license](#credits-and-license)

## Why

soz started as the Turkish half of a pair: [Superwhisper](https://superwhisper.com)
did English, but its offline models don't cover Turkish, so soz filled that
gap. Superwhisper is gone now. On GNOME its "restore the clipboard" setting
never worked, so every dictation stayed on the clipboard and replaced
whatever you had copied. soz types through GNOME's input method instead and
leaves the clipboard alone, so it now does English too, with its own key,
and is the only dictation app the machine needs.

## Features

- **One key per language.** Right Alt dictates English, Alt + Space
  Turkish. There's no language detection to get wrong or wait for.
- **Hold or tap.** Hold Right Alt to talk and let go when you're done, or
  tap it to dictate hands-free until you press it again. Alt + Space starts
  Turkish and stops it on the next press.
- **Escape cancels** a recording: nothing is typed.
- **On from login,** with the model loaded and ready. One click on
  **EN·TR** in the top bar turns it off and frees the GPU memory (about
  1.1 GB) it holds while on. Dimmed **EN·TR** is off, lit is on, and while
  you speak it shows the language you're dictating in red: **EN** or **TR**.
  Right-click it to see what it's doing.
- **Fast:** about 125–135 ms from releasing the key to text on a Radeon RX
  7900 XTX. See [Speed](#speed).
- **Accurate in both languages:** ç, ğ, ı, İ, ö, ş and ü, punctuation and
  capitalization come out as you'd write them, whatever your keyboard layout.
- **Typed where you are,** into whichever window has focus. GTK and other
  Wayland apps get the text through GNOME's input method, and your clipboard
  is never touched. Apps without input-method support, such as X11 apps, get
  it pasted, and the clipboard gets its old text back right after.
- **Fully offline** after a one-time model download (875 MB). One model
  serves both languages.

## Requirements

- **Ubuntu 26.04 LTS** with its default GNOME desktop on Wayland. soz needs
  GNOME Shell 47 or newer; it was built on GNOME 50.
- **A keyboard layout where Right Alt is Alt**, such as English (US). On
  layouts where it's AltGr, such as Turkish Q, see
  [Troubleshooting](#troubleshooting).
- **A Vulkan GPU** with about 1.1 GB of free video memory. Developed on an
  AMD Radeon RX 7900 XTX with Mesa's RADV driver. Other Vulkan GPUs should
  work; expect different speeds. Without a GPU, whisper.cpp falls back to the
  CPU, which is several times slower.
- **A microphone**: soz uses the default input set in Settings › Sound.

The package pulls in what it needs to run (Qt 6, Vulkan, PipeWire's
`pw-play`, `curl` and `ffmpeg`).

## Install

### 1. Build tools

```sh
sudo apt install build-essential cmake glslc spirv-headers libvulkan-dev \
    qt6-base-dev qt6-multimedia-dev
```

### 2. Build and install

```sh
git clone https://github.com/orhunakkan/ubuntu-soz.git
cd ubuntu-soz
bin/install          # builds whisper.cpp and soz, then installs the .deb with apt
```

The first build downloads whisper.cpp 1.9.5 as a release tarball and compiles
it with the Vulkan backend, which takes about a minute. `bin/install` also
enables the GNOME Shell extension that puts EN·TR in the top bar.

### 3. Download the model

```sh
soz download         # Whisper large-v3-turbo, 8-bit (q8_0), 875 MB
```

It goes to `~/.local/share/soz/models/`.

### 4. Log out and back in

GNOME on Wayland only loads a newly installed extension at login. After
that, **EN·TR** sits at the left end of the top bar's right side, already
lit: soz turns on at every login once the model is downloaded.

## Using it

1. **Click into any text field.**
2. **Dictate:**
   - **English:** hold **Right Alt**, speak, and release. Or tap it, speak
     as long as you like, and tap it again.
   - **Turkish:** press **Alt + Space**, speak, and press it again.

   A soft rising tone marks the start and a falling one the end. The label
   turns red and shows **EN** or **TR** while recording.
3. **The text is typed** where your cursor is. Press **Escape** while
   recording to drop it instead.

| Key / action | soz off | soz on |
| --- | --- | --- |
| Login | — | soz turns on if the model is downloaded |
| Click **EN·TR** | Turn soz on | Turn soz off |
| Right-click **EN·TR** | What soz is doing, and an on/off switch | Same |
| Hold Right Alt | Right Alt | English: push to talk, stops on release |
| Tap Right Alt | Right Alt | English: hands-free, until the next Right Alt |
| Alt + Space | GNOME's window menu | Turkish: start / stop |
| Escape while recording | — | Cancel: nothing is typed |
| Any dictation key while recording | — | Stop; the recording keeps its own language |

A tap is a press shorter than 0.3 s. A hold or a hands-free recording stops
by itself after two minutes.

While soz is on, Alt + Space belongs to dictation, so the window menu it
normally opens is a right-click on the title bar instead. soz gives the key
back when it turns off, at logout, and when the screen locks.

Right Alt is also an Alt key, so Right Alt + Space counts as Alt + Space:
pressed during an English recording, it stops that recording, which stays
English.

The app grid has a **Soz** entry that does the same as clicking EN·TR.

## Command line

```text
soz <command>
```

| Command | What it does |
| --- | --- |
| `soz on` | Start the service and take Right Alt and Alt + Space |
| `soz off` | Stop the service and give the keys back |
| `soz switch` | On if off, off if on (what clicking EN·TR runs) |
| `soz login` | On if the model is downloaded, quietly (what runs at login) |
| `soz state` | One line: `on` or `off`, and what the service is doing |
| `soz status` | The service's status as JSON |
| `soz start [--lang en\|tr]` | Start recording; English unless told otherwise |
| `soz toggle [--lang en\|tr]` | Start recording, or stop the one in progress |
| `soz stop` | Stop recording and type the text |
| `soz cancel` | Drop the recording in progress without typing anything |
| `soz transcribe FILE [--lang en\|tr] [--repeat N]` | Transcribe any audio file ffmpeg reads and print timings |
| `soz download` | Download the model |
| `soz version` / `help` | Version and usage |

Right Alt runs `soz start --lang en` and `soz stop`; Alt + Space runs
`soz toggle --lang tr`. `soz transcribe` uses `--lang`, then
`SOZ_LANGUAGE`, then English.

```console
$ soz state
on idle

$ soz status
{"language":"en","languages":["en","tr"],"load_ms":372.4,"model":"/home/you/.local/share/soz/models/ggml-large-v3-turbo-q8_0.bin","ok":true,"pending":0,"phase":"idle","ready":true}

$ soz transcribe toplanti.wav --lang tr --repeat 3
model loaded and warmed in 667 ms, transcribing Turkish
6.2 s of audio -> 128 ms: Yarın sabah saat dokuzda toplantımız var. Lütfen raporu hazırlamayı unutma.
6.2 s of audio -> 126 ms: Yarın sabah saat dokuzda toplantımız var. Lütfen raporu hazırlamayı unutma.
6.2 s of audio -> 124 ms: Yarın sabah saat dokuzda toplantımız var. Lütfen raporu hazırlamayı unutma.
```

Commands exit 0 on success and 1 with the reason on stderr.

## Speed

Measured on Ubuntu 26.04 with an AMD Radeon RX 7900 XTX (RADV, Mesa 26.2)
and an Intel Core i7-14700K, from releasing the key to the text being ready:

| Language | Audio | Time | Transcript |
| --- | --- | --- | --- |
| Turkish | 6.2 s | 124–128 ms | Yarın sabah saat dokuzda toplantımız var. Lütfen raporu hazırlamayı unutma. |
| English | 11.0 s | 126–133 ms | And so, my fellow Americans, ask not what your country can do for you, ask what you can do for your country. (`samples/jfk.wav`) |

Typing the text adds a few milliseconds. Turning soz on loads and warms the
model in about 0.4 s; it then holds about 1.1 GB of video memory until it's
turned off. Both languages run on the same loaded model, so switching
between them costs nothing. Details are in
[docs/benchmarks.md](docs/benchmarks.md).

What made the difference:

- **Host-visible video memory.** By default ggml's Vulkan backend puts its
  working buffers in the part of VRAM the CPU can map (ReBAR). On RADV that
  makes even simple element-wise operations several times slower than they
  should be. soz sets `GGML_VK_DISABLE_HOST_VISIBLE_VIDMEM=1` before the
  backend starts, which takes the encoder pass from 582 ms to 86 ms, and the
  Turkish sentence above from 660 ms to 125 ms.
- **Flash attention** more than halves the encoder pass.
- **8-bit weights** (q8_0) are as fast as full precision on this card, and
  half the size, so soz uses them.
- **No per-dictation start-up.** The model is loaded once and warmed with a
  dummy pass, which builds the GPU pipelines before the first real dictation.
- **No language detection.** The key names the language, so Whisper never
  spends a pass working it out.
- **Less audio.** Silence before and after the speech is trimmed before
  Whisper sees it.
- **One retry candidate.** When Whisper isn't confident, it retries at a
  higher temperature; soz retries with one candidate instead of five, so a
  hard sentence can't cost a second.
- **A thin path from the key.** `soz start` and `soz stop` talk to the
  service over a Unix socket with plain system calls, before Qt is even
  initialized, so a key press reaches the service in a few milliseconds.
- **Full 30-second context.** Shrinking Whisper's audio context to the clip
  length saved almost nothing once the memory fix was in, so soz keeps the
  full context, which is the most accurate.

## How it works

```text
 Right Alt (English) / Alt + Space (Turkish) / Escape
        │
        ▼
 GNOME Shell ── soz extension ──▶ soz start --lang en | stop | toggle --lang tr | cancel
                    ▲                    │ Unix socket: "start en", "toggle tr", ...
                    │                    ▼
                    │      ┌──────────── soz.service ────────────┐
                    │      │ record (Qt Multimedia, 16 kHz mono)  │◀── microphone
                    │      │ trim silence                         │
                    │      │ Whisper large-v3-turbo on the GPU,   │
                    │      │   in the recording's language        │
                    │      │ clean up the text                    │
                    │      └──────────────────────────────────────┘
                    │                    │ Insert(text) over D-Bus
                    └────────────────────┘
                    │
                    ├─▶ input method commit ──▶ focused window
                    └─▶ or paste (X11 apps)  ──▶ focused window

 $XDG_RUNTIME_DIR/soz/{enabled,phase,language} ──▶ EN·TR in the top bar, and whether the keys are held
```

GNOME doesn't let an ordinary program bind a global key that reports its
release, or type into another app's window. soz's GNOME Shell extension
does both from inside the shell, and the soz service does everything else.

### Switching

- **`soz on`** starts `soz.service` and writes `1` to
  `$XDG_RUNTIME_DIR/soz/enabled`.
- **`soz off`** stops the service and writes `0`.
- **`soz-login.service`** runs `soz login` at the start of every graphical
  session: the same as `soz on` if the model is downloaded, and otherwise
  `0`, with a line in its journal saying to run `soz download`. The package
  enables it for every user.

The extension watches `enabled`. When it turns to `1`, the extension grabs
Right Alt and Alt + Space through Mutter. Mutter won't grab a key it already
binds, and GNOME binds Alt + Space to the window menu, so the extension
first takes Alt + Space out of `org.gnome.desktop.wm.keybindings
activate-window-menu`. It leaves a marker in
`~/.local/state/soz/window-menu-key` while it has the key, so if a session
ends with soz on, the key goes back at the next login. When `enabled` turns
to `0`, or the screen locks, the extension lets go of the keys and puts
Alt + Space back.

### Dictating

`soz.service` runs `soz daemon`, which listens on
`$XDG_RUNTIME_DIR/soz/soz.sock` before loading the model, so a key pressed
while it loads still records.

1. **Alt + Space** runs `soz toggle --lang tr`. **Right Alt** runs
   `soz start --lang en` when pressed; Mutter doesn't report a bare
   modifier's release, so the extension checks every 20 ms whether Alt is
   still held. Released after 0.3 s or more, it runs `soz stop`. Released
   sooner, it was a tap: the recording goes on until the next Right Alt
   press, which runs `soz stop`. The extension runs these one after
   another, so a quick tap's stop never overtakes its start.
2. **start** opens the default microphone at 16 kHz mono (or the device's
   own format, resampled), plays the start tone, writes the language to
   `$XDG_RUNTIME_DIR/soz/language`, and sets the phase to `recording`. A
   `start` while already recording changes nothing, not even the language.
3. While the phase is `recording`, the extension also grabs **Escape**,
   which runs `soz cancel`, and lets go of it as soon as the recording ends.
4. **stop** closes the microphone, plays the stop tone, and queues the audio
   and its language for the engine thread. Recordings shorter than 0.3 s are
   dropped. A `toggle` while recording is a stop, whatever language it names.
5. The **engine** trims leading and trailing silence (20 ms frames against a
   level relative to the loudest moment), drops recordings with no speech at
   all, and runs Whisper with the language fixed to the recording's, greedy
   decoding, no timestamps and no carried-over context.
6. The **text** is cleaned up: whitespace collapsed, and the captions Whisper
   invents over silence removed when they are the whole text: in Turkish
   "Altyazı M.K." or "İzlediğiniz için teşekkürler", in English "Thanks for
   watching!" or "Subtitles by the Amara.org community". "Thank you." stays.
7. The service calls **`Insert(text)`** on the extension
   (`io.github.orhunakkan.Soz` at `/io/github/orhunakkan/Soz` on GNOME
   Shell's bus name). If the focused app talks to GNOME's input method, as
   GTK and most Wayland apps do, the text is committed through it, the same
   way GNOME's on-screen keyboard types: any letter, whatever the keyboard
   layout. Otherwise the extension puts the text on the clipboard, waits for
   modifier keys to come up, presses Ctrl + V (Ctrl + Shift + V in a
   terminal), and puts the old clipboard text back 0.8 s later unless
   something else was copied meanwhile. The extension only accepts `Insert`
   from `/usr/bin/soz`, only while soz is on, and never while the screen is
   locked.
8. The result, its language, how it was typed, and its timings go to
   `$XDG_RUNTIME_DIR/soz/last.json`.

The socket takes one line per connection and answers with one line of JSON:

```text
start  [en|tr]     language omitted: en
toggle [en|tr]     stops a recording in progress, which keeps its language
stop
cancel
status
```

An unknown language, or an argument a command doesn't take, is refused
with `{"ok":false,"message":"..."}`.

### The EN·TR switch

The extension adds **EN·TR** to the top bar and follows three files in
`$XDG_RUNTIME_DIR/soz/`: `enabled` (`1` or `0`), `phase` (`loading`,
`idle`, `recording`, `transcribing` or `error`) and `language` (`en` or
`tr`). While a dictation records or transcribes, the label shows only its
language. A click runs `soz switch` and lights the label right away,
without waiting for the switch to finish.

## Files

| Path | What it is |
| --- | --- |
| `~/.local/share/soz/models/ggml-large-v3-turbo-q8_0.bin` | The model (`soz download`) |
| `~/.local/state/soz/window-menu-key` | Present while soz has Alt + Space |
| `$XDG_RUNTIME_DIR/soz/soz.sock` | The service's socket |
| `$XDG_RUNTIME_DIR/soz/enabled`, `phase`, `language` | What EN·TR shows, and whether the keys are held |
| `$XDG_RUNTIME_DIR/soz/last.json` | The last dictation and its timings |
| `$XDG_RUNTIME_DIR/soz/*.wav` | The start, stop and error tones |
| `/usr/bin/soz` | The app, with whisper.cpp built in |
| `/usr/share/gnome-shell/extensions/soz@orhunakkan.github.io/` | The GNOME Shell extension |
| `/usr/lib/systemd/user/soz.service` | The dictation service |
| `/usr/lib/systemd/user/soz-login.service` | Turns soz on at login |
| `/usr/share/applications/soz.desktop` | App grid entry |

The last dictation looks like this (values from an example run):

```json
{"asr_ms":124.1,"audio_seconds":6.2,"created":1796651614,"delivered":true,
 "language":"tr","method":"commit","release_to_delivery_ms":129.6,"release_to_text_ms":125.6,
 "session":3,"text":"Yarın sabah saat dokuzda toplantımız var. Lütfen raporu hazırlamayı unutma."}
```

`method` is `commit` (input method), `paste` (clipboard) or `none` (nothing
was said).

## Troubleshooting

**EN·TR doesn't appear in the top bar**: log out and back in once after
installing. Then check `gnome-extensions info soz@orhunakkan.github.io`
says `Enabled: Yes` and `State: ACTIVE`; if it isn't enabled, run
`gnome-extensions enable soz@orhunakkan.github.io`. Errors from the
extension are in `journalctl --user -b /usr/bin/gnome-shell | grep -i soz`.

**EN·TR is dimmed after login**: soz stays off when the model isn't
downloaded. `journalctl --user -u soz-login` says so; run `soz download`,
then click EN·TR.

**Right Alt does nothing**: check the keyboard layout. On layouts where
Right Alt is AltGr, such as Turkish Q and many European layouts, the key
sends `ISO_Level3_Shift` instead of `Alt_R`, and soz never sees it.
`gsettings get org.gnome.desktop.input-sources sources` shows the layouts,
and `gsettings get org.gnome.desktop.input-sources xkb-options` any option
such as `lv3:ralt_switch` that makes Right Alt AltGr. Right-click EN·TR: it
says so if another shortcut holds Right Alt.

**EN·TR is lit but Alt + Space opens the window menu**: another shortcut may
hold Alt + Space. Right-click EN·TR: it says so if it couldn't take the key.

**Nothing is typed**: check `soz status` says `"ready":true`, then look at
the service log with `journalctl --user -u soz -n 50`. "The soz GNOME Shell
extension isn't running" means the extension isn't loaded (see above).

**Text appears with the clipboard instead of directly**: that app doesn't
use GNOME's input method (X11 apps, and some Electron and Qt apps); it's
expected. `last.json` says `"method":"paste"`. Only the clipboard's text
comes back afterwards, not an image.

**"The speech model is missing"**: run `soz download`.

**The first syllable gets cut off**: the microphone takes a few tens of
milliseconds to open after the key press. Start speaking just after the
start tone.

**It's slow**: run `soz transcribe` on a recording and compare with
[Speed](#speed). `SOZ_VERBOSE=1 soz transcribe FILE` prints whisper.cpp's
own timing breakdown and which GPU it picked. If it says it's using the CPU,
check that `vulkaninfo --summary` (package `vulkan-tools`) lists your GPU.

**The text is in the wrong language, or garbled**: soz decodes in the
language of the key you pressed, never the one you spoke, so English said
after Alt + Space comes out as Turkish-sounding nonsense. Use Right Alt for
English and Alt + Space for Turkish. A few English terms inside a Turkish
sentence usually come out fine.

## Uninstall

```sh
soz off
gnome-extensions disable soz@orhunakkan.github.io
sudo apt remove soz
rm -rf ~/.local/share/soz ~/.local/state/soz
```

## Development

```sh
bin/build    # whisper.cpp (static, Vulkan) and soz into build/
bin/test     # Qt Test, offscreen
bin/package  # the .deb, in build/
bin/install  # bin/package, then apt install and enable the extension
```

Run the service from the build tree without typing anywhere:

```sh
systemctl --user stop soz
SOZ_DRY_RUN=1 build/soz daemon &
build/soz start --lang en; sleep 3; build/soz stop
cat $XDG_RUNTIME_DIR/soz/last.json
```

The extension only accepts text from `/usr/bin/soz`, so a build-tree daemon
types nothing without `SOZ_DRY_RUN` either; install the package to try
typing. After changing `extension/`, run `bin/install` and log out and back
in.

| Variable | Effect |
| --- | --- |
| `SOZ_VERBOSE=1` | whisper.cpp and ggml logs, and per-run timings |
| `SOZ_DRY_RUN=1` | The service transcribes but doesn't type |
| `SOZ_KEEP_AUDIO=DIR` | The service saves each dictation, untrimmed, as `DIR/<unix-ms>-<lang>.wav` |
| `SOZ_MODEL=PATH` | Use another ggml Whisper model |
| `SOZ_MODEL_DIR=DIR` | Look for the model somewhere else |
| `SOZ_LANGUAGE=tr` | The language for `soz transcribe` without `--lang` |
| `SOZ_CPU=1` | Run on the CPU, for `soz transcribe` |
| `SOZ_NATIVE=OFF` | Build whisper.cpp for any x86-64 CPU, not just this one |

`SOZ_KEEP_AUDIO` is for building a benchmark corpus from your own speech.
The package never sets it; to set it on the service for a while, run
`systemctl --user edit soz`, add `Environment=SOZ_KEEP_AUDIO=%h/soz-bench/en`
under `[Service]`, and remove it when you're done. Keep the clips out of the
repository.

The tests cover the socket protocol, the language set, text cleanup in both
languages, silence trimming, resampling, WAV encoding, paths and atomic
writes. They never touch your settings.

### Layout

```text
soz.pro                 qmake project; links whisper.cpp's static libraries
bin/                    build, test, package, install
docs/benchmarks.md      measured speeds and transcripts
src/main.cpp            commands; start/stop go straight to the socket
src/client.{h,cpp}      the socket client, plain POSIX
src/protocol.{h,cpp}    parses a socket request line
src/language.h          the languages soz dictates
src/daemon.{h,cpp}      the service: socket, phases, recording, typing
src/engine.{h,cpp}      whisper.cpp: load, warm up, transcribe
src/recorder.{h,cpp}    the microphone, through Qt Multimedia
src/text.{h,cpp}        text cleanup, silence trimming, resampling
src/inserter.{h,cpp}    typing, through the extension over D-Bus
src/switcher.{h,cpp}    on, off and login: the service and the enabled file
src/cues.{h,cpp}        start and stop tones
src/wav.{h,cpp}         WAV encoding, for the tones and kept audio
src/paths.{h,cpp}       every file soz reads or writes
extension/              the GNOME Shell extension: EN·TR, the keys, typing
packaging/              systemd units, .desktop entry, icon
tests/                  Qt Test suite
```

## Credits and license

MIT; see [LICENSE](LICENSE).

- [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and ggml (MIT, the
  ggml authors) are built into the binary.
- [Whisper](https://github.com/openai/whisper) large-v3-turbo (MIT, OpenAI)
  is the model, downloaded from the whisper.cpp model repository on Hugging
  Face.
- The project layout follows David Heinemeier Hansson's Omacut and Monologue
  apps, under the MIT license.
