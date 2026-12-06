# Hibiscus — interactive 3D flower

A procedurally generated, realistic 3D hibiscus (*Hibiscus rosa-sinensis*) built with
[Three.js](https://threejs.org). No models or image files: the petals, veins, staminal
column, anthers, stigma, calyx, stem and leaves are all generated in code.

## Features
- Orbit, zoom and pan (mouse, touch, trackpad)
- Bloom slider and replayable blooming animation
- Six colour varieties (Scarlet, Rose, Sunset, Golden, Blush, Magenta)
- Tap a petal and it trembles; Breeze mode sways the plant
- Dew drops (refractive glass), soft shadows, PBR materials with sheen
- Save the current view as a PNG

## Run locally
ES modules need a web server (opening `index.html` by double-click will not work):

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## Publish on GitHub Pages
1. Create a repository and upload every file in this folder (keep the `css/` and `js/` folders).
2. Repository **Settings → Pages → Build and deployment → Deploy from a branch**.
3. Choose branch `main`, folder `/ (root)`, and save.
4. Your flower will be live at `https://<your-username>.github.io/<repo-name>/`.

## Structure
```
index.html        page + import map (Three.js r160 from jsDelivr)
css/style.css     interface styling
js/main.js        renderer, lights, controls, UI, picking
js/hibiscus.js    the plant: petals, column, calyx, stem, leaves, dew
js/surface.js     parametric bendable / ruffled sheet geometry
js/textures.js    procedural petal and leaf textures
```

Needs internet on first load (Three.js and fonts come from CDNs). To work fully offline,
download `three.module.js` and the `examples/jsm` addons and point the import map at them.

## License
MIT
