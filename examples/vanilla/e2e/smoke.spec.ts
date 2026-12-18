import { expect, test } from "@playwright/test";

// MediaPipe's own test photo: a full-body pose. Downloaded at test time, not stored in the repo.
const SAMPLE_PHOTO = "https://storage.googleapis.com/mediapipe-assets/pose.jpg";

test("runs the camera, the model and the measurement loop", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start camera" }).click();

  // The fake camera shows no person, so a running pipeline reports exactly that.
  await expect(page.getByRole("status")).toContainText("No person was detected", {
    timeout: 90_000,
  });
  await expect(page.getByRole("button", { name: "Capture front" })).toBeEnabled();
});

test("measures a person in a photo", async ({ page }) => {
  const photo = await page.request.get(SAMPLE_PHOTO);
  test.skip(!photo.ok(), "The sample photo couldn't be downloaded.");

  await page.goto("/");
  await page.getByLabel("Your height (cm)").fill("175");
  await page
    .getByLabel("Measure a photo")
    .setInputFiles({ name: "pose.jpg", mimeType: "image/jpeg", buffer: await photo.body() });

  const table = page.getByRole("table", { name: "Measurements" });
  await expect(table.getByRole("row", { name: /Height/ })).toContainText("175 cm", {
    timeout: 90_000,
  });
  await expect(table.getByRole("row", { name: /Waist width/ })).toContainText("cm");
});
