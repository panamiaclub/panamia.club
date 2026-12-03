import type { Page } from '@playwright/test';

export function applicationAlerts(page: Page) {
  // The framework's navigation announcer is also an alert, not an app error.
  return page
    .getByRole('alert')
    .and(page.locator(':not(#__next-route-announcer__)'));
}
