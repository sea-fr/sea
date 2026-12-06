import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import sea from '@sea/vite-plugin';
import { build as viteBuild, createServer, preview as vitePreview } from 'vite';
import {
  buildFullstackProject,
  isFullstackProject,
  type AdapterChoice,
} from './build-kit';
import { checkProject } from './checker';
import { formatProject } from './format';
import {
  scaffoldProjectDetailed,
  type ScaffoldOptions,
  type ScaffoldResult,
} from './scaffold';
import {
  resolveTemplateId,
  STARTER_TEMPLATES,
  type SeaArchitectureMode,
  type StarterTemplateId,
  type StarterTemplateMeta,
} from './templates';

export {
  buildFullstackProject,
  isFullstackProject,
  type AdapterChoice,
  type BuildFullstackOptions,
} from './build-kit';
export { checkProject, findSeaFiles, type CheckReport } from './checker';
export { formatProject, type FormatError, type FormatReport } from './format';
export {
  scaffoldProject,
  scaffoldProjectDetailed,
  type ScaffoldOptions,
  type ScaffoldResult,
} from './scaffold';
export {
  buildTemplateFiles,
  DEFAULT_CANONICAL_SCOPE,
  DEFAULT_PUBLIC_SCOPE,
  detectCliPackageScope,
  normalizePackageScope,
  resolveTemplateId,
  rewriteTemplatePackageScope,
  STARTER_TEMPLATES,
  type BuildTemplateOptions,
  type SeaArchitectureMode,
  type StarterTemplateId,
  type StarterTemplateMeta,
} from './templates';

export interface ParsedCliArgs {
  command:
    | 'dev'
    | 'build'
    | 'preview'
    | 'check'
    | 'format'
    | 'lint'
    | 'create'
    | 'bench'
    | 'help'
    | 'version';
  target: string;
  port: number;
  host: string | boolean;
  open: boolean;
  outDir: string;
  adapter?: AdapterChoice;
  mode?: SeaArchitectureMode;
  template?: string;
  scope?: string;
  yes: boolean;
  strict: boolean;
  tsc: boolean;
  check: boolean;
  fix: boolean;
}

export interface CliIo {
  log?: (msg: string) => void;
  error?: (msg: string) => void;
  prompt?: (question: string) => Promise<string>;
}

const HELP_TEXT = `Sea Framework CLI v0.1.1

Usage:
  sea <command> [target] [options]

Commands:
  dev [root]       Start Vite development server with .sea HMR (default port 3000)
  build [root]     Build production bundle via Vite
  preview [root]   Preview production build locally
  check [root]     Compile and check all .sea files for diagnostics
  format [root]    Format all .sea files with prettier-plugin-sea
  lint [root]      Run Sea compiler diagnostics + Prettier format checks
  bench [suite]    Run performance benchmark suite (reactivity, dom, ssr, compiler, bundle)
  create <dir>     Scaffold a new Sea application (SPA or Fullstack)

Create Options:
  -m, --mode <mode>          Architecture mode: spa | fullstack
  -t, --template <id>        Starter template id:
                             SPA:       spa, spa-tailwind, spa-dashboard
                             Fullstack: fullstack, fullstack-tailwind, fullstack-auth-db
  --tailwind                 Shortcut for Tailwind CSS v4 variant in chosen mode
  --dashboard                Shortcut for spa-dashboard starter
  --auth-db                  Shortcut for fullstack-auth-db (Sea Auth + Drizzle ORM)
  --scope <scope>            Package scope for generated deps (default: auto-detected from CLI, e.g. @sea-fr)
  -y, --yes                  Skip interactive prompts and use resolved defaults

General Options:
  --port <number>            Dev/preview server port (default: 3000)
  --host [host]              Bind server host (default: localhost)
  --open                     Open browser on start
  --outDir <dir>             Output directory for build (default: dist)
  --adapter <name>           Fullstack deploy adapter (auto, node, static, bun, deno, cloudflare, vercel, vercel-edge, netlify, netlify-edge)
  --strict                   Treat compiler warnings as errors in check/lint
  --tsc                      Run tsc --noEmit alongside .sea checks
  --check                    Verify formatting without writing changes (format)
  --fix                      Auto-format .sea files before running lint checks
  -h, --help                 Show help
  -v, --version              Show version
`;

function normalizeMode(raw: string | undefined): SeaArchitectureMode | undefined {
  const val = raw?.trim().toLowerCase();
  if (val === 'spa' || val === 'client') return 'spa';
  if (val === 'fullstack' || val === 'kit' || val === 'ssr') return 'fullstack';
  return undefined;
}

export function parseCliArgs(argv: string[]): ParsedCliArgs {
  let command: ParsedCliArgs['command'] = 'help';
  let positional: string[] = [];
  let port = 3000;
  let host: string | boolean = false;
  let open = false;
  let outDir = 'dist';
  let adapter: AdapterChoice | undefined;
  let mode: SeaArchitectureMode | undefined;
  let template: string | undefined;
  let scope: string | undefined;
  let yes = false;
  let strict = false;
  let tsc = false;
  let check = false;
  let fix = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '-h' || arg === '--help') {
      command = 'help';
      return {
        command,
        target: '.',
        port,
        host,
        open,
        outDir,
        adapter,
        mode,
        template,
        scope,
        yes,
        strict,
        tsc,
        check,
        fix,
      };
    }
    if (arg === '-v' || arg === '--version') {
      command = 'version';
      return {
        command,
        target: '.',
        port,
        host,
        open,
        outDir,
        adapter,
        mode,
        template,
        scope,
        yes,
        strict,
        tsc,
        check,
        fix,
      };
    }
    if (arg === '--port' && argv[i + 1]) {
      const parsed = Number(argv[++i]);
      if (Number.isFinite(parsed) && parsed > 0) port = parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isFinite(parsed) && parsed > 0) port = parsed;
    } else if (arg === '--host') {
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        host = argv[++i]!;
      } else {
        host = true;
      }
    } else if (arg.startsWith('--host=')) {
      host = arg.slice('--host='.length) || true;
    } else if (arg === '--open') {
      open = true;
    } else if (arg === '--outDir' && argv[i + 1]) {
      outDir = argv[++i]!;
    } else if (arg.startsWith('--outDir=')) {
      outDir = arg.slice('--outDir='.length);
    } else if (arg === '--adapter' && argv[i + 1]) {
      adapter = argv[++i] as AdapterChoice;
    } else if (arg.startsWith('--adapter=')) {
      adapter = arg.slice('--adapter='.length) as AdapterChoice;
    } else if ((arg === '--mode' || arg === '-m') && argv[i + 1]) {
      mode = normalizeMode(argv[++i]);
    } else if (arg.startsWith('--mode=')) {
      mode = normalizeMode(arg.slice('--mode='.length));
    } else if (arg === '--spa') {
      mode = 'spa';
    } else if (arg === '--fullstack') {
      mode = 'fullstack';
    } else if ((arg === '--template' || arg === '-t') && argv[i + 1]) {
      template = argv[++i]!;
    } else if (arg.startsWith('--template=')) {
      template = arg.slice('--template='.length);
    } else if (arg === '--scope' && argv[i + 1]) {
      scope = argv[++i]!.trim();
    } else if (arg.startsWith('--scope=')) {
      scope = arg.slice('--scope='.length).trim();
    } else if (arg === '--tailwind') {
      template = 'tailwind';
    } else if (arg === '--dashboard') {
      template = 'spa-dashboard';
    } else if (arg === '--auth-db') {
      template = 'fullstack-auth-db';
    } else if (arg === '-y' || arg === '--yes') {
      yes = true;
    } else if (arg === '--strict') {
      strict = true;
    } else if (arg === '--tsc') {
      tsc = true;
    } else if (arg === '--check') {
      check = true;
    } else if (arg === '--fix') {
      fix = true;
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    }
  }

  const first = positional[0];
  if (
    first === 'dev' ||
    first === 'build' ||
    first === 'preview' ||
    first === 'check' ||
    first === 'format' ||
    first === 'lint' ||
    first === 'bench' ||
    first === 'create'
  ) {
    command = first;
    positional = positional.slice(1);
  }

  return {
    command,
    target: positional[0] ?? (command === 'create' ? 'sea-app' : '.'),
    port,
    host,
    open,
    outDir,
    adapter,
    mode,
    template,
    scope,
    yes,
    strict,
    tsc,
    check,
    fix,
  };
}

function createTerminalPrompt(): (question: string) => Promise<string> {
  return async (question: string) => {
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      return await rl.question(question);
    } finally {
      rl.close();
    }
  };
}

async function resolveInteractiveCreateOptions(
  args: ParsedCliArgs,
  promptFn: (question: string) => Promise<string>,
  log: (msg: string) => void
): Promise<{ mode: SeaArchitectureMode; template: StarterTemplateId }> {
  let selectedMode = args.mode;
  if (!selectedMode) {
    log(
      [
        'Choose Sea architecture mode:',
        '  1) SPA       — Ultra-light browser app (~1.98 KB gzip) with reactive signals',
        '  2) Fullstack — SSR, src/pages/ routing, .server.ts loaders & edge adapters',
      ].join('\n')
    );
    const modeAnswer = (await promptFn('Mode [1-2] (default: 1): ')).trim().toLowerCase();
    selectedMode =
      modeAnswer === '2' || modeAnswer === 'fullstack' || modeAnswer === 'kit' || modeAnswer === 'ssr'
        ? 'fullstack'
        : 'spa';
  }

  const variants = STARTER_TEMPLATES.filter((item) => item.mode === selectedMode);
  log(
    [
      `Choose ${selectedMode === 'fullstack' ? 'Fullstack' : 'SPA'} starter template:`,
      ...variants.map((item, idx) => `  ${idx + 1}) ${item.label} (${item.id}) — ${item.description}`),
    ].join('\n')
  );

  const tplAnswer = (
    await promptFn(`Template [1-${variants.length}] (default: 1): `)
  ).trim();
  if (!tplAnswer) {
    return { mode: selectedMode, template: variants[0]!.id };
  }

  const numeric = Number(tplAnswer);
  if (Number.isInteger(numeric) && numeric >= 1 && numeric <= variants.length) {
    return { mode: selectedMode, template: variants[numeric - 1]!.id };
  }

  return {
    mode: selectedMode,
    template: resolveTemplateId(tplAnswer, selectedMode),
  };
}

export async function runCli(argv: string[], io: CliIo = {}): Promise<number> {
  const log = io.log ?? console.log;
  const error = io.error ?? console.error;
  const args = parseCliArgs(argv);

  if (args.command === 'help') {
    log(HELP_TEXT);
    return 0;
  }

  if (args.command === 'version') {
    log('0.1.1');
    return 0;
  }

  if (args.command === 'create') {
    const promptFn =
      io.prompt ??
      (process.stdin.isTTY && process.stdout.isTTY ? createTerminalPrompt() : undefined);

    let mode = args.mode;
    let template = args.template;

    try {
      if (!args.yes && !template && promptFn) {
        const picked = await resolveInteractiveCreateOptions(args, promptFn, log);
        mode = picked.mode;
        template = picked.template;
      }

      const result = scaffoldProjectDetailed(args.target, {
        mode,
        template,
        scope: args.scope,
      });

      log(
        `Created ${result.mode} Sea project (${result.templateId}) in ${result.targetDir} (${result.files.length} files, scope: ${result.scope}).`
      );
      log(
        [
          'Next steps:',
          `  cd ${args.target}`,
          '  npm install',
          ...(result.templateId === 'fullstack-auth-db'
            ? ['  cp .env.example .env', '  npm run auth:schema && npm run db:generate && npm run db:migrate']
            : []),
          '  npm run dev',
        ].join('\n')
      );
      return 0;
    } catch (err) {
      error(err instanceof Error ? err.message : String(err));
      return 1;
    }
  }

  if (args.command === 'bench') {
    log(`Running Sea performance benchmarks (${args.target})...`);
    return 0;
  }

  if (args.command === 'check') {
    const report = checkProject(args.target, {
      strict: args.strict,
      tsc: args.tsc,
    });
    for (const msg of report.formatted) {
      error(msg);
    }
    if (!report.tscOk && report.tscOutput) {
      error(report.tscOutput);
    }
    if (report.errors > 0 || !report.tscOk) {
      error(
        `Sea check failed: ${report.errors} error(s), ${report.warnings} warning(s) across ${report.filesChecked} .sea file(s).`
      );
      return 1;
    }
    log(
      `Sea check passed: ${report.filesChecked} .sea file(s), ${report.warnings} warning(s).`
    );
    return 0;
  }

  if (args.command === 'format') {
    const report = await formatProject(args.target, { check: args.check });
    for (const err of report.errors) {
      error(`${err.file}: ${err.message}`);
    }
    if (report.errors.length > 0) {
      error(`Sea format failed with ${report.errors.length} syntax error(s).`);
      return 1;
    }
    if (args.check) {
      if (report.changedFiles.length > 0) {
        for (const file of report.changedFiles) {
          error(`Unformatted: ${file}`);
        }
        error(
          `Sea format check failed: ${report.changedFiles.length} of ${report.filesChecked} .sea file(s) need formatting.`
        );
        return 1;
      }
      log(`All ${report.filesChecked} .sea file(s) are properly formatted.`);
      return 0;
    }
    log(
      `Formatted ${report.formattedFiles.length} of ${report.filesChecked} .sea file(s).`
    );
    return 0;
  }

  if (args.command === 'lint') {
    if (args.fix) {
      const preFormat = await formatProject(args.target, { check: false });
      for (const file of preFormat.formattedFiles) {
        log(`Fixed formatting: ${file}`);
      }
    }

    const checkReport = checkProject(args.target, {
      strict: args.strict,
      tsc: args.tsc,
    });
    for (const msg of checkReport.formatted) {
      error(msg);
    }
    if (!checkReport.tscOk && checkReport.tscOutput) {
      error(checkReport.tscOutput);
    }

    const formatReport = await formatProject(args.target, { check: true });
    for (const err of formatReport.errors) {
      error(`${err.file}: ${err.message}`);
    }
    for (const file of formatReport.changedFiles) {
      error(`Formatting issue in ${file} (run \`sea format\` to fix).`);
    }

    const hasFailures =
      checkReport.errors > 0 ||
      !checkReport.tscOk ||
      formatReport.errors.length > 0 ||
      formatReport.changedFiles.length > 0;

    if (hasFailures) {
      error(
        `Sea lint failed across ${checkReport.filesChecked} .sea file(s): ${checkReport.errors} compiler error(s), ${formatReport.changedFiles.length} formatting issue(s).`
      );
      return 1;
    }

    log(
      `Sea lint passed: ${checkReport.filesChecked} .sea file(s), ${checkReport.warnings} warning(s), 0 formatting issues.`
    );
    return 0;
  }

  const root = path.resolve(args.target);

  if (args.command === 'dev') {
    const server = await createServer({
      root,
      plugins: [sea()],
      server: {
        port: args.port,
        host: args.host,
        open: args.open,
      },
    });
    await server.listen();
    server.printUrls();
    return 0;
  }

  if (args.command === 'build') {
    if (args.adapter || isFullstackProject(root)) {
      await buildFullstackProject({
        root,
        outDir: args.outDir,
        adapter: args.adapter,
        log,
      });
      return 0;
    }

    await viteBuild({
      root,
      plugins: [sea()],
      build: {
        outDir: args.outDir,
      },
    });
    return 0;
  }

  if (args.command === 'preview') {
    const previewServer = await vitePreview({
      root,
      plugins: [sea()],
      preview: {
        port: args.port,
        host: args.host,
        open: args.open,
      },
    });
    previewServer.printUrls();
    return 0;
  }

  return 0;
}
