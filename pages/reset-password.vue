<template>
  <div class="flex items-center justify-center min-h-screen">
    <div class="max-w-md w-full bg-white rounded-lg shadow-md p-8">
      <h2 class="text-2xl font-bold text-center mb-6 text-gray-800">Reset Password</h2>

      <div v-if="checking" class="text-center py-4">
        <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto"></div>
      </div>

      <div v-else-if="done" class="space-y-4">
        <div class="p-3 bg-green-50 border border-green-200 rounded-md">
          <p class="text-sm text-green-700">
            Your password has been reset. You can now log in with your new password.
          </p>
        </div>
        <NuxtLink
          to="/login"
          class="block w-full text-center bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700 transition-colors"
        >
          Go to login
        </NuxtLink>
      </div>

      <div v-else-if="linkError" class="space-y-4">
        <div class="p-3 bg-red-50 border border-red-200 rounded-md">
          <p class="text-sm text-red-600">{{ linkError }}</p>
        </div>
        <NuxtLink
          to="/forgot-password"
          class="block w-full text-center bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700 transition-colors"
        >
          Request a new link
        </NuxtLink>
      </div>

      <PasswordForm
        v-else
        :loading="loading"
        :error="error"
        submit-label="Reset Password"
        @submit="onSubmit"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  layout: 'login',
});

const route = useRoute();
const token = computed(() => (typeof route.query.token === 'string' ? route.query.token : ''));

const { checkResetToken, resetPassword, loading, error } = useAuth();

const checking = ref(true);
const linkError = ref('');
const done = ref(false);

onMounted(async () => {
  if (!token.value) {
    linkError.value = 'This reset link is invalid. Please request a new one.';
  } else {
    const result = await checkResetToken(token.value);
    if (!result.success) linkError.value = result.error || 'This reset link is invalid.';
  }
  checking.value = false;
});

const onSubmit = async ({ newPassword }: { newPassword: string }) => {
  const result = await resetPassword(token.value, newPassword);
  if (result.success) done.value = true;
};

// Keep the token out of the Referer header sent to other sites
useHead({
  title: 'Reset Password - Hann Psychological Services',
  meta: [{ name: 'referrer', content: 'no-referrer' }],
});
</script>
