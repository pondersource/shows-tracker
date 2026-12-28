import { comboboxSelect } from '@aerogel/playwright';
import { expect, test } from '@e2e/lib/stub';
import type { StubStorage } from '@e2e/lib/stub';
import type { Page } from '@playwright/test';

const FREAKS_AND_GEEKS = '/shows/freaks-and-geeks-1999/info';
const PILOT = '/shows/freaks-and-geeks-1999/season-1/episode-1';
const STRANGER_THINGS = '/shows/stranger-things-2016/info';
const WATCHED = '<https://schema.org/WatchAction>';

/**
 * The RDF statements of a document, by its address inside the Pod that the data module presents. Without the history
 * of changes, which still contains what was replaced.
 */
function saved(storage: StubStorage, pathname: string): string {
    const record = storage
        .paths('/shows-tracker/_rs/resources/')
        .map((path) => storage.json(path))
        .find(({ url }) => new URL(url).pathname === pathname);

    return (
        record?.resource.triples?.filter((triple) => !/^<[^>]+-(metadata|operation-[^>]+)>/.test(triple)).join('\n') ??
        ''
    );
}

async function importShow(page: Page, status: 'Watching' | 'Pending' = 'Watching') {
    await page.goto('/shows/search');
    await page.getByRole('textbox', { name: 'Search', exact: true }).fill('freaks and geeks');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: `Import ${status}` }).click();
    await expect(page.getByText('[Imported]')).toBeVisible();
}

/** The show in a list, with the number of episodes that were not watched yet. */
function showLink(page: Page, pending: number) {
    return page.getByRole('link', { name: `Freaks and Geeks (${pending})`, exact: true });
}

function episode(page: Page, name: string) {
    return page.getByRole('main').getByRole('listitem').filter({ hasText: name });
}

/** Opens the page of the show, with its episodes. */
async function openShow(page: Page) {
    await page.goto('/shows/freaks-and-geeks-1999');
    await page.getByText(/^Season 1 \(/).click();
}

test('an imported show is saved with its episodes and opens on another device', async ({
    page,
    storage,
    newDevice,
}) => {
    await importShow(page);
    await expect.poll(() => saved(storage, FREAKS_AND_GEEKS)).toContain('<https://schema.org/name> "Freaks and Geeks"');
    expect(saved(storage, FREAKS_AND_GEEKS)).toContain('<https://www.themoviedb.org/tv/2382>');
    expect(saved(storage, FREAKS_AND_GEEKS)).toContain('<https://schema.org/ActiveActionStatus>');
    await expect.poll(() => saved(storage, PILOT)).toContain('<https://schema.org/name> "Pilot"');
    expect(saved(storage, PILOT)).not.toContain(WATCHED);

    // Other apps find the shows through the type index.
    expect(saved(storage, '/settings/privateTypeIndex')).toContain('<https://schema.org/TVSeries>');

    const other = await newDevice();

    await other.goto('/');
    await expect(showLink(other, 18)).toBeVisible();
});

test('an episode watched on one device, and unwatched again, changes on the other', async ({
    page,
    storage,
    newDevice,
}) => {
    await importShow(page);
    await expect.poll(() => saved(storage, PILOT)).toContain('Pilot');

    const other = await newDevice();

    await other.goto('/');
    await expect(showLink(other, 18)).toBeVisible();

    await openShow(page);
    await episode(page, 'Pilot').getByRole('button', { name: 'Watch' }).click();
    await expect.poll(() => saved(storage, PILOT)).toContain(WATCHED);
    await expect(showLink(other, 17)).toBeVisible();

    await episode(page, 'Pilot').getByRole('button', { name: 'Unwatch' }).click();
    await expect.poll(() => saved(storage, PILOT)).not.toContain(WATCHED);
    expect(saved(storage, PILOT)).toContain('Pilot');
    await expect(showLink(other, 18)).toBeVisible();
});

test('watching a pending show on another device adds its episodes everywhere', async ({ page, storage, newDevice }) => {
    await importShow(page, 'Pending');
    await expect.poll(() => saved(storage, FREAKS_AND_GEEKS)).toContain('Freaks and Geeks');
    expect(saved(storage, PILOT)).toBe('');
    await page.getByRole('link', { name: 'Shows Tracker', exact: true }).click();
    await expect(page.getByText('No shows found')).toBeVisible();

    const other = await newDevice();

    await other.goto('/shows/freaks-and-geeks-1999');
    await expect(other.getByText('No seasons yet')).toBeVisible();
    await comboboxSelect(other, 'Status', 'Watching');
    await expect(other.getByText('Season 1 (0/18)')).toBeVisible();
    await expect.poll(() => saved(storage, PILOT)).toContain('Pilot');

    await expect(showLink(page, 18)).toBeVisible();
});

test('changes to the same show on two devices are both kept', async ({ page, storage, newDevice }) => {
    await importShow(page);
    await expect.poll(() => saved(storage, PILOT)).toContain('Pilot');

    const other = await newDevice();

    await other.goto('/shows/freaks-and-geeks-1999');
    await expect(other.getByText('Season 1 (0/18)')).toBeVisible();

    // Both devices make their change before they hear about the other one.
    storage.offline = true;
    await page.goto('/shows/freaks-and-geeks-1999');
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Description').fill('Best show of the nineties');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByText('Online', { exact: true })).toBeVisible();
    await comboboxSelect(other, 'Status', 'Completed');
    await expect(other.getByRole('combobox', { name: 'Status' })).toHaveText('Completed');
    await expect(other.getByText('Online', { exact: true })).toBeVisible();
    storage.offline = false;
    await storage.notify();

    await expect.poll(() => saved(storage, FREAKS_AND_GEEKS)).toContain('CompletedActionStatus');
    await expect.poll(() => saved(storage, FREAKS_AND_GEEKS)).toContain('"Best show of the nineties"');
    await expect(page.getByRole('combobox', { name: 'Status' })).toHaveText('Completed');
});

test('an episode watched offline survives a reload and is saved later', async ({ page, storage }) => {
    await importShow(page);
    await expect.poll(() => saved(storage, PILOT)).toContain('Pilot');
    await openShow(page);

    storage.offline = true;
    await episode(page, 'Pilot').getByRole('button', { name: 'Watch' }).click();
    await expect(page.getByText('Season 1 (1/18)')).toBeVisible();
    await page.goto('/');
    await expect(showLink(page, 17)).toBeVisible();
    expect(saved(storage, PILOT)).not.toContain(WATCHED);

    storage.offline = false;
    await storage.notify();
    await expect.poll(() => saved(storage, PILOT)).toContain(WATCHED);
});

test.describe('without a connection', () => {
    test.use({ connected: false });

    test('shows from before connecting are saved, and disconnecting removes them from the browser only', async ({
        page,
        storage,
    }) => {
        await page.goto('/shows/import');
        await page.getByRole('main').locator('input[type=file]').setInputFiles('e2e/fixtures/tviso-pending.json');
        await page.getByRole('button', { name: 'Import Collection' }).click();
        await expect(page.getByRole('list', { name: 'Imported:' })).toContainText('Stranger Things');
        expect(storage.paths()).toEqual([]);

        await page.getByTitle('Configuration').click();
        await page.getByRole('menuitem', { name: 'Connect account' }).click();
        await page.locator('button.rs-choose-rs').click();
        await page.locator('[name=rs-user-address]').fill(storage.userAddress);
        await page.locator('button.rs-connect').click();
        await expect
            .poll(() => saved(storage, STRANGER_THINGS))
            .toContain('<https://schema.org/name> "Stranger Things"');

        await page.goto('/shows');
        await page.getByRole('button', { name: 'Open account' }).click();
        await page.getByRole('button', { name: 'Log out' }).click();
        await page
            .getByRole('dialog')
            .filter({ hasText: 'Log out from this device?' })
            .getByRole('button', { name: 'Log out' })
            .click();
        await expect(page.getByTitle('Configuration')).toBeVisible();
        await expect(page.getByText('No shows found')).toBeVisible();
        expect(saved(storage, STRANGER_THINGS)).toContain('"Stranger Things"');
    });
});
