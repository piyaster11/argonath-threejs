# The Argonath — sail between the Pillars of the Kings (three.js fan tribute)

**Live:** https://piyaster11.github.io/argonath-threejs/

![Sailing toward the Argonath](preview.jpg)

Fan-made tribute, not affiliated with the Tolkien Estate, Middle-earth Enterprises or Warner Bros. No film assets are used.

Drift down the Anduin in a grey elven boat, two more boats of the company ahead, toward two colossal stone kings standing on
rock pedestals in the gorge, each with a raised left hand, a crested winged helm, a long beard, a cloak and an axe. Pass beneath
their hands and sail on toward the falls and their mist. Everything is procedural or CC0 (see [CREDITS.md](CREDITS.md)); code is MIT.

## Controls
| Key | Action |
|---|---|
| T | auto tour (default): wide approach → into the boat → beneath the raised hands → on toward the falls |
| Click / Sail | steer the boat yourself: W/S row, A/D steer, mouse to look (the current pulls you south) |
| F | fly (WASD, E/Space up, Q/C down, Shift fast); F again returns to the boat |
| H | hide the UI |
| Touch | starts in the tour; drag to look, two fingers to move |

Quality: `?q=low|med|high|ultra` (auto: med on desktop, low on touch). `ultra` = 8K shadows, 8× MSAA, full-res reflections, 80-step god rays.
Deterministic capture: `?capture&q=ultra` exposes `window.__scene.renderAt(t)` for frame-by-frame video rendering.

Run locally: `python3 -m http.server` in this folder, then open http://localhost:8000/.

The statues and pedestals are SDF sculpts meshed offline; the generator is `tools/sculpt.py` (numpy + numba + scikit-image + pyfqmr).
