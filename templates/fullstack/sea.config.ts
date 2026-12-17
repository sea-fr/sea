import { defineConfig } from '@sea-fr/kit';
import { adapterAuto } from '@sea-fr/kit/adapter-auto';

export default defineConfig({
  kit: {
    adapter: adapterAuto(),
    outDir: 'build',
    csrf: { checkOrigin: true },
  },
});
