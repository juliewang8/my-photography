// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import { cacheCloudflare } from '@astrojs/cloudflare/cache';
import react from '@astrojs/react';

export default defineConfig({
  output: 'server',
  adapter: cloudflare({ imageService: 'passthrough' }),
  integrations: [react()],
  session: false,
  // Public HTML is cached at Cloudflare's edge and purged when you publish.
  cache: { provider: cacheCloudflare() },
  devToolbar: { enabled: false },
});
