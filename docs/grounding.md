# Ground contact in Alder Clearing

Use the point where an object meets the earth to place its art, sort it against characters and project its shadow. A tree's anchor stays at the trunk while the crown moves. A house uses the front of its reserved cells. A walker uses the foot position from the movement controller, even when the animation lifts the sprite.

## Adding scenery

1. Load a transparent 256 × 256 frame in a `founding-` sprite sheet in `loadClearing`. Load it before the view is constructed so `prepareShadowAtlas` can include its silhouette.
2. In [Scenery.ts](../src/founding/Scenery.ts), add a `GROUND` profile. Measure `pivot` down from the top of the frame. Each contact gives the centre, two radii and optional rotation in radians of a dark patch in frame coordinates. Use separate contacts for wheels, steps or exposed roots. Choose a material and set `heightFactor` to control the cast length. Zero disables the cast.
3. In [ClearingView.ts](../src/game/founding/ClearingView.ts), use `staticProp` for fixed scenery. For buildings, extend `buildingPlacement` and the frame selection in `building`. Set size and flip before creating a `GroundedProp`. The view updates the lighting and visibility of registered props and destroys the building layers when the layout changes.
4. In [Clearing.ts](../src/founding/Clearing.ts), reserve cells for solid obstacles through `occupancy`. Anchor blocking woodland art at the same cell centre. If a hard base projects into the next cell, give it an oriented ellipse in `solidBases`. Use projected world pixels here. Keep adjacent walkable cell centres clear for navigation. Decorative leaves and shadows need no extra collision.

## Rendering

[GroundDetail.ts](../src/game/founding/GroundDetail.ts) paints deterministic wear and debris under the object and blends the bottom of the art into the soil. [GroundLighting.ts](../src/game/founding/GroundLighting.ts) caches that work and packs the cast silhouettes into a shared texture. It also samples a small copy of each prop's opacity to detect shade and fade scenery covering the player.

The local clock controls sun direction and strength. Actors near the cookfire receive a second shadow. WebGL can tint individual sprites, while Canvas uses one low-resolution colour map with warm regions around windows and the fire. No lighting data goes into campaign saves.

## Verification

Run `node --test tests/scenery.test.mjs` for projection, contact, light and clearance checks. In the game, approach the object from both sides, walk behind it, then return to the foreground. Check long morning shadows and short midday shadows, then check the base at night. For a new building, repeat with a turned plan, scaffolding and each upgrade.
