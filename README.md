# Cube Buddy

[Open Cube Buddy](https://mitsuhiko.github.io/cube-buddy/)

A bilingual English/German guide for a standard 3×3 speed cube. Start scanning from any side. Follow the center colors shown in the lesson (usually white up and green in front). No backend, remote fonts, accounts or image uploads. The app saves the solve, its six measured colors and preferences in browser storage, not camera frames. Read-aloud plays locally generated recordings, with a matching browser voice as a fallback.

No cube handy? Choose **Enter colors → Randomize** to try a solvable scramble. Tap **Randomize** again for another cube, or **Back** to return to the colors you entered.

During a lesson, press **Space** or **→** to go forward and **←** to go back. The timeline shows which of the seven stages you’re working on. **Notation and transcript** pairs each turn with its cube notation (such as `R`, `F'` or `U2`). Tap any row to jump to that turn, forward or backward. This updates your saved position and stops Live mode. Uncheck **Highlight current turn** to read ahead without the list following each move.

**Pick a trick** is available at the start of a beginner solve or demo and between complete teaching sequences. Tap a trick to see eligible pieces, tap a marked piece on the cube to see what works on it, or select a highlighted goal. Drag to look behind the cube. The star marks a suggestion, not a required step. Try the Right Trigger, insert a middle edge, or choose between working on the last face and matching its edges when both are possible.

Each card shows what the trick will do. Choose **Explain trick** before starting or during a turn to see why it helps, how to spot it and how to do it. The example separates the setup from the move to remember. Use the arrows or tap any move to see it animated without changing your solve.

Some names are shared across languages, like **Sune**. Others are memory aids from a German beginner guide, like **Burger** for a three-move trigger. [Trick names in English and German](TRICKS.md) lists the moves and sources.

Match the two centers shown before starting a trick. Changing your grip is not a layer turn. **Step by step** shows the setup and the trick in that grip. On a physical solve, **I know it!** lets you try from memory and compare the result or scan your cube. The next choices depend on what you just did. **Undo trick** teaches the actual reverse turns. **Guided solve** replans from here using the original beginner method. The app saves the chosen turns and grips with your physical solve.

**Live mode (beta)** adds a camera coach to the normal instructions. Prop up the tablet and keep your cube in view as you play. The preview stays fixed. Live remembers the sides it sees as you turn and regrip, without asking for particular colors. When Live recognizes your grip, follow the yellow arrow on **your own cube**. The three colors below the video show what the outlined row or column should look like after the move. Tap the replay arrow to see the demonstration again. The camera may see a different side than you do.

Make one turn, then pause briefly. A check mark celebrates a confirmed move. “This side matches!” means Live has seen part of the result, not enough to confirm the whole turn. You can always tap **I did it!** if the camera missed your move. A clear different turn gets an animated undo; for multiple mistakes, use **Check my cube**. Stage breaks still wait for a tap. The camera stops during previews and breaks, when you leave the lesson, or when the app is hidden. No video is saved or sent anywhere.

**Practice** has six hands-on challenges. Start with a solved cube (white up, green in front) and copy the animated turns. If yours is already mixed, scan it instead and follow the moves to the same starting position. Now try to solve it on your own. Choose **Hint** for a clue, **Check my cube** to scan your progress or **Show me** for the solution. No cube handy? Pick **Watch a demo** instead.

**Guided solve** shows the name and progress of the active trick above the turn, even with coaching off. Tap its name to explore the trick without moving your place. The example may show a different grip; keep holding your own cube as before. The move list also names each trick. A short cross solution that doesn’t match a known trick stays unlabeled.

**Explain turns** adds a coach to beginner solves and demos. It highlights the piece and its matching centers, asks what to look for, and explains each turn. Turn on sound to hear the hints. **Goal** previews the end of the current sequence without advancing; **Result** shows just the next turn. The transcript groups the same sequences (like **Insert a corner**) and counts repeated four-turn sequences separately. Shortcuts and patterns don’t pretend to follow the teaching method.

Choose **Fast solve** after scanning or entering colors, or on the demo intro, for a short route instead of the seven lessons. **Shortest solution** means the app proved there’s no shorter route. A quarter-turn or a half-turn each counts as one move. For harder mixes, the app may simply say **Fast solve**: the moves work, but there could be a shorter solution. The app saves the route with your progress so it won’t change when you resume.

Two on-device workers run in parallel. IDA* uses five four-piece pattern databases to rule out shorter solutions, while [min2phase](https://github.com/cs0x7f/min2phase_rust) looks for progressively shorter routes without requiring a proof. Both replay their results against all 54 stickers. A proof finishes the search immediately; otherwise the app gives the workers 350 ms to improve the first verified answer.

Choose **Patterns** on the home screen to make or undo Stripes, Checkerboard, Six spots, Cube in a cube, Crosses or Superflip. Start with a solved cube, or choose **Patterns** on the scan review to go directly from your cube to a pattern. This uses the same short-path search, with the destination stickers relabeled to turn the pattern into the solver’s goal. Cube checks and replanning keep that goal.

## Install on iPhone or iPad

Open [Cube Buddy](https://mitsuhiko.github.io/cube-buddy/) in Safari, tap **Share → Add to Home Screen**, leave **Open as Web App** on if shown, then tap **Add**. Launch the new icon once while online. The production app caches its files, fonts, English and German narration, camera worker and solver for offline use, never photos.

Cube Buddy checks for updates on launch, when you return to the app or reconnect, and every 30 minutes while open. A complete update loads automatically on the Cube Buddy home screen. If you’re scanning or solving, finish first and tap **Cube Buddy** to return home. A failed download leaves the existing offline version in place.

## Run

Use Node 22.12+ and a recent stable Rust toolchain (1.88+).

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run dev
```

Open the printed localhost address. On an iPad, serve the site over **HTTPS** and allow camera access in Safari. A plain HTTP LAN address won't enable camera access. `npm run build` makes a static site in `dist/` for hosting at an origin root. Re-run `npm run wasm` after Rust edits.

```sh
npm test                  # Rust tests + Playwright using installed Google Chrome
node tests/rotation.mjs   # detector benchmark and annotated /tmp/rotation.png
npm run build -- --base=./ && node tests/pwa.mjs  # offline production tests and live upgrade
```

The release test suite solves 5,000 deterministic scrambles and checks impossible cubes, last-layer cases, synthetic camera frames, ambiguous colors and noise. Browser tests use a generated video stream, not the computer's camera. Physical-device checks still matter: try front and back cameras, uneven light and glare, and check red/orange before starting.

## Regenerate narration

The app ships two compressed voice packs. No model, Python, API keys or TTS service are needed to build, deploy or play them. To change the narration, edit `src/lines.ts`. It supplies the spoken copy, the 18 turn instructions and complete color phrases for custom palettes. Explanations use the highlighted piece instead of reading out a list of color names.

Install [uv](https://docs.astral.sh/uv/) and FFmpeg with `libmp3lame`, then run:

```sh
npm run voices -- --lang de --preview 'R2'          # prints a local MP3 path; no pack changes
npm run voices -- --lang en --preview home --voice M2
npm run voices                                     # both languages, F1 at 0.94 speed
npm run voices -- --lang de                        # rebuild just German
```

`scripts/voices.py` runs [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) ([OpenRAIL-M](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE)) locally on CPU. The first run downloads the Python dependencies and about 400 MB of weights. After that it can run offline. `--voice` accepts F1–F5 or M1–M5, and `--speed` adjusts the pace. The ignored `.voice-cache/` reuses unchanged clips; remove it for a clean render. Audition changes before committing `src/voices/{en,de}.bin` with the script edits. `npm test` checks the text digest and decodes every clip.

Each pack is one JSON index line followed by individually trimmed, volume-normalized mono MP3 clips (48 kb/s, 24 kHz). MP3 keeps older iPhones and iPads without Ogg Opus support working. Web Audio decodes only the requested phrases and cancels outstanding playback when the child changes moves or languages.

## Deployment

Pushes to `main` build and deploy `dist/` to GitHub Pages via [GitHub Actions](.github/workflows/pages.yml). Run `npm run build -- --base=./` to reproduce the Pages build with relative asset URLs, including the scanner worker and WebAssembly module.

## How it works

- Show the whole cube and turn it slowly without twisting its layers. Start anywhere. It helps to tilt it to show two sides at once. Front cameras show a mirrored preview by default. In the scanner and Live mode, use **Mirror camera preview** next to the camera switch to change it. The app remembers your choice per camera. Only the preview and its tracking outlines flip, not the colors or turns the app reads. The gallery accepts several photos together. Tap a captured thumbnail to forget a bad view.
- `engine/src/vision/lattice/` extracts low-variation patches, fits projective 3×3 grids and checks sticker samples, seams and shared edges. A Web Worker runs the detector on 360×360 crops of the live feed. `src/tracker.ts` follows sticker patterns across frames, compensates for camera roll, combines the best views and records neighboring centers seen along shared edges.
- `src/palette.ts` derives each display color from the median of the nine matching stickers, rather than a potentially shadowed or printed center. White balance, exposure correction and shadow fill apply only to the display; the scanner and saved solve keep the measured RGB values. The tracker assigns six distinct centers to spatial positions; familiar hues are a preference, not a requirement. With unfamiliar colors and an invalid initial reconstruction, the tracker can test alternative arrangements of opposite and adjacent centers. Very similar shades, especially colors differing only in brightness, may be indistinguishable on camera.
- `engine/src/vision/assemble.rs` calibrates colors against the six centers. It searches up to 4⁶ face rotations and considers uncertain colors, requiring legal corners, edges, orientations and permutation parity. A nearly solved cube can have several plausible reconstructions. Show two adjacent faces together to resolve this, or check the colors by hand. Internally faces are row-major viewed from outside, in `URFDLB` order.
- `engine/src/cube/` and `cube.rs` implement face turns, piece parity and orientation checks, and a seven-stage layer-by-layer teaching solver. `src/lessons.ts` expands each teaching sequence and verifies its final state before rendering. `src/cube.ts` displays the model and arrows with Three.js.
- `engine/src/cube/tricks/` enumerates target pieces, setup turns and familiar algorithms. The last layer supports multiple orders of orientation and permutation. The planner simulates the results, flags lost achievements and verifies a continuation to solved. `src/lessons.ts` keeps the completed prefix, splices in the selected trick and rebuilds the remaining timeline. The state and camera matcher keep the scanner’s fixed coordinates; narration, arrows and notation follow the displayed grip.
- Live mode fits the entire frame into 480×480. If the detector finds fewer than two grids, the worker also checks a 2× detail crop and maps the better reading back onto the full frame. It never zooms or pans the displayed video. `engine/src/vision/lattice/live.rs` can extend a detected grid across its seam to locate a partly covered neighbor. Missing samples stay unknown. The scanner still requires complete grids. `src/live-ink.ts` maps the turn and the three target stickers into the detected face’s orientation.
- `src/live-match.ts` tests the current state, all 18 single turns and competing two-turn states. A single distinctive face can start coaching, but cannot confirm a move alone. For each side, Live retains scores from up to four observations in the last 4.5 seconds. A face can support a match across different grips and rolls, even if it only rules out competing turns. A change starts a new interval so pre-turn sightings cannot confirm the result. `src/live-gate.ts` waits for repeated agreement, treats a quarter turn toward a half turn as partial progress, and requires stronger evidence for corrections, tracking gaps and the last turn. Glare, similar pigments, fingers, fast moves or hidden changes may prevent a match.
- **Check my cube** uses the same six-sided scan as setup. It compares the reconstructed cube with every step of the lesson. Confirm to resume at the closest matching step or make a new plan from the scanned cube. Returning home preserves an unfinished physical solve; practice doesn't replace it.
