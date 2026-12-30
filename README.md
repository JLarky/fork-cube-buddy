<div align="center">
  <img src="https://github.com/mitsuhiko/cube-buddy/raw/main/artwork/logo.png" alt="" width=160>
  <p><strong>Cube Buddy: a friendly coach for the 3×3 cube</strong></p>

[![License](https://img.shields.io/github/license/mitsuhiko/cube-buddy)](https://github.com/mitsuhiko/cube-buddy/blob/main/LICENSE)
[![Open the app](https://img.shields.io/badge/open-the%20app-ffda32)](https://mitsuhiko.github.io/cube-buddy/)

</div>

Cube Buddy scans your cube, solves it, teaches you to solve it yourself and
trains you to get fast. It runs in the browser, works offline and keeps your
progress on your device.

![Live coaching shows the same bottom-row turn on the 3D model and on a real cube held up to the camera.](screenshots/live.png)

**Features:**

* [Solve my cube](https://mitsuhiko.github.io/cube-buddy/#solver): scan with the camera or enter the colors for a short solution
* [Learn to solve](https://mitsuhiko.github.io/cube-buddy/#lessons): a seven-stage beginner method with animated lessons, 24 tricks and 6 practice challenges
* Live coaching (beta): hold your cube up to the camera and follow along turn by turn
* [Patterns](https://mitsuhiko.github.io/cube-buddy/#patterns): make or undo 12 designs
* [Speedcubing](https://mitsuhiko.github.io/cube-buddy/#speed): CFOP step by step with the cross, 41 F2L, 60 OLL and 21 PLL cases, tutorials, quizzes and a timer
* Available in English and German

## Screenshots

<p>
  <img src="screenshots/home.png" width="32%" alt="Choose Solve, Learn, Patterns or Speedcubing">
  <img src="screenshots/lesson.png" width="32%" alt="Highlighted corners on a 3D cube and four tricks for solving them">
  <img src="screenshots/practice.png" width="32%" alt="Six practice challenges ranging from one turn to an eleven-turn mix">
</p>
<p>
  <img src="screenshots/speed.png" width="32%" alt="Speedcubing overview with the four CFOP steps">
  <img src="screenshots/tutorial.png" width="32%" alt="F2L tutorial joining a corner and its edge on a 3D cube">
  <img src="screenshots/quiz.png" width="32%" alt="Recognition quiz asking which of four PLL cases matches the diagram">
</p>

## Development

You need Node.js 24 or newer, Clang and wasm-ld 20 or newer. Install Clang and lld with
`sudo apt install clang-20 lld-20` on Ubuntu, or `brew install llvm lld` on macOS.
The engine uses the young [Blood language](https://github.com/anomalyco/blood),
with its version pinned to 0.0.20.

The first engine build downloads Blood (about 124 MB, about 220 MB unpacked) to
`~/.cache/cube-buddy`, shared by all checkouts. `npm run dev` keeps a build cache
there too, so you can delete the folder at any time.

Run `npm ci` to install JavaScript dependencies, `npm run dev` to start the
app, `npm test` to run the tests, or `npm run build` to build the app. The
`npm run wasm` command downloads pinned Blood when needed and builds the engine.
Install the browser for the tests with `npx playwright install chromium`.

## Credits

The speedcubing algorithms, recognition cues and finger tricks come from
CubeHead’s sheets on [Cube Academy](https://www.cube.academy/3x3-algorithms-overview).
The solver builds on [min2phase](https://github.com/cs0x7f/min2phase) by Chen Shuang.
The 5x5 solver follows the five phases of [cube555](https://github.com/cs0x7f/cube555), also by Chen Shuang,
and uses it under its [MIT licence](blood-engine/src/big_solve.blood).

## License and Links

- [Open Cube Buddy](https://mitsuhiko.github.io/cube-buddy/)
- [Issue Tracker](https://github.com/mitsuhiko/cube-buddy/issues)
- License: [MIT](https://github.com/mitsuhiko/cube-buddy/blob/main/LICENSE)
