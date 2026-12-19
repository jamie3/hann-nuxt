<template>
  <div class="flex items-center justify-center min-h-screen py-8">
    <div class="max-w-md w-full bg-white rounded-lg shadow-md p-8">
      <h2 class="text-2xl font-bold text-center mb-2 text-gray-800">Two-factor authentication</h2>

      <div v-if="loadError" class="p-3 bg-red-50 border border-red-200 rounded-md">
        <p class="text-sm text-red-600">{{ loadError }}</p>
      </div>

      <!-- Done: show recovery codes once -->
      <div v-else-if="recoveryCodes">
        <div class="mb-4 p-3 bg-green-50 border border-green-200 rounded-md text-sm text-green-800">
          Two-factor authentication is on. You'll be asked for a code each time you log in.
        </div>
        <RecoveryCodes :codes="recoveryCodes" />
        <label class="flex items-center gap-2 mt-4 text-sm text-gray-700">
          <input v-model="savedCodes" type="checkbox" />
          I have saved my recovery codes
        </label>
        <button
          type="button"
          :disabled="!savedCodes"
          class="w-full mt-4 bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
          @click="continueOn"
        >
          Continue
        </button>
      </div>

      <!-- Already on -->
      <div v-else-if="status?.enabled" class="text-sm text-gray-700">
        <p class="mb-4">Two-factor authentication is already on for your account.</p>
        <button
          type="button"
          class="w-full bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700"
          @click="continueOn"
        >
          Continue
        </button>
      </div>

      <!-- Setup -->
      <div v-else-if="setup">
        <p class="text-sm text-gray-600 mb-4">
          <template v-if="status?.setupRequired">
            Two-factor authentication is required for all staff. Set it up to continue.
          </template>
          <template v-else>
            Protect your account with a code from your phone as well as your password.
            <span v-if="daysLeft !== null">
              It will be required in {{ daysLeft }} day{{ daysLeft === 1 ? '' : 's' }}.
            </span>
          </template>
        </p>

        <ol class="list-decimal list-inside space-y-4 text-sm text-gray-700">
          <li>
            Install an authenticator app on your phone, such as Google Authenticator, Microsoft
            Authenticator or 1Password.
          </li>
          <li>
            In the app, add an account and scan this QR code:
            <!-- SVG generated on our server from the otpauth URI (no user content) -->
            <div class="flex justify-center my-3">
              <div class="w-48 h-48" v-html="setup.qrSvg" />
            </div>
            <details class="text-xs text-gray-600">
              <summary class="cursor-pointer">Can't scan it? Enter this key instead</summary>
              <code class="block mt-2 p-2 bg-gray-50 rounded break-all select-all">{{
                formattedSecret
              }}</code>
            </details>
          </li>
          <li>
            Enter the 6-digit code the app shows:
            <form class="mt-2 space-y-3" @submit.prevent="confirm">
              <input
                v-model="code"
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                placeholder="123456"
                maxlength="7"
                class="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 tracking-widest text-center text-lg"
              />
              <div v-if="error" class="p-3 bg-red-50 border border-red-200 rounded-md">
                <p class="text-sm text-red-600">{{ error }}</p>
              </div>
              <button
                type="submit"
                :disabled="submitting || code.replace(/\s/g, '').length !== 6"
                class="w-full bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {{ submitting ? 'Checking...' : 'Turn on two-factor authentication' }}
              </button>
            </form>
          </li>
        </ol>

        <p class="mt-6 text-center text-sm">
          <button
            v-if="!status?.setupRequired"
            type="button"
            class="text-gray-600 hover:text-gray-800"
            @click="continueOn"
          >
            Remind me later
          </button>
          <NuxtLink v-else to="/logout" class="text-gray-600 hover:text-gray-800">Log out</NuxtLink>
        </p>
      </div>

      <p v-else class="text-sm text-gray-500 text-center">Loading...</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { TwoFactorStatus } from '~/composables/useTwoFactor';

definePageMeta({
  layout: 'login',
});

const route = useRoute();
const { getStatus, beginSetup, enable } = useTwoFactor();

const status = ref<TwoFactorStatus | null>(null);
const setup = ref<{ secret: string; qrSvg: string } | null>(null);
const loadError = ref('');
const code = ref('');
const error = ref('');
const submitting = ref(false);
const recoveryCodes = ref<string[] | null>(null);
const savedCodes = ref(false);

const redirectTo = computed(() => {
  const r = route.query.redirect;
  return typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') ? r : '/';
});

const daysLeft = computed(() => {
  if (!status.value?.deadline) return null;
  const ms = new Date(status.value.deadline).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 86_400_000));
});

const formattedSecret = computed(() => setup.value?.secret.match(/.{1,4}/g)?.join(' ') ?? '');

onMounted(async () => {
  try {
    status.value = await getStatus();
    if (!status.value.enabled) {
      setup.value = await beginSetup();
    }
  } catch (err: any) {
    loadError.value = err.data?.message || 'Could not start two-factor setup. Please try again.';
  }
});

const confirm = async () => {
  submitting.value = true;
  error.value = '';
  try {
    recoveryCodes.value = await enable(code.value.replace(/\s/g, ''));
  } catch (err: any) {
    error.value = err.data?.message || 'That code is not right. Please try again.';
    code.value = '';
  } finally {
    submitting.value = false;
  }
};

const continueOn = () => navigateTo(redirectTo.value);
</script>
