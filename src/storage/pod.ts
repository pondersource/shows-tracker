const PERSONAL_PROFILE = 'http://xmlns.com/foaf/0.1/PersonalProfileDocument';
const RESOURCES_PATH = '_rs/resources/';

interface StoredResource {
    etag: string;
    triples?: string[];
}

interface ResourceRecord {
    url: string;
    resource: StoredResource;
}

export interface ResourceChange {
    origin: 'window' | 'local' | 'remote' | 'conflict';
    relativePath: string;
    oldValue?: ResourceRecord;
    newValue?: ResourceRecord;
}

/** The part of the data module's interface that this app uses. */
export interface PodApi {
    /** Whether this is a real Pod, and not the one that the data module keeps in another storage. */
    nativeSolidDocuments?: boolean;
    root: string;
    webId: string;
    fetch: typeof fetch;
    resources: {
        urls(): Promise<string[]>;
        get(url: string): Promise<StoredResource | undefined>;
    };
    onChange(callback: (change: ResourceChange) => void): () => void;
}

/** Aerogel only accepts a WebID in a document of this type, which the data module doesn't declare. */
export async function declarePersonalProfile(api: PodApi): Promise<void> {
    const url = api.webId.replace(/#.*$/, '');
    const profile = await api.fetch(url);

    if ((await profile.text()).includes(`<${PERSONAL_PROFILE}>`)) {
        return;
    }

    await api.fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/sparql-update' },
        body: `INSERT DATA { <${url}> a <${PERSONAL_PROFILE}> . }`,
    });
}

/**
 * Remembers what the data module's Pod contains, and lists its containers with modification dates.
 *
 * The module's own listings have no dates, so each sync would read every episode again. They also read
 * all the records for each container, which took a minute with ten long shows.
 */
export class PodIndex {
    private resources: Map<string, StoredResource> = new Map();
    private loaded?: Promise<void>;

    constructor(
        private api: PodApi,
        onRemoteChange: () => void,
    ) {
        api.onChange(({ origin, relativePath, oldValue, newValue }) => {
            if (!relativePath.startsWith(RESOURCES_PATH)) {
                return;
            }

            if (newValue?.url) {
                this.resources.set(newValue.url, newValue.resource);
            } else if (oldValue?.url) {
                this.resources.delete(oldValue.url);
            }

            if (origin === 'remote' || origin === 'conflict') {
                onRemoteChange();
            }
        });
    }

    public async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
        const url = (input instanceof Request ? input.url : String(input)).replace(/#.*$/, '');
        const method = init?.method ?? (input instanceof Request ? input.method : 'GET');

        if (method === 'GET' && url.endsWith('/')) {
            await (this.loaded ??= this.load());

            const container = this.resources.get(url);

            if (container) {
                return new Response(this.list(url, container), { headers: { 'Content-Type': 'text/turtle' } });
            }
        }

        const response = await this.api.fetch(input, init);
        const resource = this.resources.get(url);

        if (response.ok && resource) {
            response.headers.set('Last-Modified', dateFrom([resource.etag]).toUTCString());
        }

        return response;
    }

    private async load(): Promise<void> {
        for (const url of await this.api.resources.urls()) {
            const resource = this.resources.get(url) ?? (await this.api.resources.get(url));

            if (resource) {
                this.resources.set(url, resource);
            }
        }
    }

    private list(containerUrl: string, container: StoredResource): string {
        const urls = Array.from(this.resources.keys()).filter((url) => url.startsWith(containerUrl));
        const modified = (url: string) => {
            const contained = url.endsWith('/') ? urls.filter((other) => other.startsWith(url)) : [url];
            const etags = contained.map((containedUrl) => this.resources.get(containedUrl)?.etag ?? '');
            const property = url.endsWith('/')
                ? 'https://vocab.noeldemartin.com/solid-extra/deepLastModified'
                : 'http://purl.org/dc/terms/modified';

            return `<${url}> <${property}> "${dateFrom(etags).toISOString()}"^^<http://www.w3.org/2001/XMLSchema#dateTime> .`;
        };

        return [
            ...(container.triples ?? []),
            `<${containerUrl}> a <http://www.w3.org/ns/ldp#Container> .`,
            modified(containerUrl),
            ...urls
                .filter((url) => /^[^/]+\/?$/.test(url.slice(containerUrl.length)))
                .flatMap((url) => [
                    `<${containerUrl}> <http://www.w3.org/ns/ldp#contains> <${url}> .`,
                    `<${url}> a <http://www.w3.org/ns/ldp#Resource> .`,
                    ...(url.endsWith('/') ? [`<${url}> a <http://www.w3.org/ns/ldp#Container> .`] : []),
                    modified(url),
                ]),
        ].join('\n');
    }
}

/**
 * A date that stands for these versions. The module stores a new ETag with every change, but no date. Aerogel
 * only looks at whether the date is the same as in the last sync, so it doesn't have to be the real one.
 */
export function dateFrom(etags: string[]): Date {
    let sum = 0;

    for (const etag of etags) {
        let hash = 0x811c9dc5;

        for (let i = 0; i < etag.length; i++) {
            hash = Math.imul(hash ^ etag.charCodeAt(i), 0x01000193) >>> 0;
        }

        sum = (sum + hash) % 0x100000000;
    }

    // Aerogel treats dates that are less than two seconds apart as the same.
    return new Date(sum * 2000);
}
