<template>
  <div class="bg-white shadow-sm rounded-lg p-6">
    <h2 class="text-lg font-semibold text-gray-900 mb-4">Two-factor authentication</h2>

    <div
      v-if="usedRecoveryCode !== null"
      class="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-md text-sm text-amber-800"
    >
      You logged in with a recovery code. You have {{ usedRecoveryCode }} left. If you've lost your
      phone, ask an administrator to reset two-factor authentication so you can set it up again;
      otherwise you can create new recovery codes below.
    </div>

    <p v-if="!status" class="text-sm text-gray-500">Loading...</p>

    <template v-else-if="status.enabled">
      <p class="text-sm text-gray-700">
        <span
          class="px-2 inline-flex text-xs leading-5 font-semibold rounded-full bg-green-100 text-green-800"
          >On</span
        >
        since {{ formatDate(status.enabledAt ?? '') }}. You have
        {{ status.recoveryCodesRemaining }} unused recovery code{{
          status.recoveryCodesRemaining === 1 ? '' : 's'
        }}.
      </p>
      <p class="mt-2 text-xs text-gray-500">
        New phone? Ask an administrator to reset your two-factor authentication, then set it up
        again when you next log in.
      </p>

      <div v-if="newCodes" class="mt-4">
        <RecoveryCodes :codes="newCodes" />
      </div>

      <form v-else class="mt-4 space-y-3" @submit.prevent="regenerate">
        <label for="recovery-password" class="block text-sm font-medium text-gray-700">
          Create new recovery codes (your old ones will stop working)
        </label>
        <input
          id="recovery-password"
          v-model="password"
          type="password"
          autocomplete="current-password"
          placeholder="Your current password"
          class="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <p v-if="error" class="text-sm text-red-600">{{ error }}</p>
        <button
          type="submit"
          :disabled="submitting || !password"
          class="px-4 py-2 bg-gray-800 text-white text-sm rounded-md hover:bg-gray-900 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {{ submitting ? 'Creating...' : 'Create new recovery codes' }}
        </button>
      </form>
    </template>

    <template v-else>
      <p class="text-sm text-gray-700">
        Two-factor authentication is off.
        <span v-if="status.deadline">
          It will be required from {{ formatDate(status.deadline) }}.
        </span>
      </p>
      <NuxtLink
        :to="{ path: '/two-factor/setup', query: { redirect: '/profile' } }"
        class="inline-block mt-3 px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700"
      >
        Set up two-factor authentication
      </NuxtLink>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { TwoFactorStatus } from '~/composables/useTwoFactor';
import { formatDate } from '~/utils/dateTimeUtils';

const route = useRoute();
const { getStatus, regenerateRecoveryCodes } = useTwoFactor();

const status = ref<TwoFactorStatus | null>(null);
const password = ref('');
const error = ref('');
const submitting = ref(false);
const newCodes = ref<string[] | null>(null);

const usedRecoveryCode = computed(() => {
  const n = route.query.recoveryCodesRemaining;
  return typeof n === 'string' && /^\d+$/.test(n) ? Number(n) : null;
});

onMounted(async () => {
  status.value = await getStatus();
});

const regenerate = async () => {
  submitting.value = true;
  error.value = '';
  try {
    newCodes.value = await regenerateRecoveryCodes(password.value);
    password.value = '';
    status.value = await getStatus();
  } catch (err: any) {
    error.value = err.data?.message || 'Could not create new recovery codes.';
  } finally {
    submitting.value = false;
  }
};
</script>
