<template>
    <form v-if="TMDB.needsPersonalKey" class="mt-2 rounded-lg bg-gray-100 p-4" @submit.prevent="save()">
        <p class="text-sm text-gray-700">
            Shows come from The Movie Database. Get a free API key in
            <Link class="underline" href="https://www.themoviedb.org/settings/api">your TMDB settings</Link>. It stays
            in this browser.
        </p>
        <div class="mt-2 flex items-end gap-2">
            <Input v-model="apiKey" type="password" label="TMDB API key" autocomplete="off" class="flex-1" />
            <Button submit variant="secondary">Save</Button>
        </div>
    </form>
</template>

<script setup lang="ts">
import { UI } from '@aerogel/core';
import { ref } from 'vue';

import TMDB from '@/services/TMDB';

const apiKey = ref(TMDB.apiKey);

function save() {
    TMDB.setPersonalKey(apiKey.value);
    UI.toast('API key saved');
}
</script>
