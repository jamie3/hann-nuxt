<template>
  <div class="flex items-center justify-center min-h-screen">
    <div class="max-w-md w-full bg-white rounded-lg shadow-md p-8">
      <h2 class="text-2xl font-bold text-center mb-6 text-gray-800">Login</h2>

      <div
        v-if="sessionExpired"
        class="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-md text-sm text-amber-800"
      >
        Your session expired. Please log in again.
      </div>

      <!-- Step 2: code from the authenticator app -->
      <form v-if="codeStep" @submit.prevent="onSubmitCode" class="space-y-4">
        <p class="text-sm text-gray-600">
          <template v-if="!useRecoveryCode">
            Enter the 6-digit code from your authenticator app.
          </template>
          <template v-else>
            Enter one of the recovery codes you saved when you set up two-factor authentication.
            Each code works once.
          </template>
        </p>

        <div>
          <label for="code" class="block text-sm font-medium text-gray-700 mb-1">
            {{ useRecoveryCode ? 'Recovery code' : 'Authentication code' }}
          </label>
          <input
            id="code"
            ref="codeInput"
            v-model="code"
            type="text"
            :inputmode="useRecoveryCode ? 'text' : 'numeric'"
            :autocomplete="useRecoveryCode ? 'off' : 'one-time-code'"
            :placeholder="useRecoveryCode ? 'XXXXX-XXXXX' : '123456'"
            :maxlength="useRecoveryCode ? 20 : 7"
            class="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 tracking-widest text-center text-lg"
          />
        </div>

        <div v-if="errorMessage" class="p-3 bg-red-50 border border-red-200 rounded-md">
          <p class="text-sm text-red-600">{{ errorMessage }}</p>
        </div>

        <button
          type="submit"
          :disabled="codeSubmitting || code.trim().length < 6"
          class="w-full bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {{ codeSubmitting ? 'Checking...' : 'Verify' }}
        </button>

        <div class="flex justify-between text-sm">
          <button type="button" class="text-blue-600 hover:text-blue-800" @click="toggleRecovery">
            {{ useRecoveryCode ? 'Use authenticator app' : 'Use a recovery code' }}
          </button>
          <button type="button" class="text-gray-500 hover:text-gray-700" @click="restart">
            Start over
          </button>
        </div>
      </form>

      <form v-else @submit="onSubmit" class="space-y-4">
        <div>
          <label for="username" class="block text-sm font-medium text-gray-700 mb-1">
            Username
          </label>
          <input
            v-model="username"
            type="text"
            id="username"
            name="username"
            class="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            :class="{ 'border-red-500': errors.username }"
          />
          <p v-if="errors.username" class="mt-1 text-sm text-red-500">
            {{ errors.username }}
          </p>
        </div>

        <div>
          <label for="password" class="block text-sm font-medium text-gray-700 mb-1">
            Password
          </label>
          <input
            v-model="password"
            type="password"
            id="password"
            name="password"
            class="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
            :class="{ 'border-red-500': errors.password }"
          />
          <p v-if="errors.password" class="mt-1 text-sm text-red-500">
            {{ errors.password }}
          </p>
        </div>

        <!-- Turnstile -->
        <div v-if="turnstileEnabled">
          <NuxtTurnstile v-model="turnstileToken" />
        </div>

        <div v-if="errorMessage" class="p-3 bg-red-50 border border-red-200 rounded-md">
          <p class="text-sm text-red-600">{{ errorMessage }}</p>
        </div>

        <button
          type="submit"
          :disabled="isSubmitting"
          class="w-full bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {{ isSubmitting ? 'Logging in...' : 'Login' }}
        </button>
      </form>

      <p v-if="!codeStep" class="mt-6 text-center text-sm">
        <NuxtLink to="/forgot-password" class="text-blue-600 hover:text-blue-800">
          Forgot your password?
        </NuxtLink>
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useForm, useField } from 'vee-validate';
import { toTypedSchema } from '@vee-validate/zod';
import { z } from 'zod';

definePageMeta({
  layout: 'login',
});

// Define validation schema
const schema = toTypedSchema(
  z.object({
    username: z.string().min(1, 'Username is required'),
    password: z.string().min(3, 'Password must be at least 3 characters'),
  })
);

// Initialize form
const { handleSubmit, errors, isSubmitting } = useForm({
  validationSchema: schema,
});

// Define fields
const { value: username } = useField<string>('username');
const { value: password } = useField<string>('password');

// Turnstile token
const turnstileToken = ref<string>('');

// Check if Turnstile is enabled
const config = useRuntimeConfig();
const turnstileEnabled = computed(() => config.public.turnstile?.enabled || false);

// Use auth composable
const { performLogin, verifyLoginCode, error: authError } = useAuth();

// Error message from API
const errorMessage = computed(() => authError.value);

// Get redirect parameter from query string
const route = useRoute();
// Only same-site paths (no open redirects to other sites)
const redirectTo = computed(() => {
  const r = route.query.redirect;
  return typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') ? r : '/';
});

const sessionExpired = computed(() => route.query.expired === '1');

// Two-factor step
const codeStep = ref(false);
const useRecoveryCode = ref(false);
const code = ref('');
const codeSubmitting = ref(false);
const codeInput = ref<HTMLInputElement | null>(null);

const focusCode = () => nextTick(() => codeInput.value?.focus());

const toggleRecovery = () => {
  useRecoveryCode.value = !useRecoveryCode.value;
  code.value = '';
  focusCode();
};

const restart = () => {
  codeStep.value = false;
  useRecoveryCode.value = false;
  code.value = '';
  password.value = '';
};

// Handle form submission
const onSubmit = handleSubmit(async (values) => {
  const result = await performLogin(
    {
      username: values.username,
      password: values.password,
      turnstileToken: turnstileToken.value,
    },
    redirectTo.value
  );
  if (result.success && result.twoFactorRequired) {
    codeStep.value = true;
    focusCode();
  }
});

const onSubmitCode = async () => {
  codeSubmitting.value = true;
  try {
    const result = await verifyLoginCode(code.value, redirectTo.value);
    if (!result.success) {
      code.value = '';
      if (result.restart) restart();
      else focusCode();
    }
  } finally {
    codeSubmitting.value = false;
  }
};
</script>
