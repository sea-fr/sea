import type { RawSourceMap } from './types';

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function encodeVlq(value: number): string {
  let vlq = value < 0 ? ((-value) << 1) | 1 : value << 1;
  let encoded = '';
  do {
    let digit = vlq & 31;
    vlq >>>= 5;
    if (vlq > 0) {
      digit |= 32;
    }
    encoded += BASE64_CHARS[digit];
  } while (vlq > 0);
  return encoded;
}

export function decodeVlq(str: string): number[] {
  const values: number[] = [];
  let shift = 0;
  let value = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str[i]!;
    const integer = BASE64_CHARS.indexOf(char);
    if (integer === -1) continue;
    const hasContinuation = (integer & 32) !== 0;
    value += (integer & 31) << shift;
    if (hasContinuation) {
      shift += 5;
    } else {
      const shouldNegate = (value & 1) === 1;
      value >>>= 1;
      if (shouldNegate) {
        value = -value;
      }
      values.push(value);
      value = 0;
      shift = 0;
    }
  }
  return values;
}

export interface SourceMapEntry {
  genLine: number; // 0-based
  genCol: number;  // 0-based
  origLine: number; // 0-based
  origCol: number;  // 0-based
}

export class SourceMapBuilder {
  private entries: SourceMapEntry[] = [];

  constructor(
    private readonly filename: string,
    private readonly source: string,
    private readonly outputFile: string
  ) {}

  addMapping(genLine: number, genCol: number, origLine: number, origCol: number): void {
    if (genLine < 0 || genCol < 0 || origLine < 0 || origCol < 0) return;
    this.entries.push({ genLine, genCol, origLine, origCol });
  }

  generate(): RawSourceMap {
    // Sort entries by genLine, then genCol
    this.entries.sort((a, b) => {
      if (a.genLine !== b.genLine) return a.genLine - b.genLine;
      return a.genCol - b.genCol;
    });

    const lines: SourceMapEntry[][] = [];
    for (const entry of this.entries) {
      while (lines.length <= entry.genLine) {
        lines.push([]);
      }
      lines[entry.genLine]!.push(entry);
    }

    let prevOrigLine = 0;
    let prevOrigCol = 0;
    const lineMappings: string[] = [];

    for (let l = 0; l < lines.length; l++) {
      const lineEntries = lines[l] ?? [];
      let prevGenCol = 0;
      const segments: string[] = [];

      for (const entry of lineEntries) {
        const genColDelta = entry.genCol - prevGenCol;
        const sourceIndexDelta = 0; // single source file
        const origLineDelta = entry.origLine - prevOrigLine;
        const origColDelta = entry.origCol - prevOrigCol;

        prevGenCol = entry.genCol;
        prevOrigLine = entry.origLine;
        prevOrigCol = entry.origCol;

        segments.push(
          encodeVlq(genColDelta) +
          encodeVlq(sourceIndexDelta) +
          encodeVlq(origLineDelta) +
          encodeVlq(origColDelta)
        );
      }

      lineMappings.push(segments.join(','));
    }

    return {
      version: 3,
      file: this.outputFile,
      sources: [this.filename],
      sourcesContent: [this.source],
      names: [],
      mappings: lineMappings.join(';'),
    };
  }
}

export function buildAccurateSourceMap(
  filename: string,
  source: string,
  outputFile: string,
  code: string
): RawSourceMap {
  const sourceLines = source.split('\n');
  const codeLines = code.split('\n');
  const builder = new SourceMapBuilder(filename, source, outputFile);

  let scriptStart = -1;
  let scriptEnd = -1;
  let templateStart = -1;
  let templateEnd = -1;

  for (let i = 0; i < sourceLines.length; i++) {
    const l = sourceLines[i]!.trim();
    if (/<script\b/i.test(l)) scriptStart = i;
    if (/<\/script>/i.test(l)) scriptEnd = i;
    if (/<template\b/i.test(l)) templateStart = i;
    if (/<\/template>/i.test(l)) templateEnd = i;
  }

  for (let genLine = 0; genLine < codeLines.length; genLine++) {
    const line = codeLines[genLine]!;
    const trimmed = line.trim();
    if (!trimmed || trimmed === '{' || trimmed === '}' || trimmed === '});') continue;

    const indent = line.length - line.trimStart().length;
    let matchedOrigLine = -1;
    let matchedOrigCol = 0;

    // 1. Direct line matching in script block
    if (scriptStart !== -1 && scriptEnd !== -1) {
      for (let s = scriptStart + 1; s < scriptEnd; s++) {
        const sLine = sourceLines[s]!;
        const sTrim = sLine.trim();
        if (sTrim && (sTrim.includes(trimmed) || trimmed.includes(sTrim))) {
          matchedOrigLine = s;
          matchedOrigCol = Math.max(0, sLine.indexOf(sTrim));
          break;
        }
      }
    }

    // 2. Pattern matching for rewritten reactive code (e.g. $$signal, $$computed, .get())
    if (matchedOrigLine === -1 && scriptStart !== -1 && scriptEnd !== -1) {
      const idMatch =
        /^(?:const|let|var)\s+([a-zA-Z_$][\w$]*)\s*=/.exec(trimmed) ||
        /^function\s+([a-zA-Z_$][\w$]*)/.exec(trimmed);
      if (idMatch) {
        const varName = idMatch[1]!;
        for (let s = scriptStart + 1; s < scriptEnd; s++) {
          if (new RegExp(`\\b${varName}\\b`).test(sourceLines[s]!)) {
            matchedOrigLine = s;
            matchedOrigCol = Math.max(0, sourceLines[s]!.indexOf(varName));
            break;
          }
        }
      }
    }

    // 3. Template matching
    if (matchedOrigLine === -1 && templateStart !== -1 && templateEnd !== -1) {
      for (let t = templateStart + 1; t < templateEnd; t++) {
        const tLine = sourceLines[t]!;
        const tTrim = tLine.trim();
        if (!tTrim) continue;
        if (tTrim.includes(trimmed) || trimmed.includes(tTrim)) {
          matchedOrigLine = t;
          matchedOrigCol = Math.max(0, tLine.indexOf(tTrim));
          break;
        }
      }
    }

    // 4. Structural mapping
    if (matchedOrigLine === -1) {
      if (trimmed.startsWith('export default function') && templateStart !== -1) {
        matchedOrigLine = templateStart;
        matchedOrigCol = 0;
      } else if (trimmed.startsWith('import ') && scriptStart !== -1) {
        matchedOrigLine = scriptStart;
        matchedOrigCol = 0;
      }
    }

    if (matchedOrigLine !== -1) {
      builder.addMapping(genLine, indent, matchedOrigLine, matchedOrigCol);
    }
  }

  return builder.generate();
}
