import { createSeaLanguageServer } from './server';

const args = process.argv.slice(2);

if (args.includes('--version') || args.includes('-v')) {
  console.log('sea-language-server v0.1.1');
  process.exit(0);
}

if (args.includes('--help') || args.includes('-h')) {
  console.log(`Sea Language Server (LSP)

Usage:
  sea-language-server [options]
  sea-lsp [options]

Options:
  --stdio        Use stdio for JSON-RPC communication (default)
  -v, --version  Show version number
  -h, --help     Show this help message

For integration with VS Code, Neovim (nvim-lspconfig), Helix, or Zed:
  Configure 'sea-language-server --stdio' as the language server executable
  for the 'sea' filetype.
`);
  process.exit(0);
}

// Start stdio LSP server
const server = createSeaLanguageServer();
server.listen(process.stdin, process.stdout);

// Handle termination signals
process.on('SIGINT', () => {
  process.exit(0);
});

process.on('SIGTERM', () => {
  process.exit(0);
});
