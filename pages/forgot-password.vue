<template>
  <div class="flex items-center justify-center min-h-screen">
    <div class="max-w-md w-full bg-white rounded-lg shadow-md p-8">
      <h2 class="text-2xl font-bold text-center mb-2 text-gray-800">Forgot Password</h2>

      <div v-if="sent" class="space-y-4">
        <div class="p-3 bg-green-50 border border-green-200 rounded-md">
          <p class="text-sm text-green-700">{{ sent }}</p>
        </div>
        <p class="text-sm text-gray-600">
          The link expires in 1 hour. If you don't receive an email, check your spam folder or
          contact an administrator.
        </p>
      </div>

      <form v-else class="space-y-4" @submit.prevent="onSubmit">
        <p class="text-sm text-gray-600 text-center">
          Enter the email address on your account and we'll send you a link to reset your password.
        </p>

        <div>
          <label for="email" class="block text-sm font-medium text-gray-700 mb-1">Email</label>
          <input
            id="email"
            v-model="email"
            type="email"
            autocomplete="email"
            required
            class="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div v-if="turnstileEnabled">
          <NuxtTurnstile ref="turnstile" v-model="turnstileToken" />
        </div>

        <div v-if="error" class="p-3 bg-red-50 border border-red-200 rounded-md">
          <p class="text-sm text-red-600">{{ error }}</p>
        </div>

        <button
          type="submit"
          :disabled="loading || !email"
          class="w-full bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {{ loading ? 'Sending...' : 'Send Reset Link' }}
        </button>
      </form>

      <p class="mt-6 text-center text-sm">
        <NuxtLink to="/login" class="text-blue-600 hover:text-blue-800">Back to login</NuxtLink>
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  layout: 'login',
});

const email = ref('');
const turnstileToken = ref('');
const turnstile = ref<{ reset: () => void } | null>(null);
const sent = ref('');

const config = useRuntimeConfig();
const turnstileEnabled = computed(() => config.public.turnstile?.enabled || false);

const { requestPasswordReset, loading, error } = useAuth();

const onSubmit = async () => {
  const result = await requestPasswordReset(email.value.trim(), turnstileToken.value);
  if (result.success) {
    sent.value = result.message || 'If an account uses that email address, a link has been sent.';
  } else {
    // Tokens are single use
    turnstile.value?.reset();
  }
};

useHead({ title: 'Forgot Password - Hann Psychological Services' });
</script>
