// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },

  modules: ['@nuxtjs/tailwindcss', 'nuxt-auth-utils', '@nuxtjs/turnstile', '@nuxt/eslint'],

  turnstile: {
    siteKey: process.env.NUXT_TURNSTILE_SITE_KEY || '',
  },

  runtimeConfig: {
    // Sessions end this long after login, however active the user is.
    // Override with NUXT_SESSION_MAX_AGE_HOURS (capped by session.maxAge below).
    sessionMaxAgeHours: 12,
    session: {
      // Cookie and sealed-session lifetime (seconds): a hard upper bound
      maxAge: 60 * 60 * 12,
    },
    turnstile: {
      // This can be overridden at runtime via the NUXT_TURNSTILE_SECRET_KEY
      // environment variable.
      secretKey: '',
    },
    database: {
      host: process.env.DATABASE_HOST || 'localhost',
      port: parseInt(process.env.DATABASE_PORT || '5432'),
      user: process.env.DATABASE_USER || 'postgres',
      password: process.env.DATABASE_PASSWORD || '',
      name: process.env.DATABASE_NAME || 'hann',
      caCertificate: process.env.DATABASE_CA_CERTIFICATE || '',
    },
    public: {
      // Sessions end after this many minutes without activity (enforced on the
      // server; the browser also logs out). Override with
      // NUXT_PUBLIC_SESSION_IDLE_MINUTES.
      sessionIdleMinutes: 60,
      baseUrl: process.env.NUXT_PUBLIC_BASE_URL || 'https://clients.hannwellness.com',
      googleMapsApiKey: process.env.NUXT_PUBLIC_GOOGLE_MAPS_API_KEY || '',
      turnstile: {
        enabled: process.env.NUXT_TURNSTILE_ENABLED !== 'false',
        siteKey: process.env.NUXT_TURNSTILE_SITE_KEY || '',
      },
    },
  },
});
