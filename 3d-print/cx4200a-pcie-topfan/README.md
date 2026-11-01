# CX4200a over-PCIe 120mm fan bracket

3D-printed bracket for a Sliger CX4200a (4U) that hangs a 120mm fan over the
GPUs, blowing down onto the backplates of two water-cooled RTX 3090s. Inspired
by Sliger's KIT-4U-TOPFAN-A, but designed from scratch.

## Files

- `cx4200a_pcie_topfan_grate.scad`: parametric OpenSCAD source (source of truth)
- `cx4200a_pcie_topfan_grate.stl`: export with the default parameters, already in print orientation

Rebuild the STL with:

```sh
openscad -o cx4200a_pcie_topfan_grate.stl cx4200a_pcie_topfan_grate.scad
```

## Design decisions

- **Mounts through the rear grate, not the slot screws.** GPUs occupy the PCIe
  slots, so the bracket must not touch the slot bracket screws. An 8mm rear
  wall sits against the inside of the perforated grate above the slots. M3
  screws go in from outside through grate squares (with a flange head or
  washer) into M3 heat-set inserts. Square locator pegs sit in the grate
  openings to take shear.
- **12mm keepout above the PCIe slot screw holes** for thumb screws. Nothing
  on the bracket goes below 13mm above the slot ledge. Enforced by `assert`.
- **Fan set back 40mm** (`fan_setback`): measured from the grate-side face to
  the edge of the fan opening. This keeps air off the metal slot brackets and
  aims it at the 3090 backside memory and core area. Fan centre is about 98mm
  in from the grate.
- **Fan hangs under a 4mm plate**, with 45-degree gusset ribs on both sides
  outside the fan footprint.
- **Prints on the fan plate, with no supports.**

## Coordinate system (as installed)

- X runs along the rear wall, with the part's left edge at 0.
- Y points into the case, with the inner face of the grate at 0.
- Z points up, with the top of the PCIe slot ledge at 0.

## Measurements still needed (defaults are placeholders)

| Parameter | Meaning | Default |
|---|---|---|
| `ledge_to_lid` | Slot ledge top to underside of lid | 50 |
| `card_clearance` | Fan underside height above ledge; must clear cards, water terminals/fittings, tubing | 16 |
| `grate_pitch_x` / `grate_pitch_z` | Grate square centre-to-centre | 10 (a guess, not measured) |
| `grate_hole` | Grate square opening | 8 (a guess, not measured) |
| `sheet_t` | Grate sheet thickness | 0.9 |
| `screw_x0` / `screw_z0` | Centre of datum grate square, from part left edge / ledge top | 9 / 20 |
| `screw_cols` / `screw_rows` | Grate squares used, relative to datum | [0,11] / [0,2] |

With the defaults the bracket top is 45mm above the ledge, which leaves 5mm to
the lid. The model echoes a warning under 3mm of headroom, and when a screw
position falls outside the rear wall.

The cards' water terminals are at the rear, which is under this bracket.
Check `card_clearance` against them and against the tubing.

## Hardware

- M3 heat-set inserts (hole `insert_d = 4.0`, depth 6). For M3 self-tapping
  screws without inserts, set `insert_d = 2.6`.
- M3 screws with a flange head, or M3 fender washers, because a button head
  is smaller than a grate square.
- 4x fan screws.

## Print settings (Orca Slicer)

- Use PETG or ASA. Avoid PLA, which can creep near GPU heat.
- 0.2mm layers, 4 wall loops, 5 top and 4 bottom shells, 30% gyroid infill.
- Seam: Back or Aligned. Elephant foot compensation about 0.15mm.
- ASA: 5mm brim and an enclosure. PETG: no brim.
- Turn on "Detect thin wall" if the 0.7mm locator pegs get dropped.
- Inserts go in horizontally through the grate-side face: about 220–230°C for
  PETG, about 240–250°C for ASA.

## TODO

- Measure the values in the table above and update the defaults.
- Test-fit, then commit the measured parameters and a regenerated STL.
