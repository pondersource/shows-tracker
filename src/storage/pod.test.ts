import { turtleToQuads } from '@noeldemartin/solid-utils';
import { describe, expect, it, vi } from 'vitest';

import { dateFrom, declarePersonalProfile, PodIndex } from './pod';
import type { PodApi, ResourceChange } from './pod';

const ROOT = 'https://shows.example/';
const CONTAINS = 'http://www.w3.org/ns/ldp#contains';
const MODIFIED = 'http://purl.org/dc/terms/modified';
const DEEP_MODIFIED = 'https://vocab.noeldemartin.com/solid-extra/deepLastModified';

/** The data module: a store of records, that reports each change. */
class FakePod implements PodApi {
    public root = ROOT;
    public webId = `${ROOT}profile/card#me`;
    public requests: string[] = [];
    public etags: Record<string, string>;
    private listener?: (change: ResourceChange) => void;

    constructor(etags: Record<string, string> = {}) {
        this.etags = objectWithRoot(etags);
    }

    public resources = {
        urls: async () => Object.keys(this.etags),
        get: async (url: string) => ({ etag: this.etags[url] ?? '' }),
    };

    public fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input as string;

        this.requests.push(`${init?.method ?? 'GET'} ${url}`);
        if (init?.method === 'PATCH') {
            this.change(url, `patched-${this.requests.length}`);
        }

        return new Response(null, { status: url in this.etags ? 200 : 404 });
    };

    public onChange(listener: (change: ResourceChange) => void) {
        this.listener = listener;

        return () => {};
    }

    public change(url: string, etag: string | null, origin: ResourceChange['origin'] = 'window') {
        const record = (value?: string) => (value ? { url, resource: { etag: value } } : undefined);
        const oldValue = record(this.etags[url]);

        delete this.etags[url];
        Object.assign(this.etags, etag && { [url]: etag });
        this.listener?.({
            origin,
            relativePath: '_rs/resources/url-123',
            oldValue,
            newValue: record(etag ?? undefined),
        });
    }
}

function objectWithRoot(etags: Record<string, string>): Record<string, string> {
    return { [ROOT]: 'root', ...etags };
}

async function list(index: PodIndex, url: string) {
    const quads = await turtleToQuads(await (await index.fetch(url)).text());
    const values = (subject: string, predicate: string) =>
        quads
            .filter((quad) => quad.subject.value === subject && quad.predicate.value === predicate)
            .map((quad) => quad.object.value);

    return { children: values(url, CONTAINS).sort(), values };
}

describe('PodIndex', () => {
    const etags = {
        [`${ROOT}shows/`]: 'shows',
        [`${ROOT}shows/lost/`]: 'lost',
        [`${ROOT}shows/lost/info`]: 'info',
        [`${ROOT}shows/lost/season-1/`]: 'season',
        [`${ROOT}shows/lost/season-1/episode-1`]: 'episode',
    };

    it('lists direct children with dates', async () => {
        const pod = new FakePod(etags);
        const { children, values } = await list(new PodIndex(pod, vi.fn()), `${ROOT}shows/lost/`);

        expect(children).toEqual([`${ROOT}shows/lost/info`, `${ROOT}shows/lost/season-1/`]);
        expect(values(`${ROOT}shows/lost/info`, MODIFIED)).toEqual([dateFrom(['info']).toISOString()]);
        expect(values(`${ROOT}shows/lost/season-1/`, DEEP_MODIFIED)).toHaveLength(1);
        expect(pod.requests).toEqual([]);
    });

    it('changes the dates of all containers above a changed document', async () => {
        const pod = new FakePod(etags);
        const index = new PodIndex(pod, vi.fn());
        const deepDate = async (url: string) => (await list(index, url)).values(url, DEEP_MODIFIED);
        const before = await deepDate(`${ROOT}shows/`);

        expect(await deepDate(`${ROOT}shows/`)).toEqual(before);

        pod.change(`${ROOT}shows/lost/season-1/episode-1`, 'watched');

        expect(await deepDate(`${ROOT}shows/`)).not.toEqual(before);
    });

    it('answers writes with the date that the next listing has', async () => {
        const pod = new FakePod(etags);
        const index = new PodIndex(pod, vi.fn());
        const url = `${ROOT}shows/lost/info`;
        const response = await index.fetch(url, { method: 'PATCH' });
        const { values } = await list(index, `${ROOT}shows/lost/`);

        expect(new Date(response.headers.get('Last-Modified') ?? '').toISOString()).toEqual(values(url, MODIFIED)[0]);
    });

    it('follows created and deleted documents', async () => {
        const pod = new FakePod(etags);
        const index = new PodIndex(pod, vi.fn());

        await list(index, `${ROOT}shows/lost/`);
        pod.change(`${ROOT}shows/lost/info`, null);
        pod.change(`${ROOT}shows/lost/extra`, 'extra');

        expect((await list(index, `${ROOT}shows/lost/`)).children).toEqual([
            `${ROOT}shows/lost/extra`,
            `${ROOT}shows/lost/season-1/`,
        ]);
    });

    it('leaves missing containers to the module', async () => {
        const response = await new PodIndex(new FakePod(), vi.fn()).fetch(`${ROOT}shows/`);

        expect(response.status).toBe(404);
    });

    it('only reports changes from other devices', () => {
        const pod = new FakePod(etags);
        const onRemoteChange = vi.fn();

        new PodIndex(pod, onRemoteChange);
        pod.change(`${ROOT}shows/lost/info`, 'mine');
        expect(onRemoteChange).not.toHaveBeenCalled();

        pod.change(`${ROOT}shows/lost/info`, 'theirs', 'remote');
        expect(onRemoteChange).toHaveBeenCalledOnce();
    });
});

describe('declarePersonalProfile', () => {
    it('adds the type once', async () => {
        const pod = new FakePod({ [`${ROOT}profile/card`]: 'card' });

        await declarePersonalProfile(pod);
        expect(pod.requests).toEqual([`GET ${ROOT}profile/card`, `PATCH ${ROOT}profile/card`]);

        pod.fetch = async (input) => {
            pod.requests.push(`GET ${input as string}`);

            return new Response('<> a <http://xmlns.com/foaf/0.1/PersonalProfileDocument> .');
        };
        pod.requests = [];

        await declarePersonalProfile(pod);
        expect(pod.requests).toEqual([`GET ${ROOT}profile/card`]);
    });
});
