export interface AuditLogEntry {
  id: number;
  event: string;
  created_at: string;
  user_id: number | null;
  user_name: string | null;
  username: string | null;
  actor_id: number | null;
  actor_name: string | null;
  ip: string | null;
  user_agent: string | null;
  details: Record<string, unknown> | null;
}

export interface AuditLogFilter {
  userId?: number;
  event?: string;
}

/** Admin: the account audit log and the access review export. */
export const useAuditLog = () => {
  const getEntries = (filter: AuditLogFilter, before?: number) =>
    $fetch<{ entries: AuditLogEntry[]; hasMore: boolean }>('/api/audit-log', {
      query: { ...filter, before, limit: 50 },
    });

  /** Download the access review CSV. */
  const downloadAccessReview = async () => {
    const csv = await $fetch<string>('/api/users/access-review', { responseType: 'text' });
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `access-review-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return { getEntries, downloadAccessReview };
};
