<template>
  <div class="container mx-auto px-4 py-8">
    <div class="flex items-center gap-3 mb-6">
      <NuxtLink to="/settings" class="text-sm text-blue-600 hover:text-blue-800">
        ← Settings
      </NuxtLink>
      <h1 class="text-3xl font-bold text-gray-900">Account audit log</h1>
    </div>

    <div class="bg-white shadow-sm rounded-lg p-6">
      <p class="text-sm text-gray-600 mb-4">
        Sign-ins, failed attempts, lockouts, and changes to passwords, two-factor and user accounts.
        Newest first.
      </p>

      <!-- Filters -->
      <div class="flex flex-wrap gap-3 mb-4">
        <select
          v-model="filterUserId"
          class="px-3 py-2 border border-gray-300 rounded-md text-sm"
          aria-label="Filter by user"
        >
          <option value="">All users</option>
          <option v-for="u in users" :key="u.id" :value="u.id">
            {{ u.name || u.username }} ({{ u.username }})
          </option>
        </select>
        <select
          v-model="filterEvent"
          class="px-3 py-2 border border-gray-300 rounded-md text-sm"
          aria-label="Filter by event"
        >
          <option value="">All events</option>
          <option v-for="(label, key) in AUTH_AUDIT_EVENTS" :key="key" :value="key">
            {{ label }}
          </option>
        </select>
      </div>

      <div v-if="error" class="p-3 mb-4 bg-red-50 border border-red-200 rounded-md">
        <p class="text-sm text-red-600">{{ error }}</p>
      </div>

      <div class="overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm">
          <thead class="bg-gray-50">
            <tr>
              <th class="px-4 py-2 text-left font-medium text-gray-500">When</th>
              <th class="px-4 py-2 text-left font-medium text-gray-500">Event</th>
              <th class="px-4 py-2 text-left font-medium text-gray-500">Account</th>
              <th class="px-4 py-2 text-left font-medium text-gray-500">By</th>
              <th class="px-4 py-2 text-left font-medium text-gray-500">IP address</th>
              <th class="px-4 py-2 text-left font-medium text-gray-500">Details</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100">
            <tr v-for="entry in entries" :key="entry.id" :class="rowClass(entry.event)">
              <td class="px-4 py-2 whitespace-nowrap text-gray-700">
                {{ formatDateTime(entry.created_at) }}
              </td>
              <td class="px-4 py-2 text-gray-900">{{ label(entry.event) }}</td>
              <td class="px-4 py-2 text-gray-700">
                {{ entry.user_name || entry.username || '—' }}
                <span
                  v-if="entry.username && entry.user_name && entry.username !== entry.user_name"
                  class="text-gray-400"
                >
                  ({{ entry.username }})
                </span>
              </td>
              <td class="px-4 py-2 text-gray-700">{{ entry.actor_name || '' }}</td>
              <td class="px-4 py-2 text-gray-700 whitespace-nowrap" :title="entry.user_agent || ''">
                {{ entry.ip || '' }}
              </td>
              <td class="px-4 py-2 text-gray-500 text-xs">{{ describe(entry.details) }}</td>
            </tr>
            <tr v-if="!loading && entries.length === 0">
              <td colspan="6" class="px-4 py-6 text-center text-gray-500">No matching events.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="mt-4 text-center">
        <p v-if="loading" class="text-sm text-gray-500">Loading...</p>
        <button
          v-else-if="hasMore"
          type="button"
          class="px-4 py-2 border border-gray-300 rounded-md text-sm text-gray-700 hover:bg-gray-50"
          @click="load(true)"
        >
          Load more
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { AUTH_AUDIT_EVENTS } from '~/types/auth-audit-events';
import type { AuditLogEntry } from '~/composables/useAuditLog';

definePageMeta({
  layout: 'default',
});

useHead({ title: 'Account audit log - Hann Psychological Services' });

const { getEntries } = useAuditLog();
const { users, getUsers } = useUsers();

const entries = ref<AuditLogEntry[]>([]);
const hasMore = ref(false);
const loading = ref(false);
const error = ref('');
const filterUserId = ref<string>('');
const filterEvent = ref<string>('');

const label = (event: string) => (AUTH_AUDIT_EVENTS as Record<string, string>)[event] ?? event;

// Failures and lockouts stand out
const rowClass = (event: string) =>
  /failure|blocked|locked|auto_disabled|revoked/.test(event) && event !== 'account.unlocked'
    ? 'bg-red-50'
    : '';

/** One-line summary of an entry's details. */
const describe = (details: Record<string, unknown> | null): string => {
  if (!details) return '';
  return Object.entries(details)
    .map(([key, value]) => {
      if (value && typeof value === 'object' && 'from' in value && 'to' in value) {
        const v = value as { from: unknown; to: unknown };
        const show = (x: unknown) =>
          Array.isArray(x) ? x.join(', ') || 'none' : String(x ?? 'none');
        return `${key}: ${show(v.from)} → ${show(v.to)}`;
      }
      if (value === true) return key;
      return `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`;
    })
    .join('; ');
};

const load = async (more = false) => {
  loading.value = true;
  error.value = '';
  try {
    const before = more ? entries.value[entries.value.length - 1]?.id : undefined;
    const result = await getEntries(
      {
        userId: filterUserId.value ? Number(filterUserId.value) : undefined,
        event: filterEvent.value || undefined,
      },
      before
    );
    entries.value = more ? [...entries.value, ...result.entries] : result.entries;
    hasMore.value = result.hasMore;
  } catch (err: any) {
    error.value = err.data?.message || 'Failed to load the audit log.';
  } finally {
    loading.value = false;
  }
};

watch([filterUserId, filterEvent], () => load());

onMounted(() => {
  load();
  getUsers();
});
</script>
