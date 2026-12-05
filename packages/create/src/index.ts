import {
  DEFAULT_PUBLIC_SCOPE,
  normalizePackageScope,
  runCli,
  type CliIo,
} from '@sea/cli';

export { DEFAULT_PUBLIC_SCOPE };

export interface RunCreateOptions {
  readonly defaultScope?: string;
}

export function prepareCreateArgv(
  argv: string[],
  defaultScope = process.env.SEA_PACKAGE_SCOPE || DEFAULT_PUBLIC_SCOPE
): string[] {
  const cleaned = argv[0] === 'create' ? argv.slice(1) : [...argv];
  if (
    cleaned.includes('--help') ||
    cleaned.includes('-h') ||
    cleaned.includes('--version') ||
    cleaned.includes('-v')
  ) {
    return cleaned;
  }

  const hasScope = cleaned.some((arg) => arg === '--scope' || arg.startsWith('--scope='));
  if (!hasScope) {
    const resolvedScope = normalizePackageScope(defaultScope) ?? DEFAULT_PUBLIC_SCOPE;
    cleaned.push('--scope', resolvedScope);
  }
  return cleaned;
}

export async function runCreateCli(
  argv: string[],
  io: CliIo = {},
  options: RunCreateOptions = {}
): Promise<number> {
  const forwardArgs = prepareCreateArgv(
    argv,
    options.defaultScope ?? process.env.SEA_PACKAGE_SCOPE ?? DEFAULT_PUBLIC_SCOPE
  );
  if (
    forwardArgs.includes('--help') ||
    forwardArgs.includes('-h') ||
    forwardArgs.includes('--version') ||
    forwardArgs.includes('-v')
  ) {
    return runCli(forwardArgs, io);
  }
  return runCli(['create', ...forwardArgs], io);
}
