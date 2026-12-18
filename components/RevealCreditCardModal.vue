<template>
  <div
    v-if="modelValue"
    class="fixed inset-0 bg-gray-600 bg-opacity-50 overflow-y-auto h-full w-full z-50"
    @click.self="closeModal"
  >
    <div class="relative top-20 mx-auto p-5 border w-full max-w-md shadow-lg rounded-md bg-white">
      <!-- Modal Header -->
      <div class="pb-3 border-b">
        <h3 class="text-xl font-semibold text-gray-900">View Card Details</h3>
      </div>

      <!-- Modal Body -->
      <form class="mt-4" @submit.prevent="handleReveal">
        <p class="text-sm text-gray-700 mb-4">
          Re-enter your password to view the full card details. This access will be recorded in the
          audit log.
        </p>

        <label for="reveal-password" class="block text-sm font-medium text-gray-700 mb-1">
          Password
        </label>
        <input
          id="reveal-password"
          ref="passwordInput"
          v-model="password"
          type="password"
          autocomplete="current-password"
          class="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
        />

        <!-- Error Message -->
        <div v-if="errorMessage" class="mt-4 p-3 bg-red-50 border border-red-200 rounded-md">
          <p class="text-sm text-red-600">{{ errorMessage }}</p>
        </div>

        <!-- Modal Footer -->
        <div class="flex justify-end space-x-3 pt-4 mt-4 border-t">
          <button
            type="button"
            @click="closeModal"
            class="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            :disabled="isRevealing || !password"
            class="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {{ isRevealing ? 'Verifying...' : 'View Card' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { RevealedCreditCard } from '~/composables/useCreditCard';

interface Props {
  modelValue: boolean;
  referralId: string;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  revealed: [card: RevealedCreditCard];
}>();

const { revealCreditCard } = useCreditCard();

const password = ref('');
const isRevealing = ref(false);
const errorMessage = ref('');
const passwordInput = ref<HTMLInputElement | null>(null);

watch(
  () => props.modelValue,
  async (open) => {
    if (open) {
      await nextTick();
      passwordInput.value?.focus();
    }
  }
);

const closeModal = () => {
  emit('update:modelValue', false);
  password.value = '';
  errorMessage.value = '';
};

const handleReveal = async () => {
  if (!password.value) return;

  isRevealing.value = true;
  errorMessage.value = '';

  try {
    const card = await revealCreditCard(props.referralId, password.value);
    emit('revealed', card);
    closeModal();
  } catch (error: any) {
    errorMessage.value = error.data?.message || 'Failed to verify password';
    password.value = '';
  } finally {
    isRevealing.value = false;
  }
};
</script>
