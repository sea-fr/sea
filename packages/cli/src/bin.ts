import path from 'node:path';
import { runCli, runSeaCheckCli } from './index';

const invoker = path.basename(process.argv[1] || '').toLowerCase();
const isSeaCheckBin = invoker === 'sea-check' || invoker.startsWith('sea-check.');
const runner = isSeaCheckBin ? runSeaCheckCli : runCli;

runner(process.argv.slice(2))
  .then((code) => {
    if (code !== 0) {
      process.exitCode = code;
    }
  })
  .catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
