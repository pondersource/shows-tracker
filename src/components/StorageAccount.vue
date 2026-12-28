<template>
    <Account v-if="$solid.hasLoggedIn()" />
    <!-- The menu of Aerogel's <AccountLoggedOut>, which only connects Solid accounts. -->
    <DropdownMenu
        v-else
        align="start"
        :options="[
            { label: $td('user.logIn', 'Connect account'), click: () => openStorage() },
            { label: $td('user.settings', 'Settings'), click: () => $ui.modal(SettingsModal) },
        ]"
    >
        <Button
            size="icon"
            variant="ghost"
            :aria-label="$td('user.menu', 'Configuration')"
            :title="$td('user.menu', 'Configuration')"
        >
            <i-zondicons-cog class="size-5" />
        </Button>
    </DropdownMenu>
</template>

<script setup lang="ts">
import { SettingsModal } from '@aerogel/core';

import { openStorage } from '@/storage';
</script>
