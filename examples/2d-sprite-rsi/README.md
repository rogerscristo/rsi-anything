# Example: 2D Game Sprite RSI (`forest-ranger-hd2d`)

A zero-dependency, pure Node.js (`>= 20`) pixel-level sprite matting, grounding, and surgical quadrant-splicing example built on a studio-grade `512x512` 2×2 (`256x256` cells) **HD-2D Forest Ranger Archer** PNG sprite sheet. It implements an 8-bit RGB/RGBA PNG codec (`node:zlib` + CRC32), injects realistic raw-generation defects into `raw_sheet_02.png`, processes actual RGBA pixels, exports transparent atlases and bright `#FF00FF` magenta proof PNGs, and proves untouched quadrants are bit-for-bit identical via SHA-256 after splicing.

## Files

- `assets/ranger_hd_clean_512.png` — studio-grade `512x512` 2×2 (`256x256` cells: `TL` idle, `TR` walk A, `BL` walk B, `BR` bow draw) Forest Ranger Archer sprite sheet (8-bit RGB PNG on mid-grey with subtle dividing cross).
- `png_codec.mjs` — pure Node.js 8-bit RGB (`colorType 2`) & RGBA (`colorType 6`) PNG reader and 8-bit RGBA PNG writer (`inflateSync`/`deflateSync`, IEEE CRC32, all 5 PNG scanline filters) + image helpers.
- `prepare_raw_sheet.mjs` — copies `raw_sheet_01.png`, extracts clean `TR` (`256x256`) to `fixed_tr_quadrant.png`, and builds `raw_sheet_02.png` (`512x512`) with realistic AI-sheet flaws without ruining the art:
  - 3 floating `3x3` dark matte dust specks per cell in the `#808080` margins.
  - `10px` upward vertical grounding drift on `BL` and `BR`.
  - `2px` neutral `#8C8C8C` anti-aliasing halo fringe around opaque sprite boundaries.
  - Structural defect on `raw_sheet_02.png` quadrant `TR` only: horizontally flipped so the archer faces left instead of right (`TL`/`BL`/`BR`) + quiver patched out.
  - Real enclosed `#808080` trapped background cavities already exist in the artwork between the bow, bowstring, arms, and cloak.
- `splice_quadrant.mjs` — surgical 2×2 splicer (`512x512`, `256x256` cells) replacing ONLY the specified quadrant and verifying the other 3 quadrants keep identical SHA-256 hashes.
- `evaluate.mjs` — clears the 2px center dividing cross per cell; runs real exterior BFS flood-fill (`bg_dist_thresh`, `bg_sat_thresh`), 8-connected dust removal (`dust_max_area`), enclosed interior `#808080` pocket clearing (`clear_trapped_pockets`, `area >= 12` to spare steel/buckle highlights), neutral mid-grey halo defringing (`halo_defringe_passes`, sparing warm sepia ink and ivory bowstring), main-silhouette grounding alignment to `y1=228` (`ground_align`), and outer contour ink reinforcement (`ink_reinforce`); writes `out/iter_<N>_atlas.png` and `out/iter_<N>_magenta_proof.png`; then runs independent, non-circular pixel guardrails and facing/chirality parity checks.
- `run-demo.sh` — end-to-end 4-iteration demo covering failing baseline, over-matting `REVERT` veto (`bg_dist_thresh: 95`), tuned matting promoting `best_config` while flagging `OUTER_LOOP_GENERATION` on `sheet_02:TR`, `DEF-001` capture/guard/sweep, surgical splice, passing `H003` (`KEEP`), independent review hashing real `out/iter_4_atlas.png`, `distill`, and `doctor` (`ok: true, errors: 0, warnings: 0`).

## Run It

```bash
# Default interactive mode — writes inspectable PNGs into ./demo-output/
bash run-demo.sh

# Clean temp/CI mode — leaves working tree untouched
RSI_DEMO_TEMP=1 bash run-demo.sh
# or: bash run-demo.sh --temp
```

## Observed Metrics (Real RGBA Pixel Measurements)

| Iter | Hypothesis | Decision | Score | Halo | Islands | Trapped Px | Min Mass Ratio | Grounding | TR Facing Parity |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | H000 (Baseline `bg_dist_thresh=8`) | `BASELINE` (not promoted) | `15.91` | `0.999` (FAIL) | `282` (FAIL) | `162567` (FAIL) | `3.1318` (FAIL) | `0` | `53.05` (`OUTER_LOOP`) |
| 2 | H001 (Over-matte `bg_dist_thresh=95`) | `REVERT` (veto) | `76.08` | `0.0012` (PASS) | `2` (FAIL) | `0` (PASS) | `0.8774` (FAIL) | `100` | `38.18` (`OUTER_LOOP`) |
| 3 | H002 (Tuned matte, unspliced `sheet_02`) | `BASELINE` (promoted) | `79.82` | `0.0026` (PASS) | `0` (PASS) | `0` (PASS) | `0.9926` (PASS) | `100` | `38.59` (`OUTER_LOOP`) |
| 4 | H003 (`spliced_sheet_02.png`, `TR` only) | `KEEP` | `96.16` | `0.0026` (PASS) | `0` (PASS) | `0` (PASS) | `0.9926` (PASS) | `100` | `93.41` (`0` patches) |

## Generated Artifacts

- `demo-output/raw_sheet_01.png`, `demo-output/raw_sheet_02.png`, `demo-output/fixed_tr_quadrant.png`
- `demo-output/spliced_sheet_02.png` (`TL`, `BL`, `BR` SHA-256 unchanged; only `TR` replaced)
- `demo-output/out/iter_1_magenta_proof.png` — baseline showing unremoved matte grey, dust specks, trapped bow cavities, grounding drift, and flipped `TR`
- `demo-output/out/iter_2_magenta_proof.png` — reverted H001 showing real hood erosion (`BR`), hollowed bow (`BL`), and severed fragments
- `demo-output/out/iter_3_magenta_proof.png` — crisp cutout with all bow cavities cleared and boots grounded, isolating the flipped `TR` defect
- `demo-output/out/iter_4_atlas.png` and `demo-output/out/iter_4_magenta_proof.png` — final transparent atlas and spotless magenta proof
- `demo-output/.rsi/LESSONS.md` — distilled lessons and review ledger
