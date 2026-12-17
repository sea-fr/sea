import { defineConfig } from 'vite';
import sea from '@sea-fr/vite-plugin';

export default defineConfig({
  plugins: [sea({ fullstack: 'auto' })],
});
