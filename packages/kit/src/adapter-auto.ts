import { adapterBun } from './adapter-bun';
import { adapterCloudflare } from './adapter-cloudflare';
import { adapterDeno } from './adapter-deno';
import { adapterNetlify } from './adapter-netlify';
import { adapterNode } from './adapter-node';
import { adapterVercel } from './adapter-vercel';
import type { SeaAdapter, SeaBuilder } from './types';

export interface AutoAdapterOptions {
  readonly out?: string;
}

/**
 * Automatically selects the target deployment adapter (`Vercel`, `Cloudflare`, `Netlify`,
 * `Deno`, `Bun`, or `Node.js`) from build environment markers.
 */
export function detectTargetAdapter(options: AutoAdapterOptions = {}): SeaAdapter {
  if (process.env.VERCEL || process.env.NOW_BUILDER) {
    return adapterVercel({ runtime: process.env.SEA_EDGE ? 'edge' : 'nodejs20.x' });
  }
  if (process.env.CF_PAGES || process.env.CLOUDFLARE_WORKERS || process.env.WORKERS_RS) {
    return adapterCloudflare({ out: options.out });
  }
  if (process.env.NETLIFY || process.env.NETLIFY_LOCAL) {
    return adapterNetlify({ out: options.out });
  }
  if (
    process.env.DENO_DEPLOYMENT_ID ||
    process.env.DENO_DEPLOY ||
    typeof (globalThis as { Deno?: unknown }).Deno !== 'undefined'
  ) {
    return adapterDeno({ out: options.out });
  }
  if (
    process.env.BUN_RUNTIME ||
    typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined'
  ) {
    return adapterBun({ out: options.out });
  }
  return adapterNode({ out: options.out });
}

export function adapterAuto(options: AutoAdapterOptions = {}): SeaAdapter {
  return {
    name: '@sea/kit/adapter-auto',
    async adapt(builder: SeaBuilder): Promise<void> {
      const selected = detectTargetAdapter(options);
      builder.log.info(`@sea/kit/adapter-auto selected target adapter: ${selected.name}`);
      await selected.adapt(builder);
    },
  };
}

export default adapterAuto;
