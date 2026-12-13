# Alder Clearing artwork

The five PNG paintings in `paintings/` are original AI-generated artwork made for PARALLAX with the built-in OpenAI image generation tool. They use no supplied third-party character sheets or licensed stock packs. This directory and the in-game derivatives are distributed with the repository under its MIT license. The editable source is raster artwork, with separate people, structures, woodland props and landscape sheets.

Run `art/founding/pack.ps1` in Windows PowerShell to rebuild the ten runtime images in `public/founding/`. It crops the original cell bounds, removes translucent matte fringe, aligns feet to a common baseline and packs the sheets. The clearing is split into six JPEG chunks. Keep source paintings out of the browser payload.

| Sheet | Layout and frames |
|---|---|
| people | Four columns for the leader, Mara, Oren and Nell. Rows contain two stride poses, a rear view and a task pose. |
| neighbours | Three columns for Ives, Eda and Kit using the same four poses. |
| structures | Wagon, timber frame and dwelling across the first row. Garden, timber yard and cookfire across the second. |
| woodland | Oak and bedroll tents, then loft dwelling and road sign. |

The contact baseline, draw dimensions and separate roof mask live in `ClearingView.ts`. The occupancy grid, door cells and walking rules live in `Clearing.ts`. Changing an atlas silhouette does not change collision.
