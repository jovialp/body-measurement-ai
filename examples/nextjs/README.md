# Next.js example

A [Next.js](https://nextjs.org) App Router page. It uses the `useBodyMeasurement` hook from `body-measurement-ai/react` in a client component, [app/measure.tsx](app/measure.tsx). It covers:

- the live camera, with guidance messages
- calibration from the height the user enters, applied without reloading the model
- front and side capture
- combining the views into circumferences
- a size suggestion from the sample chart

## Run it

```bash
# In the repository root
npm install
npm run build

# Here
cd examples/nextjs
npm install
npm run dev
```

Open the printed URL. `localhost` counts as a secure context, so the camera works.

The package is installed as a packed copy (see `.npmrc`). After you change the library, run `npm run build` in the root and `npm install` here again.

## Notes

- The camera and the model only run in the browser. Any component that calls `useBodyMeasurement` needs `"use client"`. The page itself stays a server component.
- The model and its WebAssembly runtime load from jsDelivr and Google Cloud Storage. If your site sets a Content Security Policy, see [Troubleshooting](../../docs/troubleshooting.md#content-security-policy).
