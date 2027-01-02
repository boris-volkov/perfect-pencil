# Perfect Pencil

A drawing app with a pencil and an eraser, and a trainer that grades your lines.

Plain HTML, CSS and JavaScript. No build step and no dependencies: open `index.html`, or serve the folder.

## Draw

The lead is a solid of revolution with a sharp tip and flaring sides, defined by how fast the touching point travels up the side as you lean. The paper is slightly soft, which is why a pencil this slim can leave such a wide mark. Tilt decides which part of that curve touches the paper, pressure decides how far it sinks in, and the overlap is the mark. Settings > Tilt display shows a window that draws the same curve, with the contact patch in red and its footprint below.

Black, white, red, yellow and blue pencils on toned paper (keys 1 to 5; X swaps black and white). Layers mix like pigment, with the newest showing most: yellow over blue turns green.

The eraser (E, or turn the stylus over) is sharpened like the pencil: upright it picks out a fine line, laid down it clears a wide band. It is twice the size of the lead and softer, so pressing widens it more. Each pass takes away a share of the lead that is there, so a heavy mark leaves a ghost that needs another pass.

Works best with a pressure and tilt stylus. With a mouse, hold Shift to lay the pencil on its side.

A hovering pen casts a shadow: the patch of lead that would touch down, true to size, at the tilt you are holding and the usual pressure of your last stroke. Settings can turn off the shadow, or the crosshair, which marks the tip of the pencil and so sits beside the mark when you tilt.

### Firefox and drawing tablets

Firefox hides the first 10 px or so of every pen stroke ([bug 1716355](https://bugzilla.mozilla.org/show_bug.cgi?id=1716355)). The app fills the gap with its best guess. To shrink it, set `dom.w3c_pointer_events.scroll_by_pen.enabled` to `false` in `about:config`; the pen then no longer scrolls pages by dragging.

## Practice

Lines, ellipses, circles, curves, vanishing points, weighted lines, weighted curves, cube circles and cubes, ten levels each. In the weighted drills you fill a ribbon of changing thickness by tilting as you draw (needs a pen that reports tilt). The first three levels ask for a single thickness, held all the way. In Circles you get the dot in the middle and a short arrow that lies on the circle and shows which way round to go; the rest is freehand. In Cube circles you get a cube in perspective and draw the circle that lies on the shaded face; the true ellipse is only shown afterwards. Every stroke has one of eight directions, shown by its arrow; drawn the other way it does not count. A direction is clear once you have three tries there and while the last three average 90, and it can be lost again. Ellipses go every way at once, so they are sorted by size, by shape (narrow to round) and by the way the short axis lies; each ellipse counts for one of each, and each needs at least two tries. Circles are sorted by size and by which way round you went, with three tries each. Holding them all at once moves you up. A curve goes several ways, so each stretch of it is marked for accuracy and thickness on its own and counts for the direction it went; a direction can be clear once those stretches add up to two whole curves. Flow is one movement, so every stretch shares it. The panel shows your average in each.

- **Accuracy** is the RMS distance between the middle of the stroke and the target, measured both ways.
- Following through past the end is fine, up to about a third of the length (a fifth in Cubes). Out there only drifting off to the side counts, and lightly.
- **Flow** is whether the stroke was one committed movement. It comes from pen speed: a flowing stroke has a single hump, and every valley between humps is a hesitation. Slowing down for a bend is not counted. At the sharp ends of an ellipse you may lose up to 40% of your speed for free, elsewhere 20%. Half of it is steadiness, how far the line wobbles. A little wobble is free in ellipses and circles, since no hand goes round without any.
- **Thickness**, in the weighted drills, is judged as a ratio to the ribbon, because each degree of tilt changes the mark by about an eighth whatever its size. It uses the width you can see, without the faint outer edge, and goes easier on very thin parts and on the very ends.
- In the weighted drills, room for error goes by how wide the ribbon is at that point, so a thin ribbon has to be hit more exactly. The score falls slowly while the mark is mostly inside and fast once it is out.
- **Softness** matters: mistakes are weighed by how dark the mark was compared with the darkest part of the same stroke, so faint searching loops cost little and firm ones cost in full.
- The total is a weighted geometric mean, so one good half cannot rescue the other.

The red number beside each score is how many of the 100 points it cost you, and the shaded stretch on the drawing is the part of the line that cost the most.

### Vanishing points

Two lines that would meet somewhere, on the page or off it, and a dot: draw one line through the dot that goes to the same point, in either direction and as long as you like. It is judged on where it aims (in degrees), how close it passes to the dot, and how straight it is. Higher levels put the dot further outside the lines, shorten them, and turn everything further off level.

### Cubes

Part of a true cube is given and you draw the rest, with as many strokes as you like. Undo and the eraser work, and Done (or Enter) grades it. Levels 1 to 3 leave out a few edges between corners you can see, 4 to 6 hide a corner or two, 7 and 8 give one face and one edge going back, and 9 and 10 only the three edges at the nearest corner. The camera points at the middle of the page, so there is only one right answer.

Each stroke is matched to the edge it fits, and each edge is graded like a line. Darkness is read from the page, so erased lines are gone and faint construction lines cost next to nothing. The note names the corner that is furthest off, or says when edges spread apart where perspective should close them in. See `js/sketch.js`; `CUBES` at the top sets how strict it is.

### Copy a shape

A shape in a frame on one side and an empty frame on the other: copy the shape, and the way it sits in the frame, with as many strokes as you like, then press Done. **Shape** is judged after your drawing has been moved and scaled to fit best, so it is about angles and proportions alone. **Placement** is how far it had to be moved and scaled. Light construction lines are left out of it. The frame starts tight around the shape and gets looser up to level 6. From level 4 the empty frame may be smaller or larger. See `COPY` at the top of `js/copy.js`.

### Mirror

Shapes on one side of a line of symmetry, to be drawn again on the other: half an outline, separate shapes such as a circle, a line and a curve, or both together. The line stands upright or leans, further at higher levels. Each shape is judged by itself. **Shape** is about its angles and proportions, **Placement** about its distance from the line, its height along it and its size. See `MIRROR` at the top of `js/mirror.js`.

### Gradients

A rectangle with a tone at each end, laid down in real lead; shade a smooth change between them, in as many layers as you like, then press Done. **Smooth** follows the average tone from end to end: it should change by the same amount all the way, without bands or jumps, and meet both ends. **Even** looks across, where it should not change at all. Tone is averaged over small squares, so paper grain does not count. The panel shows the goal and yours as strips, and as lines below them, averaged across the gradient. There and on the drawing, red is too dark and blue too light. See `TONES` at the top of `js/gradient.js`.

### Letters

Broad-pen lettering, from single letters to words: a pale letter to write over with as many strokes as you like. A tilted lead makes a mark that is long one way and narrow the other, like the edge of a broad pen, so a steady tilt gives thick and thin strokes by direction. The grade compares areas: bare spots inside and lead outside, counting more the further they are from the edge of the letter. See `LETTERS` at the top of `js/letters.js`.

There are two styles: Fondamento, a plain broad-pen hand by Brian J. Bonislawsky (Astigmatic), and Old English, which is Manufacturing Consent by its project authors. Both are under the SIL Open Font License (see `fonts/`). `js/letterfonts.js` holds the same font files as text, so the app works offline and straight from a folder.

After a grade, just draw to try the same target again, or press Next for a new one.

### Moving around

The page in Draw has no edges: hold Space and drag. A map comes up while you move, or always if Settings > Always show the map is on. Undo and redo go to where the stroke is, and Save takes the whole drawing. Strokes are kept as places on the page (`Engine.look` in `js/pencil.js` moves the window over them); Practice keeps to one window.

### Records

Settings > Records compares the games: how many tries, the middle score on a first try and on all tries, how the scores are spread, and how many tries a level takes. Every try is kept in the browser with its target and all its pen samples, so "Save as a file" gives a JSON file that old tries can be graded again from. `Records.unpack` and `Records.restore` in `js/records.js` read the squeezed columns. Each browser, and each address the page is opened from, has records of its own.

If a mark goes missing, press Pen log (or D) to see every event the browser sent, and copy it into a bug report.

Keys: Space for the next target, R to clear the sheet and retry, Ctrl/Cmd+Z to undo in Draw and Cubes, Enter for Done.

Developer tools, under Settings, add a level picker and reset buttons to the practice panel.

## Tuning

| Want to change | Look at |
| --- | --- |
| The eraser: size, softness, how much a pass lifts, how gentle a light touch is | `RUBBER` in `js/pencil.js`: `SIZE`, `SOFT`, `LIFT`, `LIGHT` |
| Tip shape, darkness, layering, paper texture | `LEAD` in `js/pencil.js` |
| Paper and pencil colors | `PAPER` and `PENCILS` in `js/pencil.js` |
| How harsh the grader is | `HARSH` in `js/grade.js` |
| Target shapes and difficulty | `js/drills.js` |

Drawings and progress are kept in this browser only.
