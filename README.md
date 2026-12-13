# valentine_mishtie

A "Will you be my Valentine?" site for Amisha 💖

| Link | Page | Files |
| --- | --- | --- |
| `/` (the main link) | The 3D version | `index.html` + `3d/` |
| `/classic/` | The original pink page | `classic/index.html` |
| `/tour/` | The heart-monitor tour | `tour/index.html` |
| `/3d/` | Old link, forwards to the main link | `3d/index.html` |

On GitHub Pages the main link is https://mridhul1007.github.io/valentine_mishtie/.
The 3D page uses JavaScript modules, so to try it on a computer serve the folder (for example
`python3 -m http.server`) instead of opening the file directly.

## The classic page (`classic/`)

- The **No** button runs away (and pleads) every time she goes for it, while **Yes** keeps growing.
- Saying **Yes** sets off a burst of hearts, floating hearts, and a little love tune played by the browser (with a mute button).

## The tour (`tour/`)

A second, bigger version styled as a hospital heart monitor: a guided tour through admission notes,
the Bangalore ⟷ Shimla distance, a live heartbeat counter, vitals, a prescription, our story,
"open when" letters, the question, and a discharge summary.

Everything personal (dates, names, cities, photos, letters, song, optional password) is in the
`CONFIG` block at the top of the script in `tour/index.html`.

## The 3D version (main link: `index.html` + `3d/`)

The tour rebuilt as a 3D scene with [three.js](https://threejs.org/) (vendored in `3d/vendor/`, MIT licence):
a glossy beating heart, an ECG line that turns into a heart, a dotted globe with an arc from Bangalore to
Shimla, a bedside monitor, a clipboard prescription, polaroids on a carousel, floating envelopes, the
question, and an explosion of hearts. Drag the scene to spin it.

The monitor screen and the prescription are real HTML drawn onto the 3D objects with the
HTML-in-Canvas API (`<canvas content="drawable">`, `drawElementImage`) in browsers that support it,
such as recent Chrome on Android; other browsers get the same content drawn with plain canvas.

The page itself is `index.html` at the top of the repository; its code and assets live in `3d/`.
Personal details are in `3d/config.js` (paths in it are relative to the `3d/` folder). Globe land dots come from Natural Earth (public domain) via
`world-atlas`, generated into `3d/land.js`.

## The runaway "No" on phones (`shared/touch-runaway.js`)

Phones have no cursor to chase the No button, so on touch screens all three pages use a shared script:
the No button trembles next to Yes, runs away from any finger that comes near it (or jumps to the far
side if touched directly), then keeps wandering around the screen faster after each try. Computers
keep the original hover-to-jump behaviour.
