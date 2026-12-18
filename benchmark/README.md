# Accuracy benchmark

This folder compares the package's measurements with tape measurements of real people. **No accuracy figures have been published yet.** They have to come from measured participants, and the synthetic tests in `test/` only check the geometry.

## Collect the data

For every participant, with their written consent:

1. **Tape measurements**, taken as described in ISO 8559-1:
   - height (stature)
   - shoulder width (biacromial breadth)
   - chest, waist and hip girths
   - inseam
   - arm length (shoulder point to wrist)
2. **Two photos** in fitted clothing against a plain background, with the camera level at about waist height, 2–3 m away:
   - Front: facing the camera, arms slightly away from the body, feet hip-width apart.
   - Side: turned 90° to the left, arms relaxed.
3. **A row in a CSV file**. Copy [`ground-truth.example.csv`](./ground-truth.example.csv); its columns are:

| Column                                                                                                                         | Content                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `id`                                                                                                                           | Any identifier. Don't use names.                                                          |
| `heightCm`, `shoulderWidthCm`, `chestCircumferenceCm`, `waistCircumferenceCm`, `hipCircumferenceCm`, `inseamCm`, `armLengthCm` | Tape measurements in centimetres. Leave a cell empty if you didn't take that measurement. |
| `front`, `side`                                                                                                                | File names of the two photos.                                                             |

Store the photos securely, and delete them once the benchmark is done.

## Run it

```bash
npm run build
npx serve .
```

Any static file server works, as long as it serves the repository root. Open `http://localhost:3000/benchmark/`, then:

1. Choose the CSV and all the photos.
2. Pick a calibration:
   - User height: uses the tape-measured height, so height itself isn't evaluated.
   - World landmarks: needs no input, so height is evaluated too.
3. Click **Run**.

Each photo is measured five times with the `heavy` model. Front and side are then combined into circumferences. The page shows the error statistics and lets you download the predictions as `predictions.csv`. Photos never leave the browser.

## Report the results

The page produces a Markdown table with the mean absolute error, bias, mean absolute percentage error and the share of predictions within 2 cm. Add it to the main README together with:

- the number of participants and their range of heights and body types
- the clothing, camera and lighting
- the model variant and calibration method
