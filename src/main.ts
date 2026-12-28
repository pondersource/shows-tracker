import { bootstrap } from '@aerogel/core';
import i18n from '@aerogel/plugin-i18n';
import localFirst from '@aerogel/plugin-local-first';
import routing from '@aerogel/plugin-routing';
import solid from '@aerogel/plugin-solid';

import './assets/css/main.css';
import App from './App.vue';
import routes, { bindings } from './pages/index';
import { services } from './services';
import { authenticator, storage, storagePlugin, useConnectedStorage } from './storage';

// Solid redirects back with a code in the address, which the router must not see.
await storage.ready;

await bootstrap(App, {
    services,
    plugins: [
        i18n({ messages: import.meta.glob('@/lang/*.yaml') }),
        routing({ routes, bindings }),
        solid({
            models: import.meta.glob(['@/models/*', '!**/*.test.ts'], { eager: true }),
            authenticators: { remotestorage: authenticator },
            defaultAuthenticator: 'remotestorage',
            onUserProfileLoaded: useConnectedStorage,
        }),
        storagePlugin,
        localFirst(),
    ],
});
