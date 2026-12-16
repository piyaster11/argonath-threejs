# Credits — The Argonath (fan-made three.js tribute)

> **Fan-made tribute, not affiliated with the Tolkien Estate, Middle-earth Enterprises, Warner Bros. or New Line Cinema.**
> No film footage, screenshots, film models, concept art, logos or trademarked fonts are used. The two kings, their rock
> pedestals, the gorge, falls, boats and everything else are original procedural work (code in `main.js`, sculpt script in the repo).

## Code
| What | Licence |
|---|---|
| This project (`main.js`, `index.html`, all procedural geometry and shaders, the SDF statue/pedestal meshes in `assets/mesh/`) | MIT, see [LICENSE](LICENSE) |
| [three.js](https://threejs.org) r187 (`vendor/`) | MIT, see [vendor/THREE_LICENSE](vendor/THREE_LICENSE) |

## Sky (HDRI)
| Asset | Source | Licence |
|---|---|---|
| kloofendal_48d_partly_cloudy_puresky (sky + image-based lighting; the HDRI's sun is clamped out and re-drawn analytically) | [Poly Haven](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | CC0 |

## PBR textures (colour + normal maps, resized, in `assets/tex/`)
| File | Asset | Source | Licence |
|---|---|---|---|
| cliff_* | Rock022 | [ambientCG](https://ambientcg.com/view?id=Rock022) | CC0 |
| statue_* | Rock023 | [ambientCG](https://ambientcg.com/view?id=Rock023) | CC0 |
| mossrock_* | Rock063 | [ambientCG](https://ambientcg.com/view?id=Rock063) | CC0 |
| moss_* | Moss002 | [ambientCG](https://ambientcg.com/view?id=Moss002) | CC0 |
| grass_* | Grass004 | [ambientCG](https://ambientcg.com/view?id=Grass004) | CC0 |

## Procedural (original, MIT)
- **The kings**: signed-distance-field sculpts (robe with drapery folds, cape, belt, mantle and pauldrons, face, beard, moustache,
  tall crested helm with sea-bird wings, raised left hand with fingers, axe), meshed with marching cubes, decimated, with
  baked SDF ambient occlusion + curvature for grime, edge wear, moss and lichen.
- **Pedestals**: SDF rock outcrops with uneven strata, jointed blocks, overhanging bed lips and a chipped, dressed plinth.
- **Gorge**: one continuous U-shaped cliff surface with leaning, buttressed, jointed strata, overhangs, gullies and grassy ledges,
  rolling into the plateau and distant hills.
- River with planar reflections, flow ripples, shore foam, Kelvin boat wakes; translucent animated falls, spray and volumetric mist;
  elven boats (swan-neck prow, oars, rope, packs), cloaked rowers, birds, shrubs, firs and grass tufts.

"Argonath", "Anduin" and "Gondor" are names from J.R.R. Tolkien's works, used here only descriptively for a non-commercial fan tribute.
