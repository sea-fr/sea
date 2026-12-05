import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  type ComponentPropSite,
  type ComponentPropSpan,
  generateTypecheckModule,
  LineMap,
  parseSfc,
  type TypecheckModule,
} from '@sea/compiler';
import {
  type CompletionItem,
  CompletionItemKind,
  type Diagnostic,
  DiagnosticSeverity,
  type Hover,
  InsertTextFormat,
  type Location,
  type Position,
  type Range,
} from './types';

interface Ts7Diagnostic {
  fileName?: string;
  pos: number;
  end: number;
  code: number;
  category: number;
  text: string;
}

interface Ts7Snapshot {
  getProject(configFileName: string): any;
  getProjects(): readonly any[];
  dispose(): void;
}

interface Ts7Api {
  updateSnapshot(params?: any): Ts7Snapshot;
  close(): void;
}

const TS_SYMBOL_FLAG_OPTIONAL = 16777216;
const TS_SYMBOL_FLAG_ALIAS = 2097152;
const TS_SYMBOL_FLAG_FUNCTION = 16;

export function uriToFsPath(uri: string): string {
  if (uri.startsWith('file://')) {
    try {
      return fileURLToPath(uri);
    } catch {
      return uri.replace(/^file:\/\//, '');
    }
  }
  return uri;
}

export function fsPathToUri(filePath: string): string {
  try {
    return pathToFileURL(filePath).toString();
  } catch {
    return `file://${filePath}`;
  }
}

interface SeaVirtualDocEntry {
  uri: string;
  seaPath: string;
  tsPath: string;
  dtsPath: string;
  source: string;
  version: number;
  lang: 'ts' | 'js';
  module: TypecheckModule;
  lineMap: LineMap;
}

interface DiskSeaCacheEntry {
  mtimeMs: number;
  seaPath: string;
  source: string;
  module: TypecheckModule;
}

interface ComponentTagContext {
  kind: 'tag' | 'prop-name' | 'attr-space' | 'unclosed-attr-space';
  tagName: string;
  site?: ComponentPropSite;
  propSpan?: ComponentPropSpan;
  existingPropNames?: Set<string>;
}

function tryRequireModule(specifier: string, workspaceRoot?: string): any | null {
  const candidates: string[] = [];
  if (workspaceRoot) {
    candidates.push(path.join(workspaceRoot, 'package.json'));
  }
  if (typeof __filename !== 'undefined') {
    candidates.push(__filename);
  }
  candidates.push(path.join(process.cwd(), 'package.json'));

  for (const candidate of candidates) {
    try {
      const req = createRequire(candidate);
      return req(specifier);
    } catch {
      // Try next resolution anchor
    }
  }
  return null;
}

function mapTs7CompletionKind(kind?: number): CompletionItemKind {
  switch (kind) {
    case 1:
      return CompletionItemKind.Text;
    case 2:
      return CompletionItemKind.Method;
    case 3:
      return CompletionItemKind.Function;
    case 4:
      return CompletionItemKind.Constructor;
    case 5:
      return CompletionItemKind.Field;
    case 6:
      return CompletionItemKind.Variable;
    case 7:
      return CompletionItemKind.Class;
    case 8:
      return CompletionItemKind.Interface;
    case 9:
      return CompletionItemKind.Module;
    case 10:
      return CompletionItemKind.Property;
    case 12:
      return CompletionItemKind.Value;
    case 13:
      return CompletionItemKind.Enum;
    case 14:
      return CompletionItemKind.Keyword;
    case 20:
      return CompletionItemKind.EnumMember;
    case 21:
      return CompletionItemKind.Constant;
    default:
      return CompletionItemKind.Property;
  }
}

function isIgnorableJsImplicitAny(code: number): boolean {
  return code === 7006 || code === 7031 || code === 7019 || code === 7034;
}

function offsetSpanToLspRange(lineMap: LineMap, startOffset: number, endOffset: number): Range {
  const s = lineMap.positionAt(Math.max(0, startOffset));
  const e = lineMap.positionAt(Math.max(startOffset, endOffset));
  return {
    start: { line: Math.max(0, s.line - 1), character: Math.max(0, s.column - 1) },
    end: { line: Math.max(0, e.line - 1), character: Math.max(0, e.column - 1) },
  };
}

function getIdentifierRangeAt(
  source: string,
  lineMap: LineMap,
  offset: number
): { word: string; start: number; end: number; range: Range } | null {
  let start = offset;
  while (start > 0 && /[\w$]/.test(source[start - 1] ?? '')) start--;
  let end = offset;
  while (end < source.length && /[\w$]/.test(source[end] ?? '')) end++;
  if (end <= start) return null;
  const word = source.slice(start, end);
  return {
    word,
    start,
    end,
    range: offsetSpanToLspRange(lineMap, start, end),
  };
}

function isInternalVirtualSymbol(name: string): boolean {
  return (
    name.startsWith('__sea_') ||
    name === '__SeaProps' ||
    name === '__SeaComponent' ||
    name === '_props' ||
    name === '__props' ||
    name === '_slots'
  );
}

export class SeaTypeScriptBridge {
  private docsByUri = new Map<string, SeaVirtualDocEntry>();
  private docsByTsPath = new Map<string, SeaVirtualDocEntry>();
  private docsByDtsPath = new Map<string, SeaVirtualDocEntry>();
  private diskSeaCache = new Map<string, DiskSeaCacheEntry>();
  private diskTextCache = new Map<string, { mtimeMs: number; lineMap: LineMap }>();

  // TS 7 (tsgo sync API)
  private ts7Api: Ts7Api | null = null;
  private ts7Snapshot: Ts7Snapshot | null = null;
  private ts7Unavailable = false;
  private virtualTsconfigPath: string;
  private tsconfigContent = '';
  private dirtyFiles = new Set<string>();
  private snapshotDirty = false;

  // TS 5 fallback (only used if a consumer explicitly bundles TS 5)
  private ts5: any = null;
  private ts5Service: any = null;
  private ts5Versions = new Map<string, number>();

  constructor(private readonly workspaceRoot: string = process.cwd()) {
    this.virtualTsconfigPath = path.join(this.workspaceRoot, '__sea_virtual_tsconfig__.json');
  }

  public syncDocument(uri: string, source: string, version: number): SeaVirtualDocEntry {
    const seaPath = path.normalize(uriToFsPath(uri));
    const tsPath = `${seaPath}.ts`;
    const dtsPath = seaPath.endsWith('.sea')
      ? `${seaPath.slice(0, -4)}.d.sea.ts`
      : `${seaPath}.d.sea.ts`;

    const existing = this.docsByUri.get(uri);
    if (existing && existing.source === source && existing.version === version) {
      return existing;
    }

    const sfc = parseSfc(source, seaPath);
    const mod = generateTypecheckModule(source, seaPath);
    const entry: SeaVirtualDocEntry = {
      uri,
      seaPath,
      tsPath,
      dtsPath,
      source,
      version,
      lang: sfc.script?.lang ?? 'js',
      module: mod,
      lineMap: new LineMap(source),
    };

    this.docsByUri.set(uri, entry);
    this.docsByTsPath.set(tsPath, entry);
    this.docsByDtsPath.set(dtsPath, entry);

    this.dirtyFiles.add(tsPath);
    this.dirtyFiles.add(dtsPath);
    this.ts5Versions.set(tsPath, (this.ts5Versions.get(tsPath) ?? 0) + 1);
    this.ts5Versions.set(dtsPath, (this.ts5Versions.get(dtsPath) ?? 0) + 1);

    this.refreshVirtualTsconfig();
    this.snapshotDirty = true;
    return entry;
  }

  public removeDocument(uri: string): void {
    const existing = this.docsByUri.get(uri);
    if (!existing) return;
    this.docsByUri.delete(uri);
    this.docsByTsPath.delete(existing.tsPath);
    this.docsByDtsPath.delete(existing.dtsPath);
    this.dirtyFiles.add(existing.tsPath);
    this.dirtyFiles.add(existing.dtsPath);
    this.refreshVirtualTsconfig();
    this.snapshotDirty = true;
  }

  public getEntry(uri: string): SeaVirtualDocEntry | undefined {
    return this.docsByUri.get(uri);
  }

  public dispose(): void {
    if (this.ts7Snapshot) {
      try {
        this.ts7Snapshot.dispose();
      } catch {
        // ignore
      }
      this.ts7Snapshot = null;
    }
    if (this.ts7Api) {
      try {
        this.ts7Api.close();
      } catch {
        // ignore
      }
      this.ts7Api = null;
    }
    if (this.ts5Service && typeof this.ts5Service.dispose === 'function') {
      try {
        this.ts5Service.dispose();
      } catch {
        // ignore
      }
      this.ts5Service = null;
    }
    this.snapshotDirty = true;
  }

  private refreshVirtualTsconfig(): void {
    const rootFiles = [
      ...Array.from(this.docsByTsPath.keys()),
      ...Array.from(this.docsByDtsPath.keys()),
    ];

    let compilerPaths: Record<string, string[]> | undefined;
    let baseUrl: string | undefined;
    try {
      const realTsconfigPath = path.join(this.workspaceRoot, 'tsconfig.json');
      if (fs.existsSync(realTsconfigPath)) {
        const parsed = JSON.parse(fs.readFileSync(realTsconfigPath, 'utf8'));
        if (parsed?.compilerOptions?.paths) {
          compilerPaths = parsed.compilerOptions.paths;
          baseUrl = parsed.compilerOptions.baseUrl ?? '.';
        }
      }
    } catch {
      // ignore invalid user tsconfig
    }

    const tsconfigObj: Record<string, any> = {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        strict: true,
        allowArbitraryExtensions: true,
        skipLibCheck: true,
        noEmit: true,
        noUnusedLocals: false,
        noUnusedParameters: false,
        ...(baseUrl ? { baseUrl } : {}),
        ...(compilerPaths ? { paths: compilerPaths } : {}),
      },
      files: rootFiles,
      include: [],
    };

    const nextText = JSON.stringify(tsconfigObj, null, 2);
    if (nextText !== this.tsconfigContent) {
      this.tsconfigContent = nextText;
      this.dirtyFiles.add(this.virtualTsconfigPath);
      this.snapshotDirty = true;
    }
  }

  private resolveDiskSiblingModule(
    dtsPath: string
  ): { uri: string; seaPath: string; module: TypecheckModule } | undefined {
    const norm = path.normalize(dtsPath);
    const openEntry = this.docsByDtsPath.get(norm);
    if (openEntry) {
      return { uri: openEntry.uri, seaPath: openEntry.seaPath, module: openEntry.module };
    }
    if (!norm.endsWith('.d.sea.ts')) return undefined;
    const seaCandidate = `${norm.slice(0, -9)}.sea`;
    try {
      if (!fs.existsSync(seaCandidate)) return undefined;
      const stat = fs.statSync(seaCandidate);
      const cached = this.diskSeaCache.get(norm);
      if (cached && cached.mtimeMs === stat.mtimeMs) {
        return {
          uri: fsPathToUri(cached.seaPath),
          seaPath: cached.seaPath,
          module: cached.module,
        };
      }
      const raw = fs.readFileSync(seaCandidate, 'utf8');
      const mod = generateTypecheckModule(raw, seaCandidate);
      this.diskSeaCache.set(norm, {
        mtimeMs: stat.mtimeMs,
        seaPath: seaCandidate,
        source: raw,
        module: mod,
      });
      return {
        uri: fsPathToUri(seaCandidate),
        seaPath: seaCandidate,
        module: mod,
      };
    } catch {
      return undefined;
    }
  }

  private resolveDiskSiblingDts(dtsPath: string): string | undefined {
    return this.resolveDiskSiblingModule(dtsPath)?.module.dtsCode;
  }

  private isVirtualDirectory(dirName: string): boolean {
    const normDir = path.normalize(dirName);
    if (normDir === path.normalize(this.workspaceRoot)) return true;
    const prefix = normDir.endsWith(path.sep) ? normDir : `${normDir}${path.sep}`;
    for (const tsPath of this.docsByTsPath.keys()) {
      if (tsPath.startsWith(prefix) || path.dirname(tsPath) === normDir) return true;
    }
    return false;
  }

  private getVirtualReadFile(fileName: string): string | undefined {
    const norm = path.normalize(fileName);
    if (norm === path.normalize(this.virtualTsconfigPath)) {
      return this.tsconfigContent;
    }
    const tsEntry = this.docsByTsPath.get(norm);
    if (tsEntry) return tsEntry.module.code;
    const dtsEntry = this.docsByDtsPath.get(norm);
    if (dtsEntry) return dtsEntry.module.dtsCode;
    const siblingDts = this.resolveDiskSiblingDts(norm);
    if (siblingDts !== undefined) return siblingDts;
    return undefined;
  }

  private getVirtualAccessibleEntries(directoryName: string) {
    const normDir = path.normalize(directoryName);
    const virtualFiles = new Set<string>();
    const virtualDirs = new Set<string>();

    if (normDir === path.normalize(this.workspaceRoot)) {
      virtualFiles.add(path.basename(this.virtualTsconfigPath));
    }

    for (const p of [...this.docsByTsPath.keys(), ...this.docsByDtsPath.keys()]) {
      const parent = path.dirname(p);
      if (parent === normDir) {
        virtualFiles.add(path.basename(p));
      } else if (parent.startsWith(normDir + path.sep)) {
        const rel = parent.slice(normDir.length + 1).split(path.sep)[0];
        if (rel) virtualDirs.add(rel);
      }
    }

    let diskExists = false;
    try {
      diskExists = fs.existsSync(normDir) && fs.statSync(normDir).isDirectory();
    } catch {
      diskExists = false;
    }

    if (!diskExists && virtualFiles.size === 0 && virtualDirs.size === 0) {
      return undefined;
    }

    if (diskExists) {
      try {
        const entries = fs.readdirSync(normDir, { withFileTypes: true });
        for (const e of entries) {
          if (e.isDirectory()) virtualDirs.add(e.name);
          else if (e.isFile()) {
            virtualFiles.add(e.name);
            if (e.name.endsWith('.sea')) {
              virtualFiles.add(`${e.name.slice(0, -4)}.d.sea.ts`);
            }
          }
        }
      } catch {
        // ignore
      }
    }

    return {
      files: Array.from(virtualFiles),
      directories: Array.from(virtualDirs),
    };
  }

  private ensureTs7Snapshot(): { snap: Ts7Snapshot; project: any } | null {
    if (this.ts7Unavailable) return null;
    if (this.docsByUri.size === 0) return null;

    if (!this.ts7Api) {
      try {
        const mod = tryRequireModule('typescript/unstable/sync', this.workspaceRoot);
        if (!mod || typeof mod.API !== 'function') {
          this.ts7Unavailable = true;
          return null;
        }
        this.ts7Api = new mod.API({
          cwd: this.workspaceRoot,
          fs: {
            readFile: (f: string) => this.getVirtualReadFile(f),
            fileExists: (f: string) => {
              const v = this.getVirtualReadFile(f);
              return v !== undefined ? true : undefined;
            },
            directoryExists: (d: string) => (this.isVirtualDirectory(d) ? true : undefined),
            getAccessibleEntries: (d: string) => this.getVirtualAccessibleEntries(d),
          },
        });
      } catch {
        this.ts7Unavailable = true;
        return null;
      }
    }

    if (!this.ts7Snapshot || this.snapshotDirty) {
      const changed = Array.from(this.dirtyFiles);
      this.dirtyFiles.clear();

      if (this.ts7Snapshot) {
        try {
          this.ts7Snapshot.dispose();
        } catch {
          // ignore
        }
        this.ts7Snapshot = null;
      }

      const params: Record<string, any> = {
        openProject: this.virtualTsconfigPath,
      };
      if (changed.length > 0) {
        params.fileChanges = { changed };
      }

      this.ts7Snapshot = this.ts7Api!.updateSnapshot(params);
      this.snapshotDirty = false;
    }

    const project =
      this.ts7Snapshot.getProject(this.virtualTsconfigPath) ?? this.ts7Snapshot.getProjects()[0];
    if (!project) return null;
    return { snap: this.ts7Snapshot, project };
  }

  private ensureTs5Service(): any | null {
    if (this.ts5Service) return this.ts5Service;
    try {
      const ts = tryRequireModule('typescript', this.workspaceRoot);
      if (!ts || typeof ts.createLanguageService !== 'function') {
        return null;
      }
      this.ts5 = ts;
      const host = {
        getScriptFileNames: () => [
          ...Array.from(this.docsByTsPath.keys()),
          ...Array.from(this.docsByDtsPath.keys()),
        ],
        getScriptVersion: (fileName: string) =>
          String(this.ts5Versions.get(path.normalize(fileName)) ?? 0),
        getScriptSnapshot: (fileName: string) => {
          const virtual = this.getVirtualReadFile(fileName);
          if (virtual !== undefined) {
            return ts.ScriptSnapshot.fromString(virtual);
          }
          if (fs.existsSync(fileName)) {
            return ts.ScriptSnapshot.fromString(fs.readFileSync(fileName, 'utf8'));
          }
          return undefined;
        },
        getCurrentDirectory: () => this.workspaceRoot,
        getCompilationSettings: () => ({
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.ESNext,
          moduleResolution: ts.ModuleResolutionKind.Bundler,
          strict: true,
          allowArbitraryExtensions: true,
          skipLibCheck: true,
          noEmit: true,
        }),
        getDefaultLibFileName: (options: any) => ts.getDefaultLibFilePath(options),
        fileExists: (f: string) =>
          this.getVirtualReadFile(f) !== undefined || ts.sys.fileExists(f),
        readFile: (f: string) => this.getVirtualReadFile(f) ?? ts.sys.readFile(f),
        readDirectory: ts.sys.readDirectory,
        directoryExists: (d: string) =>
          this.isVirtualDirectory(d) || ts.sys.directoryExists(d),
        getDirectories: ts.sys.getDirectories,
      };
      this.ts5Service = ts.createLanguageService(host, ts.createDocumentRegistry());
      return this.ts5Service;
    } catch {
      return null;
    }
  }

  public getDiagnostics(uri: string): Diagnostic[] {
    const entry = this.docsByUri.get(uri);
    if (!entry) return [];

    const ts7 = this.ensureTs7Snapshot();
    if (ts7) {
      try {
        const syntactic: Ts7Diagnostic[] =
          ts7.project.program.getSyntacticDiagnostics(entry.tsPath) ?? [];
        const semantic: Ts7Diagnostic[] =
          ts7.project.program.getSemanticDiagnostics(entry.tsPath) ?? [];
        return this.mapDiagnostics(entry, [...syntactic, ...semantic], (d) => ({
          start: d.pos,
          end: d.end,
          code: d.code,
          category: d.category,
          message: d.text,
        }));
      } catch {
        // Fallback if snapshot query fails
      }
    }

    const ts5Service = this.ensureTs5Service();
    if (ts5Service && this.ts5) {
      try {
        const syntactic = ts5Service.getSyntacticDiagnostics(entry.tsPath) ?? [];
        const semantic = ts5Service.getSemanticDiagnostics(entry.tsPath) ?? [];
        return this.mapDiagnostics(entry, [...syntactic, ...semantic], (d: any) => ({
          start: d.start ?? 0,
          end: (d.start ?? 0) + (d.length ?? 1),
          code: d.code,
          category: d.category,
          message: this.ts5.flattenDiagnosticMessageText(d.messageText, '\n'),
        }));
      } catch {
        // ignore
      }
    }

    return [];
  }

  private mapDiagnostics<T>(
    entry: SeaVirtualDocEntry,
    rawDiagnostics: T[],
    extract: (d: T) => { start: number; end: number; code: number; category: number; message: string }
  ): Diagnostic[] {
    const mapped: Diagnostic[] = [];
    const seen = new Set<string>();

    for (const raw of rawDiagnostics) {
      const d = extract(raw);
      if (d.start == null || d.end == null) continue;

      const sourceSpan = entry.module.mapToSourceSpan(d.start, d.end);
      if (!sourceSpan) continue;

      if (
        entry.lang !== 'ts' &&
        sourceSpan.kind === 'script' &&
        isIgnorableJsImplicitAny(d.code)
      ) {
        continue;
      }

      const startLine = Math.max(0, sourceSpan.start.line - 1);
      const startChar = Math.max(0, sourceSpan.start.column - 1);
      const endLine = Math.max(0, sourceSpan.end.line - 1);
      const endChar = Math.max(
        startLine === endLine ? startChar + 1 : 0,
        sourceSpan.end.column - 1
      );

      const dedupKey = `${startLine}:${startChar}:${endLine}:${endChar}:${d.code}:${d.message}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const severity =
        d.category === 1
          ? DiagnosticSeverity.Error
          : d.category === 0
            ? DiagnosticSeverity.Warning
            : DiagnosticSeverity.Information;

      mapped.push({
        range: {
          start: { line: startLine, character: startChar },
          end: { line: endLine, character: endChar },
        },
        severity,
        code: `TS${d.code}`,
        source: 'sea-ts',
        message: d.message,
      });
    }

    return mapped;
  }

  public isOnComponentProp(uri: string, position: Position): boolean {
    const entry = this.docsByUri.get(uri);
    if (!entry) return false;
    const sourceOffset = this.positionToOffset(entry.source, position);
    const ctx = this.findComponentContext(entry, sourceOffset);
    return ctx?.kind === 'prop-name';
  }

  private findComponentContext(
    entry: SeaVirtualDocEntry,
    sourceOffset: number
  ): ComponentTagContext | null {
    for (const site of entry.module.componentSites) {
      if (sourceOffset >= site.tagNameStart && sourceOffset <= site.tagNameEnd) {
        return { kind: 'tag', tagName: site.tagName, site };
      }

      if (sourceOffset > site.tagNameEnd && sourceOffset <= site.openTagEnd) {
        for (const ps of site.propSpans) {
          if (sourceOffset >= ps.start && sourceOffset <= ps.end) {
            return {
              kind: 'prop-name',
              tagName: site.tagName,
              site,
              propSpan: ps,
            };
          }
        }

        // Verify cursor is NOT inside a `{...}` or quoted prop value
        let quote: string | null = null;
        let braceDepth = 0;
        for (let i = site.tagNameEnd; i < sourceOffset; i++) {
          const ch = entry.source[i]!;
          if (quote) {
            if (ch === '\\') {
              i++;
              continue;
            }
            if (ch === quote) quote = null;
            continue;
          }
          if (braceDepth === 0 && (ch === '"' || ch === "'")) {
            quote = ch;
            continue;
          }
          if (ch === '{') braceDepth++;
          else if (ch === '}' && braceDepth > 0) braceDepth--;
        }

        if (braceDepth === 0 && !quote) {
          return {
            kind: 'attr-space',
            tagName: site.tagName,
            site,
            existingPropNames: new Set(site.existingPropNames),
          };
        }
      }
    }

    // Also handle unclosed `<Badge ...` opening tags while user is still typing
    const templateOpenIdx = entry.source.lastIndexOf('<template', sourceOffset);
    const templateCloseIdx = entry.source.lastIndexOf('</template', sourceOffset);
    if (templateOpenIdx !== -1 && templateOpenIdx > templateCloseIdx) {
      const beforeCursor = entry.source.slice(templateOpenIdx, sourceOffset);
      const lastLt = beforeCursor.lastIndexOf('<');
      const lastGt = beforeCursor.lastIndexOf('>');
      if (lastLt > lastGt && !beforeCursor.slice(lastLt).startsWith('</')) {
        const tagSlice = beforeCursor.slice(lastLt + 1);
        const tagMatch = /^([A-Z][\w.]*)\s+([\s\S]*)$/.exec(tagSlice);
        if (tagMatch) {
          const rest = tagMatch[2]!;
          let quote: string | null = null;
          let braceDepth = 0;
          for (let i = 0; i < rest.length; i++) {
            const ch = rest[i]!;
            if (quote) {
              if (ch === '\\') {
                i++;
                continue;
              }
              if (ch === quote) quote = null;
              continue;
            }
            if (braceDepth === 0 && (ch === '"' || ch === "'")) {
              quote = ch;
              continue;
            }
            if (ch === '{') braceDepth++;
            else if (ch === '}' && braceDepth > 0) braceDepth--;
          }
          if (braceDepth === 0 && !quote) {
            const existing = new Set<string>();
            const attrRe = /(?:^|\s)([a-zA-Z_$][\w$-]*)\s*=/g;
            let m: RegExpExecArray | null;
            while ((m = attrRe.exec(rest)) !== null) {
              existing.add(m[1]!);
            }
            return {
              kind: 'unclosed-attr-space',
              tagName: tagMatch[1]!,
              existingPropNames: existing,
            };
          }
        }
      }
    }

    return null;
  }

  private getComponentPropsInfo(
    checker: any,
    tsPath: string,
    tagGenOffset: number
  ): { propsType: any; properties: any[] } | null {
    try {
      const tagType = checker.getTypeAtPosition(tsPath, tagGenOffset);
      if (!tagType) return null;
      const sigs = checker.getSignaturesOfType(tagType, 0);
      if (!sigs || sigs.length === 0) return null;
      const paramType = checker.getParameterType(sigs[0], 0);
      if (!paramType) return null;
      const properties = checker.getPropertiesOfType(paramType) ?? [];
      return { propsType: paramType, properties };
    } catch {
      return null;
    }
  }

  private resolveTagTypeByName(
    ts7: { project: any },
    tsPath: string,
    tagName: string
  ): { propsType: any; properties: any[] } | null {
    const sf = ts7.project.program.getSourceFile(tsPath);
    if (!sf) return null;
    const checker = ts7.project.checker;
    const baseName = tagName.split('.')[0]!;
    let foundOffset: number | null = null;

    sf.forEachChild((node: any) => {
      if (foundOffset !== null) return;
      if (node.importClause) {
        if (node.importClause.name?.text === baseName) {
          foundOffset = node.importClause.name.getStart();
          return;
        }
        const bindings = node.importClause.namedBindings;
        if (bindings?.elements) {
          for (const el of bindings.elements) {
            if (el.name?.text === baseName) {
              foundOffset = el.name.getStart();
              return;
            }
          }
        }
      }
      if (node.declarationList?.declarations) {
        for (const decl of node.declarationList.declarations) {
          if (decl.name?.text === baseName) {
            foundOffset = decl.name.getStart();
            return;
          }
        }
      }
      if (node.name?.text === baseName) {
        foundOffset = node.name.getStart();
      }
    });

    if (foundOffset === null) return null;
    return this.getComponentPropsInfo(checker, tsPath, foundOffset);
  }

  private unwrapAliasSymbol(checker: any, sym: any): any {
    if (!sym) return sym;
    if (sym.flags & TS_SYMBOL_FLAG_ALIAS) {
      try {
        const aliased = checker.getAliasedSymbol(sym);
        if (aliased && !checker.isUnknownSymbol?.(aliased)) {
          if ((aliased.declarations && aliased.declarations.length > 0) || aliased.valueDeclaration) {
            return aliased;
          }
        }
      } catch {
        // keep original symbol
      }
    }
    return sym;
  }

  private isInsideVirtualPreamble(entry: SeaVirtualDocEntry, genOffset: number): boolean {
    const marker = '// @ts-nocheck-primitives-end';
    const markerIdx = entry.module.code.indexOf(marker);
    return markerIdx !== -1 && genOffset < markerIdx + marker.length;
  }

  private remapGeneratedLocation(
    targetFile: string,
    genStart: number,
    genEnd: number
  ): Location | null {
    const norm = path.normalize(targetFile);

    // 1. Virtual `.sea.ts` in open docs
    const tsEntry = this.docsByTsPath.get(norm);
    if (tsEntry) {
      if (this.isInsideVirtualPreamble(tsEntry, genStart)) {
        return null;
      }
      const mapped = tsEntry.module.mapToSourceSpan(genStart, genEnd);
      if (!mapped) return null;
      return {
        uri: tsEntry.uri,
        range: {
          start: { line: Math.max(0, mapped.start.line - 1), character: Math.max(0, mapped.start.column - 1) },
          end: { line: Math.max(0, mapped.end.line - 1), character: Math.max(0, mapped.end.column - 1) },
        },
      };
    }

    // 2. Virtual `.d.sea.ts` (open document OR disk sibling `.sea`)
    const seaMod = this.resolveDiskSiblingModule(norm);
    if (seaMod) {
      const mapped = seaMod.module.mapDtsToSourceSpan(genStart, genEnd);
      if (mapped) {
        return {
          uri: seaMod.uri,
          range: {
            start: {
              line: Math.max(0, mapped.start.line - 1),
              character: Math.max(0, mapped.start.column - 1),
            },
            end: {
              line: Math.max(0, mapped.end.line - 1),
              character: Math.max(0, mapped.end.column - 1),
            },
          },
        };
      }
      return {
        uri: seaMod.uri,
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
      };
    }

    // 3. Real `.ts` / `.tsx` / `.d.ts` / `.js` file on disk
    try {
      if (fs.existsSync(norm) && fs.statSync(norm).isFile()) {
        const stat = fs.statSync(norm);
        let cached = this.diskTextCache.get(norm);
        if (!cached || cached.mtimeMs !== stat.mtimeMs) {
          const text = fs.readFileSync(norm, 'utf8');
          cached = { mtimeMs: stat.mtimeMs, lineMap: new LineMap(text) };
          this.diskTextCache.set(norm, cached);
        }
        return {
          uri: fsPathToUri(norm),
          range: offsetSpanToLspRange(cached.lineMap, genStart, genEnd),
        };
      }
    } catch {
      // ignore fs errors
    }

    return null;
  }

  private getDeclarationRangeFromSymbol(sym: any): { fileName: string; start: number; end: number } | null {
    const declHandle = sym?.valueDeclaration ?? sym?.declarations?.[0];
    if (!declHandle) return null;
    try {
      const resolved = typeof declHandle.resolve === 'function' ? declHandle.resolve() : declHandle;
      const fileName: string | undefined =
        declHandle.path ?? resolved?.getSourceFile?.()?.fileName;
      if (!fileName) return null;

      const targetNode = resolved?.name ?? resolved;
      const start: number | undefined =
        typeof targetNode?.getStart === 'function' ? targetNode.getStart() : targetNode?.pos;
      const end: number | undefined =
        typeof targetNode?.getEnd === 'function' ? targetNode.getEnd() : targetNode?.end;
      if (start == null || end == null) return null;

      return { fileName, start, end };
    } catch {
      return null;
    }
  }

  private resolveModuleSpecifierLocation(
    entry: SeaVirtualDocEntry,
    sourceOffset: number
  ): Location | null {
    const lineInfo = entry.lineMap.positionAt(sourceOffset);
    const lines = entry.source.split('\n');
    const lineText = lines[lineInfo.line - 1] ?? '';
    const col = lineInfo.column - 1;

    const importMatch = /^\s*import\b[\s\S]*?(['"])([^'"]+)\1/.exec(lineText);
    if (!importMatch) return null;
    const spec = importMatch[2]!;
    const specStartCol = lineText.indexOf(spec, lineText.indexOf(importMatch[1]!));
    const specEndCol = specStartCol + spec.length;
    if (col < specStartCol || col > specEndCol) return null;

    if (!spec.startsWith('.')) return null;
    const baseDir = path.dirname(entry.seaPath);
    const resolvedBase = path.resolve(baseDir, spec);

    if (spec.endsWith('.sea')) {
      const targetUri = fsPathToUri(resolvedBase);
      const openDoc = this.docsByUri.get(targetUri);
      if (openDoc) {
        return {
          uri: openDoc.uri,
          range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
        };
      }
      if (fs.existsSync(resolvedBase)) {
        return {
          uri: targetUri,
          range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
        };
      }
    }

    const candidates = [
      resolvedBase,
      `${resolvedBase}.ts`,
      `${resolvedBase}.tsx`,
      `${resolvedBase}.js`,
      `${resolvedBase}.sea`,
      path.join(resolvedBase, 'index.ts'),
      path.join(resolvedBase, 'index.js'),
    ];
    for (const c of candidates) {
      try {
        if (fs.existsSync(c) && fs.statSync(c).isFile()) {
          return {
            uri: fsPathToUri(c),
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
          };
        }
      } catch {
        // ignore
      }
    }
    return null;
  }

  public getDefinition(uri: string, position: Position): Location | null {
    const entry = this.docsByUri.get(uri);
    if (!entry) return null;

    const sourceOffset = this.positionToOffset(entry.source, position);

    // 1. Direct click inside `import ... from './Child.sea'` specifier string
    const moduleLoc = this.resolveModuleSpecifierLocation(entry, sourceOffset);
    if (moduleLoc) return moduleLoc;

    const ts7 = this.ensureTs7Snapshot();
    const ctx = this.findComponentContext(entry, sourceOffset);

    // 2. Click on a component prop attribute name `<Badge count={1} />` -> jump to prop declaration
    if (ts7 && ctx?.kind === 'prop-name' && ctx.site && ctx.propSpan) {
      const propsInfo = this.getComponentPropsInfo(
        ts7.project.checker,
        entry.tsPath,
        ctx.site.tagGenStart
      );
      if (propsInfo) {
        const propSym = ts7.project.checker.getPropertyOfType(
          propsInfo.propsType,
          ctx.propSpan.name
        );
        if (propSym) {
          const decl = this.getDeclarationRangeFromSymbol(propSym);
          if (decl) {
            const loc = this.remapGeneratedLocation(decl.fileName, decl.start, decl.end);
            if (loc) return loc;
          }
        }
      }
    }

    const mapped = entry.module.mapToGeneratedOffset(sourceOffset);
    if (!mapped) return null;

    if (ts7) {
      try {
        const checker = ts7.project.checker;
        let sym = checker.getSymbolAtPosition(entry.tsPath, mapped.offset);
        if (!sym && mapped.offset > 0 && /[\w$]/.test(entry.module.code[mapped.offset - 1] ?? '')) {
          sym = checker.getSymbolAtPosition(entry.tsPath, mapped.offset - 1);
        }
        if (!sym) return null;

        const targetSym = this.unwrapAliasSymbol(checker, sym);
        const decl =
          this.getDeclarationRangeFromSymbol(targetSym) ??
          this.getDeclarationRangeFromSymbol(sym);
        if (!decl) return null;

        const loc = this.remapGeneratedLocation(decl.fileName, decl.start, decl.end);
        if (loc) return loc;
      } catch {
        return null;
      }
    }

    const ts5Service = this.ensureTs5Service();
    if (ts5Service) {
      try {
        const defs = ts5Service.getDefinitionAtPosition(entry.tsPath, mapped.offset);
        const first = defs?.[0];
        if (first?.fileName && first.textSpan) {
          return this.remapGeneratedLocation(
            first.fileName,
            first.textSpan.start,
            first.textSpan.start + first.textSpan.length
          );
        }
      } catch {
        return null;
      }
    }

    return null;
  }

  public getHover(uri: string, position: Position): Hover | null {
    const entry = this.docsByUri.get(uri);
    if (!entry) return null;

    const sourceOffset = this.positionToOffset(entry.source, position);
    const wordInfo = getIdentifierRangeAt(entry.source, entry.lineMap, sourceOffset);
    const ts7 = this.ensureTs7Snapshot();
    const ctx = this.findComponentContext(entry, sourceOffset);

    // Component prop name hover `<Badge count={1} />`
    if (ts7 && ctx?.kind === 'prop-name' && ctx.site && ctx.propSpan) {
      const checker = ts7.project.checker;
      const propsInfo = this.getComponentPropsInfo(checker, entry.tsPath, ctx.site.tagGenStart);
      if (propsInfo) {
        const propSym = checker.getPropertyOfType(propsInfo.propsType, ctx.propSpan.name);
        if (propSym) {
          const isOptional = Boolean(propSym.flags & TS_SYMBOL_FLAG_OPTIONAL);
          const propType = checker.getTypeOfSymbol(propSym);
          const typeStr = propType ? checker.typeToString(propType) : 'any';
          const docComment = propSym.getDocumentationComment?.(checker) ?? '';
          const lines = [
            '```typescript',
            `(property) ${ctx.site.tagName}.${ctx.propSpan.name}${isOptional ? '?' : ''}: ${typeStr}`,
            '```',
          ];
          if (docComment) lines.push('', docComment);
          return {
            contents: { kind: 'markdown', value: lines.join('\n') },
            range: offsetSpanToLspRange(entry.lineMap, ctx.propSpan.start, ctx.propSpan.end),
          };
        }
      }
    }

    const mapped = entry.module.mapToGeneratedOffset(sourceOffset);
    if (!mapped) return null;

    if (ts7) {
      try {
        const checker = ts7.project.checker;
        let queryOffset = mapped.offset;
        let sym = checker.getSymbolAtPosition(entry.tsPath, queryOffset);
        if (!sym && queryOffset > 0 && /[\w$]/.test(entry.module.code[queryOffset - 1] ?? '')) {
          queryOffset = queryOffset - 1;
          sym = checker.getSymbolAtPosition(entry.tsPath, queryOffset);
        }
        const type = checker.getTypeAtPosition(entry.tsPath, queryOffset);
        if (!type && !sym) return null;

        const targetSym = sym ? this.unwrapAliasSymbol(checker, sym) : null;
        const typeStr = type ? checker.typeToString(type) : 'any';

        let display: string;
        if (sym) {
          if (sym.flags & TS_SYMBOL_FLAG_FUNCTION || (ctx?.kind === 'tag' && typeStr.includes('=>'))) {
            display = `function ${sym.name}: ${typeStr}`;
          } else {
            display = `${sym.name}: ${typeStr}`;
          }
        } else {
          display = typeStr;
        }

        const docComment =
          (sym?.getDocumentationComment?.(checker) || targetSym?.getDocumentationComment?.(checker)) ??
          '';

        const lines = ['```typescript', display, '```'];
        if (docComment) lines.push('', docComment);

        return {
          contents: {
            kind: 'markdown',
            value: lines.join('\n'),
          },
          ...(wordInfo ? { range: wordInfo.range } : {}),
        };
      } catch {
        return null;
      }
    }

    const ts5Service = this.ensureTs5Service();
    if (ts5Service && this.ts5) {
      try {
        const info = ts5Service.getQuickInfoAtPosition(entry.tsPath, mapped.offset);
        if (!info) return null;
        const display = this.ts5.displayPartsToString(info.displayParts);
        const docs = this.ts5.displayPartsToString(info.documentation);
        const lines = ['```typescript', display, '```'];
        if (docs) lines.push('', docs);
        return {
          contents: { kind: 'markdown', value: lines.join('\n') },
          ...(wordInfo ? { range: wordInfo.range } : {}),
        };
      } catch {
        return null;
      }
    }

    return null;
  }

  public getImportedComponentTags(uri: string): CompletionItem[] {
    const entry = this.docsByUri.get(uri);
    if (!entry) return [];
    const sfc = parseSfc(entry.source, entry.seaPath);
    if (!sfc.script?.content) return [];

    const items: CompletionItem[] = [];
    const seen = new Set<string>();
    const importRe = /^\s*import\s+([A-Z][\w$]*)\s+from\s+['"]([^'"]+)['"]/gm;
    let m: RegExpExecArray | null;
    while ((m = importRe.exec(sfc.script.content)) !== null) {
      const name = m[1]!;
      const modPath = m[2]!;
      if (seen.has(name)) continue;
      seen.add(name);
      items.push({
        label: `<${name}>`,
        kind: CompletionItemKind.Class,
        detail: `Component from '${modPath}'`,
        insertText: `<${name} $0 />`,
        insertTextFormat: InsertTextFormat.Snippet,
        sortText: `0_${name}`,
      });
    }
    return items;
  }

  private formatComponentPropsCompletions(
    checker: any,
    propsInfo: { properties: any[] },
    existingPropNames?: Set<string>
  ): CompletionItem[] {
    const items: CompletionItem[] = [];
    for (const p of propsInfo.properties) {
      const name: string = p.name;
      if (!name) continue;
      if (existingPropNames?.has(name)) continue;

      const isOptional = Boolean(p.flags & TS_SYMBOL_FLAG_OPTIONAL);
      const propType = checker.getTypeOfSymbol(p);
      const typeStr = propType ? checker.typeToString(propType) : 'any';
      const doc = p.getDocumentationComment?.(checker) ?? '';

      let insertText = `${name}={$1}`;
      if (typeStr === 'string') {
        insertText = `${name}="$1"`;
      } else if (typeStr === 'boolean') {
        insertText = `${name}={\${1:true}}`;
      }

      items.push({
        label: name,
        kind: CompletionItemKind.Property,
        detail: `${isOptional ? '(optional prop)' : '(required prop)'} ${typeStr}`,
        ...(doc ? { documentation: { kind: 'markdown', value: doc } } : {}),
        insertText,
        insertTextFormat: InsertTextFormat.Snippet,
        sortText: `${isOptional ? '1' : '0'}_${name}`,
      });
    }
    return items;
  }

  private findTemplateScopeOffset(entry: SeaVirtualDocEntry, sourceOffset: number): number | null {
    let bestOffset: number | null = null;
    let bestLen = Infinity;
    for (const sc of entry.module.templateScopes) {
      if (sourceOffset >= sc.sourceStart && sourceOffset <= sc.sourceEnd) {
        const len = sc.sourceEnd - sc.sourceStart;
        if (len < bestLen) {
          bestLen = len;
          bestOffset = sc.genInsertOffset;
        }
      }
    }
    if (bestOffset !== null) return bestOffset;

    const sfc = parseSfc(entry.source, entry.seaPath);
    if (sfc.script && sourceOffset >= sfc.script.contentStart && sourceOffset <= sfc.script.contentEnd) {
      // Cursor in `<script>`: map script offset approximately to virtual `.sea.ts` line
      const lineCol = entry.lineMap.positionAt(sourceOffset);
      const scriptLineCol = entry.lineMap.positionAt(sfc.script.contentStart);
      const markerEnd = entry.module.code.indexOf('// @ts-nocheck-primitives-end');
      const baseLineOffset = markerEnd !== -1 ? entry.module.code.indexOf('\n', markerEnd) + 2 : 0;
      const targetRelLine = Math.max(0, lineCol.line - scriptLineCol.line);
      const lines = entry.module.code.slice(baseLineOffset).split('\n');
      let pos = baseLineOffset;
      for (let i = 0; i < targetRelLine && i < lines.length; i++) {
        pos += (lines[i]?.length ?? 0) + 1;
      }
      return pos + Math.min(lineCol.column - 1, lines[targetRelLine]?.length ?? 0);
    }

    return null;
  }

  private collectScopeIdentifierCompletions(
    checker: any,
    sf: any,
    genOffset: number,
    preambleEndOffset: number
  ): CompletionItem[] {
    const items: CompletionItem[] = [];
    const seen = new Set<string>();

    const pushSymbol = (name: string, kind: CompletionItemKind, sym?: any, node?: any) => {
      if (!name || seen.has(name) || isInternalVirtualSymbol(name)) return;
      seen.add(name);
      let typeStr: string | undefined;
      let doc = '';
      try {
        const resolvedSym = sym ?? (node ? checker.getSymbolAtLocation(node) : undefined);
        const targetType = resolvedSym
          ? checker.getTypeOfSymbolAtLocation?.(resolvedSym, node ?? resolvedSym.valueDeclaration) ??
            checker.getTypeOfSymbol(resolvedSym)
          : node
            ? checker.getTypeAtLocation(node)
            : undefined;
        if (targetType) typeStr = checker.typeToString(targetType);
        doc = resolvedSym?.getDocumentationComment?.(checker) ?? '';
      } catch {
        // ignore type resolution failures
      }
      items.push({
        label: name,
        kind,
        ...(typeStr ? { detail: typeStr } : {}),
        ...(doc ? { documentation: { kind: 'markdown', value: doc } } : {}),
      });
    };

    const collectBindingName = (nameNode: any, kind: CompletionItemKind = CompletionItemKind.Variable) => {
      if (!nameNode) return;
      if (nameNode.text) {
        pushSymbol(nameNode.text, kind, undefined, nameNode);
      } else if (nameNode.elements) {
        for (const el of nameNode.elements) {
          collectBindingName(el.name ?? el, kind);
        }
      }
    };

    const visit = (node: any) => {
      if (!node) return;
      const nStart: number = typeof node.pos === 'number' ? node.pos : 0;
      const nEnd: number = typeof node.end === 'number' ? node.end : Number.MAX_SAFE_INTEGER;
      const containsCursor = genOffset >= nStart && genOffset <= nEnd;

      // Skip TypeScript declaration-only subtrees (interface/type alias members aren't runtime identifiers)
      if (node.members) return;

      // Imports visible everywhere in module
      if (node.importClause) {
        if (node.importClause.name?.text) {
          const name = node.importClause.name.text;
          const kind = /^[A-Z]/.test(name) ? CompletionItemKind.Class : CompletionItemKind.Variable;
          pushSymbol(name, kind, undefined, node.importClause.name);
        }
        const bindings = node.importClause.namedBindings;
        if (bindings?.name?.text) {
          pushSymbol(bindings.name.text, CompletionItemKind.Module, undefined, bindings.name);
        } else if (bindings?.elements) {
          for (const el of bindings.elements) {
            if (el.name?.text) {
              pushSymbol(el.name.text, CompletionItemKind.Variable, undefined, el.name);
            }
          }
        }
        return;
      }

      // Skip ambient compiler prelude declarations
      if (nEnd <= preambleEndOffset) return;

      // Function declarations & arrow/function expressions: collect parameters & recurse into body
      if (node.body && node.parameters) {
        if (node.name?.text && !node.declarationList && !isInternalVirtualSymbol(node.name.text)) {
          pushSymbol(node.name.text, CompletionItemKind.Function, undefined, node.name);
        }
        if (containsCursor) {
          for (const p of node.parameters) {
            collectBindingName(p.name, CompletionItemKind.Variable);
          }
          node.body.forEachChild?.((child: any) => visit(child));
        }
        return;
      }

      // ForOfStatement: `for (const [item, idx] of __sea_each(...)) { ... }`
      if (node.initializer?.declarations && node.statement) {
        if (containsCursor) {
          for (const decl of node.initializer.declarations) {
            collectBindingName(decl.name, CompletionItemKind.Variable);
          }
          visit(node.statement);
        }
        return;
      }

      // Variable statements
      if (node.declarationList?.declarations && nStart <= genOffset) {
        for (const decl of node.declarationList.declarations) {
          if (!containsCursor || (decl.end ?? 0) < genOffset) {
            const declKind =
              decl.initializer?.body && decl.initializer?.parameters
                ? CompletionItemKind.Function
                : CompletionItemKind.Variable;
            collectBindingName(decl.name, declKind);
          } else if (containsCursor && decl.initializer) {
            visit(decl.initializer);
          }
        }
        return;
      }

      if (containsCursor && node.forEachChild) {
        node.forEachChild((child: any) => visit(child));
      }
    };

    sf.forEachChild((topChild: any) => visit(topChild));
    return items;
  }

  public getCompletions(uri: string, position: Position): CompletionItem[] {
    const entry = this.docsByUri.get(uri);
    if (!entry) return [];

    const sourceOffset = this.positionToOffset(entry.source, position);
    const ts7 = this.ensureTs7Snapshot();
    const lineText = entry.source.split('\n')[position.line] ?? '';
    const prefix = lineText.slice(0, position.character);

    // 1. Component Prop Completions inside `<Badge ... >` or `<Badge ...`
    const ctx = this.findComponentContext(entry, sourceOffset);
    if (ts7 && (ctx?.kind === 'attr-space' || ctx?.kind === 'unclosed-attr-space')) {
      const checker = ts7.project.checker;
      const propsInfo = ctx.site
        ? this.getComponentPropsInfo(checker, entry.tsPath, ctx.site.tagGenStart)
        : this.resolveTagTypeByName(ts7, entry.tsPath, ctx.tagName);
      if (propsInfo) {
        return this.formatComponentPropsCompletions(checker, propsInfo, ctx.existingPropNames);
      }
    }

    const mapped = entry.module.mapToGeneratedOffset(sourceOffset);

    // 2. Member Dot Completions (`user.` or unclosed `{user.`)
    const isDotAccess = /\.\s*[\w$]*$/.test(prefix);
    if (ts7 && isDotAccess) {
      let dotGenOffset: number | null = mapped?.offset ?? null;
      if (dotGenOffset === null) {
        // Fallback for unclosed `{user.` in template: look up `user`'s properties directly
        const dotMatch = /([a-zA-Z_$][\w$]*)\.\s*[\w$]*$/.exec(prefix);
        if (dotMatch) {
          const scopeOff = this.findTemplateScopeOffset(entry, sourceOffset);
          if (scopeOff !== null) {
            const checker = ts7.project.checker;
            const sf = ts7.project.program.getSourceFile(entry.tsPath);
            if (sf) {
              const scopeItems = this.collectScopeIdentifierCompletions(checker, sf, scopeOff, 0);
              const hit = scopeItems.find((i) => i.label === dotMatch[1]);
              if (hit) {
                // Find the variable declaration node in sf and query properties of its type
                const props = this.getMemberCompletionsForIdentifier(
                  ts7.project,
                  entry.tsPath,
                  dotMatch[1]!,
                  scopeOff
                );
                if (props.length > 0) return props;
              }
            }
          }
        }
      }

      if (dotGenOffset !== null) {
        try {
          const checker = ts7.project.checker;
          const completionInfo = checker.getCompletionsAtPosition(entry.tsPath, dotGenOffset, {
            triggerCharacter: '.',
            includeSymbol: true,
          });
          if (completionInfo?.entries?.length) {
            return completionInfo.entries.slice(0, 60).map((item: any) => {
              let detail = item.detail;
              let documentation: string | undefined;
              if (item.symbol) {
                try {
                  const symType = checker.getTypeOfSymbol(item.symbol);
                  if (symType && !detail) detail = checker.typeToString(symType);
                  const doc = item.symbol.getDocumentationComment?.(checker);
                  if (doc) documentation = doc;
                } catch {
                  // ignore
                }
              }
              return {
                label: item.name,
                kind: mapTs7CompletionKind(item.kind),
                ...(detail ? { detail } : {}),
                ...(documentation
                  ? { documentation: { kind: 'markdown', value: documentation } }
                  : {}),
              };
            });
          }
        } catch {
          // Fall through to scope completions
        }
      }
    }

    // 3. In-Scope Identifier Completions (`{co}`, `{#each ...}`, `<script>`, `{}` empty braces)
    const targetGenOffset =
      mapped?.offset ?? this.findTemplateScopeOffset(entry, sourceOffset);

    if (ts7 && targetGenOffset !== null) {
      const checker = ts7.project.checker;
      const sf = ts7.project.program.getSourceFile(entry.tsPath);
      if (sf) {
        const marker = '// @ts-nocheck-primitives-end';
        const markerIdx = entry.module.code.indexOf(marker);
        const preambleEndOffset = markerIdx !== -1 ? markerIdx + marker.length : 0;
        const scopeItems = this.collectScopeIdentifierCompletions(
          checker,
          sf,
          targetGenOffset,
          preambleEndOffset
        );
        if (scopeItems.length > 0) {
          return scopeItems;
        }
      }
    }

    // 4. TS 5 Fallback if ever loaded
    const ts5Service = this.ensureTs5Service();
    if (ts5Service && mapped) {
      try {
        const completionInfo = ts5Service.getCompletionsAtPosition(
          entry.tsPath,
          mapped.offset,
          undefined
        );
        if (!completionInfo?.entries?.length) return [];
        return completionInfo.entries.slice(0, 60).map((item: any) => ({
          label: item.name,
          kind: CompletionItemKind.Property,
        }));
      } catch {
        return [];
      }
    }

    return [];
  }

  private getMemberCompletionsForIdentifier(
    project: any,
    tsPath: string,
    ident: string,
    scopeOffset: number
  ): CompletionItem[] {
    const checker = project.checker;
    const sf = project.program.getSourceFile(tsPath);
    if (!sf) return [];

    let bestNode: any = null;
    const scan = (node: any) => {
      if (!node || node.members) return;
      if (node.name?.text === ident && (typeof node.pos !== 'number' || node.pos <= scopeOffset)) {
        bestNode = node.name;
      }
      if (node.forEachChild) {
        node.forEachChild((child: any) => scan(child));
      }
    };
    scan(sf);
    if (!bestNode) return [];

    try {
      const sym = checker.getSymbolAtLocation(bestNode);
      const t = sym
        ? checker.getTypeOfSymbolAtLocation?.(sym, bestNode) ?? checker.getTypeOfSymbol(sym)
        : checker.getTypeAtLocation(bestNode);
      if (!t) return [];
      const props = checker.getPropertiesOfType(t) ?? [];
      return props.slice(0, 60).map((p: any) => {
        const pt = checker.getTypeOfSymbol(p);
        const typeStr = pt ? checker.typeToString(pt) : undefined;
        const doc = p.getDocumentationComment?.(checker);
        return {
          label: p.name,
          kind: CompletionItemKind.Property,
          ...(typeStr ? { detail: typeStr } : {}),
          ...(doc ? { documentation: { kind: 'markdown', value: doc } } : {}),
        };
      });
    } catch {
      return [];
    }
  }

  private positionToOffset(text: string, pos: Position): number {
    const lines = text.split('\n');
    const clampedLine = Math.max(0, Math.min(pos.line, lines.length - 1));
    let offset = 0;
    for (let i = 0; i < clampedLine; i++) {
      offset += (lines[i]?.length ?? 0) + 1;
    }
    const lineLen = lines[clampedLine]?.length ?? 0;
    return offset + Math.max(0, Math.min(pos.character, lineLen));
  }
}
