export const claim = "SAVE10 takes 10% off the cart, and stays applied when the quantity changes";
export const url = "http://localhost:4173";

export default async ({ page, step, expect }) => {
  const total = page.getByLabel("Total");

  await step("One bag costs $12.00", async () => {
    await expect(total).toHaveText("$12.00");
  });
  await step("SAVE10 brings it to $10.80", async () => {
    await page.getByLabel("Coupon").fill("SAVE10");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("10% off applied")).toBeVisible();
    await expect(total).toHaveText("$10.80");
  });
  await step("Two bags with SAVE10 cost $21.60", async () => {
    await page.getByRole("button", { name: "Add one" }).click();
    await expect(page.getByLabel("Quantity")).toHaveText("2");
    await expect(total).toHaveText("$21.60");
  });
};
