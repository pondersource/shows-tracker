import { podUrl, press, serverUrl, solidLogin, solidUpdateDocument, waitSync } from '@aerogel/playwright';
import type { Page } from '@playwright/test';

/** Connects a Solid Pod with the storage widget, instead of the login form of Aerogel. */
export async function storageLogin(page: Page): Promise<void> {
    // rs.js only finds Pods that the profile mentions, which this server doesn't do by default.
    await solidUpdateDocument(
        '/profile/card',
        `INSERT DATA { <#me> <http://www.w3.org/ns/pim/space#storage> <${podUrl()}> . }`,
    );

    await press(page, 'Configuration');
    await press(page, 'Connect account');
    await page.locator('button.rs-choose-solid').click();
    await page.locator('[name=rs-provider-address]').fill(serverUrl());
    await page.locator('.rs-solid-connect').click();
    await solidLogin(page);
    await waitSync(page);
}
