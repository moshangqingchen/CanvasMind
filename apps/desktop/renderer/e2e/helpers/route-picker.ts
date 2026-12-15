import { expect, type Locator } from "@playwright/test";

export function routeSupplierButton(routes: Locator, key: string) {
  return routes.locator(`button[data-route-open-supplier=${JSON.stringify(key)}]`);
}

/** Shared fixture databases can contain other suppliers beside the one under test. */
export async function openRouteSupplier(routes: Locator, key: string) {
  await expect(routes).toBeVisible();
  if (await routes.locator("[data-route-open-supplier]").count()) {
    await routeSupplierButton(routes, key).click();
  }
  await expect(routes.locator(`[data-route-supplier=${JSON.stringify(key)}]`)).toBeVisible();
}
