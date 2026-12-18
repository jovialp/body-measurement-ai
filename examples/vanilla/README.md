# Demo

A plain TypeScript page, built with [Vite](https://vite.dev) and deployed to [GitHub Pages](https://jovialp.github.io/body-measurement-ai/) from `master`. It covers:

- the live camera, with the skeleton and measurement overlay
- guidance messages
- front and side capture
- measuring an uploaded photo
- a size suggestion from the sample chart

## Run it

```bash
# In the repository root
npm install
npm run build

# Here
cd examples/vanilla
npm install
npm run dev
```

Open the printed URL. `localhost` counts as a secure context, so the camera works.

The package is installed as a packed copy (see `.npmrc`). After you change the library, run `npm run build` in the root and `npm install` here again.

## Smoke test

```bash
npm run build
npx playwright install chromium
npm run test:e2e
```

The test uses Chromium's fake camera. A second test measures MediaPipe's sample photo, downloaded at test time.
