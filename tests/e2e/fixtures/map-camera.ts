import { expect, type Locator } from '@playwright/test';

export async function expectMapCenter(
  camera: Locator,
  center: readonly number[]
) {
  await expect
    .poll(async () =>
      (await camera.getAttribute('data-map-center'))?.split(',').map(Number)
    )
    .toEqual(center.map((coordinate) => expect.closeTo(coordinate, 6)));
}
