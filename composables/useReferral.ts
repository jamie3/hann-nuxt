import type { Referral } from '~/server/types/referral-types';

interface ReferralResponse {
  success: boolean;
  referral: Referral;
}

export const useReferral = () => {
  const referral = ref<Referral | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);

  const getReferral = async (id: string) => {
    loading.value = true;
    error.value = null;

    try {
      const response = await $fetch<ReferralResponse>(`/api/referral/${id}`);

      if (response && response.referral) {
        referral.value = response.referral;
      }
    } catch (err: any) {
      error.value = err.message || 'An error occurred';
      referral.value = null;
    } finally {
      loading.value = false;
    }
  };

  const openReferral = async (id: string) => {
    const response = await $fetch<ReferralResponse>(`/api/referral/${id}/open`, {
      method: 'POST',
    });

    if (response.success && response.referral) {
      referral.value = response.referral;
    }
    return response;
  };

  const closeReferral = async (id: string) => {
    const response = await $fetch<ReferralResponse>(`/api/referral/${id}/close`, {
      method: 'POST',
    });

    if (response.success && response.referral) {
      referral.value = response.referral;
    }
    return response;
  };

  const archiveReferral = async (id: string) => {
    const response = await $fetch<ReferralResponse>(`/api/referral/${id}/archive`, {
      method: 'POST',
    });

    if (response.success && response.referral) {
      referral.value = response.referral;
    }
    return response;
  };

  const deleteReferral = async (id: string) => {
    const response = await $fetch(`/api/referral/${id}/delete`, {
      method: 'POST',
    });
    return response;
  };

  const updateReferral = async (id: string, data: any) => {
    const response = await $fetch<ReferralResponse>(`/api/referral/${id}/update`, {
      method: 'POST',
      body: data,
    });

    if (response.success && response.referral) {
      referral.value = response.referral;
    }
    return response;
  };

  return {
    referral: readonly(referral),
    loading: readonly(loading),
    error: readonly(error),
    getReferral,
    openReferral,
    closeReferral,
    archiveReferral,
    deleteReferral,
    updateReferral,
  };
};
