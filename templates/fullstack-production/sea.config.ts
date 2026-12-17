import { defineConfig } from '@sea-fr/kit';
import { adapterNode } from '@sea-fr/kit/adapter-node';

export default defineConfig({
  kit: {
    adapter: adapterNode({ out: 'build' }),
    outDir: 'build',
    csrf: { checkOrigin: true },
  },
});
