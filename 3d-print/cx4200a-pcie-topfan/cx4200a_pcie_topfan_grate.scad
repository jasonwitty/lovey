// Over-PCIe 120mm fan bracket for Sliger CX4200a (4U) - REAR GRATE MOUNT
// Bolts through the perforated rear grate above the PCIe slots, so nothing
// touches the slot screws. Screws go in from outside through grate holes
// (with a washer or flange head) into heat-set inserts in the printed wall.
//
// Axes (as installed):  X = along the rear wall (left edge of part = 0)
//                       Y = into the case, 0 = inner face of rear grate
//                       Z = up, 0 = top of the PCIe slot ledge (where the
//                           slot screw holes are)
//
// MEASURE: ledge_to_lid, card_clearance, grate pitch/hole size,
//          screw_x0/screw_z0 (centre of a datum grate hole).

/* [Measure these] */
ledge_to_lid   = 50;    // slot ledge top -> underside of lid (mm)
card_clearance = 16;    // fan underside height above ledge; must clear GPUs, fittings, tubing
keepout        = 12;    // free space kept above the slot screw holes (thumb screws)
grate_pitch_x  = 10;    // centre-to-centre of grate squares, horizontal
grate_pitch_z  = 10;    // centre-to-centre of grate squares, vertical
grate_hole     = 8;     // grate square opening size
sheet_t        = 0.9;   // grate sheet thickness (20 ga ~ 0.9)
screw_x0       = 9;     // part's left edge -> centre of datum grate hole column
screw_z0       = 20;    // ledge top -> centre of datum grate hole row
screw_cols     = [0, 11];  // grate columns used (relative to datum)
screw_rows     = [0, 2];   // grate rows used (relative to datum)

/* [Fan] */
fan_size     = 120;
fan_t        = 25;
fan_hole_sp  = 105;
fan_hole_d   = 4.4;
fan_opening  = 116;

/* [Bracket] */
plate_t      = 4;       // fan plate
wall_t       = 8;       // rear wall (holds the inserts)
side_t       = 4;       // gusset ribs either side of the fan
fan_setback  = 40;      // case-side face of bracket -> edge of the fan opening
insert_d     = 4.0;     // M3 heat-set insert hole (use 2.6 for M3 self-tap)
insert_depth = 6;
locator_pegs = true;    // square pegs that sit in the grate holes
peg_clear    = 0.4;

$fn = 96;

W       = fan_size + 2 * side_t;
z_min   = keepout + 1;
plate_z = card_clearance + fan_t;
top_z   = plate_z + plate_t;
fan_y0  = fan_setback - (fan_size - fan_opening) / 2;   // fan frame edge
depth   = fan_y0 + fan_size;
assert(fan_y0 >= wall_t, "fan_setback too small - fan would hit the rear wall");
echo(str("Fan centre is ", fan_y0 + fan_size/2, " mm in from the grate"));
gus_len = plate_z - z_min;

assert(card_clearance >= keepout, "card_clearance must be >= keepout");
echo(str("Top of bracket: ", top_z, " mm above ledge | headroom to lid: ", ledge_to_lid - top_z, " mm"));
if (ledge_to_lid - top_z < 3) echo("WARNING: <3mm to lid - lower card_clearance or use a 15mm fan");

screws = [for (c = screw_cols, r = screw_rows)
          [screw_x0 + c * grate_pitch_x, screw_z0 + r * grate_pitch_z]];
for (s = screws)
    if (s[1] - insert_d < z_min || s[1] + insert_d > top_z || s[0] < 4 || s[0] > W - 4)
        echo(str("WARNING: screw at x=", s[0], " z=", s[1], " falls outside the rear wall"));

module bracket() {
    difference() {
        union() {
            // rear wall against the grate
            translate([0, 0, z_min]) cube([W, wall_t, top_z - z_min]);
            // fan plate
            translate([0, 0, plate_z]) cube([W, depth, plate_t]);
            // 45-degree gusset ribs outside the fan footprint
            for (x = [0, W - side_t])
                translate([x, wall_t, 0])
                    rotate([90, 0, 90]) linear_extrude(side_t)
                        polygon([[0, z_min], [0, plate_z], [gus_len, plate_z]]);
            // locator pegs into the grate squares
            if (locator_pegs)
                for (s = screws)
                    translate([s[0], 0, s[1]])
                        rotate([90, 0, 0]) translate([0, 0, sheet_t * 0.4])
                            cube([grate_hole - peg_clear, grate_hole - peg_clear, sheet_t * 0.8], center = true);
        }
        // heat-set insert holes from the grate side
        for (s = screws)
            translate([s[0], -sheet_t - 1, s[1]]) rotate([-90, 0, 0])
                cylinder(d = insert_d, h = insert_depth + sheet_t + 1);
        // fan opening and mounting holes
        translate([W/2, fan_y0 + fan_size/2, plate_z - 1]) {
            cylinder(d = fan_opening, h = plate_t + 2);
            for (dx = [-1, 1], dy = [-1, 1])
                translate([dx * fan_hole_sp/2, dy * fan_hole_sp/2, 0])
                    cylinder(d = fan_hole_d, h = plate_t + 2);
        }
    }
}

// Print orientation: fan plate flat on the bed, rear wall standing up. No supports.
rotate([180, 0, 0]) translate([0, 0, -top_z]) bracket();
