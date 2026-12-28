import { createRequire } from 'node:module';

import type { BrowserContext, Page } from '@playwright/test';

import { test as baseTest, expect } from './setup';
import { interceptTMDBRequests } from './tmdb';

/** What the tests use of the storage in rs-stub/playwright.cjs. */
export interface StubStorage {
    userAddress: string;
    href: string;
    offline: boolean;
    paths(folder?: string): string[];
    json(path: string): { url: string; resource: { triples?: string[] } };
    contentType(path: string): string;
    notify(): Promise<void>;
}

interface StubFixtures {
    connected: boolean;
    rsScript: string;
    storage: StubStorage;
    /** Opens a new browser on the same storage. */
    newDevice: () => Promise<Page>;
}

const { fixtures } = createRequire(import.meta.url)('../rs-stub/playwright.cjs');

/** Only the app and the storage can be reached. The page itself answers what it asks from TMDB. */
async function blockOutside(context: BrowserContext, storage: StubStorage) {
    await context.route(
        (url) => url.protocol.startsWith('http') && url.hostname !== 'localhost' && !url.href.startsWith(storage.href),
        (route) => route.abort(),
    );
}

/** Tests with a stand-in for rs.js, which need no storage server. */
export const test = baseTest.extend<StubFixtures>(fixtures).extend<StubFixtures>({
    rsScript: '**/storage/remotestorage-all.js',
    serviceWorkers: 'block',
    context: async ({ context, storage }, use) => {
        await blockOutside(context, storage);
        await use(context);
    },
    newDevice: async ({ newDevice, storage }, use) => {
        await use(async () => {
            const page = await newDevice();

            await blockOutside(page.context(), storage);
            await interceptTMDBRequests(page);

            return page;
        });
    },
});

export { expect };
