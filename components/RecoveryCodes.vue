<template>
  <div>
    <p class="text-sm text-gray-700 mb-3">
      Save these recovery codes somewhere safe, such as a password manager. If you lose your phone,
      each code lets you log in once. <strong>They won't be shown again.</strong>
    </p>
    <ul
      class="grid grid-cols-2 gap-2 p-4 bg-gray-50 border border-gray-200 rounded-md font-mono text-sm text-gray-900"
    >
      <li v-for="code in codes" :key="code" class="text-center">{{ code }}</li>
    </ul>
    <div class="flex gap-3 mt-3 text-sm">
      <button type="button" class="text-blue-600 hover:text-blue-800" @click="copy">
        {{ copied ? 'Copied' : 'Copy' }}
      </button>
      <button type="button" class="text-blue-600 hover:text-blue-800" @click="download">
        Download
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{ codes: string[] }>();

const copied = ref(false);
const text = computed(
  () =>
    `Hann Psychological Services: two-factor recovery codes\n` +
    `Each code works once.\n\n${props.codes.join('\n')}\n`
);

const copy = async () => {
  await navigator.clipboard.writeText(text.value);
  copied.value = true;
  setTimeout(() => (copied.value = false), 2000);
};

const download = () => {
  const url = URL.createObjectURL(new Blob([text.value], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'hann-recovery-codes.txt';
  link.click();
  URL.revokeObjectURL(url);
};
</script>
