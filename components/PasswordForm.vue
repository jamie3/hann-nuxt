<template>
  <form class="space-y-4" @submit.prevent="onSubmit">
    <div v-if="requireCurrent">
      <label for="current-password" class="block text-sm font-medium text-gray-700 mb-1">
        Current Password
      </label>
      <input
        id="current-password"
        v-model="currentPassword"
        type="password"
        autocomplete="current-password"
        class="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
    </div>

    <div>
      <label for="new-password" class="block text-sm font-medium text-gray-700 mb-1">
        New Password
      </label>
      <input
        id="new-password"
        v-model="newPassword"
        type="password"
        autocomplete="new-password"
        :placeholder="`At least ${PASSWORD_MIN_LENGTH} characters`"
        class="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
    </div>

    <div>
      <label for="confirm-password" class="block text-sm font-medium text-gray-700 mb-1">
        Confirm New Password
      </label>
      <input
        id="confirm-password"
        v-model="confirmPassword"
        type="password"
        autocomplete="new-password"
        class="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
    </div>

    <div v-if="shownError" class="p-3 bg-red-50 border border-red-200 rounded-md">
      <p class="text-sm text-red-600">{{ shownError }}</p>
    </div>

    <div v-if="success" class="p-3 bg-green-50 border border-green-200 rounded-md">
      <p class="text-sm text-green-600">{{ success }}</p>
    </div>

    <button
      type="submit"
      :disabled="loading"
      class="w-full bg-blue-600 text-white py-2 px-4 rounded-md hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
    >
      {{ loading ? 'Saving...' : submitLabel }}
    </button>
  </form>
</template>

<script setup lang="ts">
import { passwordSchema, PASSWORD_MIN_LENGTH } from '~/utils/passwordPolicy';

const props = withDefaults(
  defineProps<{
    loading?: boolean;
    error?: string | null;
    success?: string | null;
    requireCurrent?: boolean;
    submitLabel?: string;
  }>(),
  { loading: false, error: null, success: null, requireCurrent: false, submitLabel: 'Save' }
);

const emit = defineEmits<{
  submit: [value: { currentPassword: string; newPassword: string }];
}>();

const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const localError = ref('');

const shownError = computed(() => localError.value || props.error);

const onSubmit = () => {
  localError.value = '';

  if (props.requireCurrent && !currentPassword.value) {
    localError.value = 'Enter your current password';
    return;
  }

  const parsed = passwordSchema.safeParse(newPassword.value);
  if (!parsed.success) {
    localError.value = parsed.error.issues[0].message;
    return;
  }

  if (newPassword.value !== confirmPassword.value) {
    localError.value = 'Passwords do not match';
    return;
  }

  emit('submit', { currentPassword: currentPassword.value, newPassword: newPassword.value });
};

const reset = () => {
  currentPassword.value = '';
  newPassword.value = '';
  confirmPassword.value = '';
  localError.value = '';
};

defineExpose({ reset });
</script>
