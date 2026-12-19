<template>
  <div class="flex items-center justify-center min-h-screen">
    <div class="max-w-md w-full bg-white rounded-lg shadow-md p-8">
      <h2 class="text-2xl font-bold text-center mb-2 text-gray-800">Change Password</h2>
      <p v-if="required" class="text-sm text-gray-600 text-center mb-6">
        You're using a temporary password. Choose a new password to continue.
      </p>

      <PasswordForm
        :loading="loading"
        :error="error"
        require-current
        submit-label="Change Password"
        @submit="onSubmit"
      />

      <p class="mt-6 text-center text-sm">
        <NuxtLink to="/logout" class="text-gray-600 hover:text-gray-800">Log out</NuxtLink>
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
definePageMeta({
  layout: 'login',
});

const route = useRoute();
const { user } = useUserSession();
const required = computed(() => user.value?.mustChangePassword ?? false);

const { changePassword, loading, error } = useAuth();

// Only follow same-site paths
const redirectTo = computed(() => {
  const r = route.query.redirect;
  return typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') ? r : '/';
});

const onSubmit = async ({
  currentPassword,
  newPassword,
}: {
  currentPassword: string;
  newPassword: string;
}) => {
  const result = await changePassword(currentPassword, newPassword);
  if (result.success) {
    await navigateTo(redirectTo.value === '/change-password' ? '/' : redirectTo.value);
  }
};

useHead({ title: 'Change Password - Hann Psychological Services' });
</script>
