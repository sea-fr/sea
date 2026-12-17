import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import sea from '@sea-fr/vite-plugin';

export default defineConfig({
  plugins: [sea({ fullstack: 'static' }), tailwindcss()],
});
