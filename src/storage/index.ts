import { App, Errors, Events, translateWithDefault } from '@aerogel/core';
import type { Plugin } from '@aerogel/core';
import { Cloud } from '@aerogel/plugin-local-first';
import { Router } from '@aerogel/plugin-routing';
import { AuthenticationCancelledError, Authenticator, Solid } from '@aerogel/plugin-solid';
import type { AuthSession } from '@aerogel/plugin-solid';
import { fetchLoginUserProfile } from '@noeldemartin/solid-utils';
import type { SolidUserProfile } from '@noeldemartin/solid-utils';
import { debounce } from '@noeldemartin/utils';
import { getBootedModels, isCoreModel, requireEngine } from 'soukai-bis';

import { declarePersonalProfile, PodIndex } from './pod';
import type { PodApi } from './pod';

interface Connection {
    api: PodApi;
    rs: { connected: boolean; remote: { userAddress?: string } };
    fetch: typeof fetch;
    /** Resolves once a login redirect was handled, and the address of the page restored. */
    ready: Promise<void>;
    restore(): Promise<SolidUserProfile | null>;
    onUser(listener: (user: SolidUserProfile | null) => void): () => void;
    open(): void;
    disconnect(): void;
}

// Loaded by the scripts in index.html, see src/assets/public/storage/vendor.json.
const { RemoteStorage, Widget, PonderSourceModules } = globalThis as unknown as {
    RemoteStorage: unknown;
    Widget: unknown;
    PonderSourceModules: {
        dataModule(name: string, rdfClasses: string[]): unknown;
        connectApp(module: unknown, options: object): Connection;
    };
};

/** The widget and its rs.js connection. On a Solid Pod, the app edits its original documents. */
export const storage = PonderSourceModules.connectApp(
    PonderSourceModules.dataModule('shows-tracker', ['https://schema.org/TVSeries']),
    {
        RemoteStorage,
        Widget,
        nativeSolid: true,
        widgetOptions: { skipInitial: false, leaveOpen: false },
        // Public ids of the Ponder Source apps, no secrets.
        apiKeys: {
            googledrive: '682507954614-erhifm4fj4dt7ft6duto0smcp54fmi6i.apps.googleusercontent.com',
            dropbox: 'gaezgoax9khjilj',
            onedrive: '580dcb92-f05e-4ec9-ac33-48f005b8bd01',
        },
    },
);

const pod = new PodIndex(
    storage.api,
    debounce(() => Cloud.sync(), 2000),
);

const storageFetch: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const { api } = storage;

    return !api.nativeSolidDocuments && url.startsWith(api.root) ? pod.fetch(input, init) : storage.fetch(input, init);
};

/** Open the widget, after the click that asked for it has passed the widget's outside-click listener. */
export function openStorage(): void {
    setTimeout(() => storage.open());
}

/** Gives Aerogel the storage that is connected in the widget, as if it were a Solid account. */
class RemoteStorageAuthenticator extends Authenticator {
    public async login(): Promise<AuthSession> {
        const user = await storage.restore();

        if (!user) {
            if (App.isMounted()) {
                openStorage();
            }

            throw new AuthenticationCancelledError();
        }

        if (!App.isMounted()) {
            // The router is still starting, and would "return" to the home page after this login.
            Router.flashRoute = null;
        }

        await this.initAuthenticatedFetch(storageFetch);

        if (!storage.api.nativeSolidDocuments) {
            await declarePersonalProfile(storage.api);
        }

        const profile = await fetchLoginUserProfile(user.webId, { fetch: storageFetch, required: true });

        rememberProfile(useConnectedStorage(profile ?? user));

        return this.startSession({ user: profile ?? user, loginUrl: user.webId });
    }

    public async logout(): Promise<void> {
        if (storage.rs.connected) {
            // rs.js reports this once its own copy of the data is gone.
            await new Promise<void>((resolve) => {
                storage.onUser((user) => user || resolve());
                storage.disconnect();
            });
        }

        await this.endSession();
    }

    protected async restoreSession(): Promise<void> {
        // Aerogel reconnects on startup by calling login().
    }
}

export const authenticator = new RemoteStorageAuthenticator();

function rememberProfile(user: SolidUserProfile): void {
    Solid.setState({
        profiles: { ...Solid.profiles, [user.webId]: user },
        staleProfiles: Solid.staleProfiles.filter((webId) => webId !== user.webId),
    });
}

/** Point the profile that Aerogel read to the storage that is connected in the widget. */
export function useConnectedStorage(user: SolidUserProfile): SolidUserProfile {
    const { api, rs } = storage;

    if (!rs.connected || api.webId !== user.webId) {
        return user;
    }

    user.storageUrls = [api.root];

    if (!user.writableProfileUrl?.startsWith(api.root)) {
        user.writableProfileUrl = null;
    }

    if (!api.nativeSolidDocuments) {
        user.name = rs.remote.userAddress || user.name;
    }

    return user;
}

async function onUser(user: SolidUserProfile | null): Promise<void> {
    await Solid.booted;

    if (!user) {
        // Disconnected in the widget. The logout button gets here too, after it forgot the session.
        if (Solid.wasLoggedIn()) {
            await Solid.logout(true);
        }

        return;
    }

    const staysDisconnected = !App.isMounted() && Solid.wasLoggedIn() && !Solid.autoReconnect;

    if (Solid.isLoggedIn() || staysDisconnected) {
        return;
    }

    rememberProfile(user);

    await Solid.login(user.webId, { authenticator: 'remotestorage' });
}

let changingAccount = Promise.resolve();

storage.onUser((user) => {
    changingAccount = changingAccount
        .then(() => onUser(user))
        .catch((error) =>
            Errors.report(error, translateWithDefault('storage.failed', 'Your storage could not be opened')),
        );
});

const changedDuringSync = new Set<string>();

/**
 * A sync can mark a document as synchronized although it was changed since the sync began, and Aerogel would
 * never upload that change. Remember these documents, and synchronize them again.
 */
function trackChangesDuringSync(): void {
    for (const modelClass of getBootedModels().values()) {
        if (isCoreModel(modelClass)) {
            continue;
        }

        for (const event of ['created', 'updated', 'deleted'] as const) {
            modelClass.on(event, (model) => {
                if (Cloud.syncing) {
                    changedDuringSync.add(model.requireDocumentUrl());
                }
            });
        }
    }

    Events.on('cloud:sync-completed', async () => {
        if (changedDuringSync.size === 0) {
            return;
        }

        const documentUrls = Array.from(changedDuringSync);

        changedDuringSync.clear();

        await requireEngine('PurgesMetadata').purgeMetadata({ documentUrls });

        setTimeout(() => Cloud.sync());
    });
}

/** Restores the connection before the local-first plugin starts, which then uploads or syncs the shows. */
export const storagePlugin: Plugin = {
    name: 'pondersource/storage',
    async install() {
        Events.on('auth:login', () => {
            // Some storages connect without leaving the page, when the startup sync is long gone.
            if (App.isMounted()) {
                setTimeout(() => (Cloud.ready ? Cloud.sync() : Cloud.setup()));
            }
        });

        // A first upload with several shows creates the type index once for each of them, and all but one fail.
        Events.on('cloud:backup-started', async () => {
            const typeIndexes = await Solid.findTypeIndexes();

            if (typeIndexes.length === 0) {
                await Solid.findOrCreatePrivateTypeIndex();
            }
        });

        trackChangesDuringSync();

        await storage.restore().catch(() => null);
        await changingAccount;
    },
};

declare module '@aerogel/plugin-solid' {
    interface Authenticators {
        remotestorage: RemoteStorageAuthenticator;
    }
}
