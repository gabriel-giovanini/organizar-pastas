import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';

export type ExtractedZipEntry = {
  originalName: string;
  relativePath: string;
  storedPath: string;
  size: number;
};

/**
 * Descompacta arquivos PDF de um arquivo .zip diretamente para o disco usando node:zlib nativo.
 * Suporta métodos Stored (0) e Deflate (8), lendo o Central Directory do ZIP.
 */
export async function extractPdfsFromZip(
  zipFilePath: string,
  destDir: string,
  idGenerator: () => string,
): Promise<ExtractedZipEntry[]> {
  const buf = await fsp.readFile(zipFilePath);
  await fsp.mkdir(destDir, { recursive: true });

  // Localiza End of Central Directory (EOCD) signature: 0x06054b50
  let eocdOffset = -1;
  const minEocdSearch = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minEocdSearch; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Arquivo ZIP inválido ou corrompido (EOCD não encontrado).');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  const results: ExtractedZipEntry[] = [];
  let ptr = cdOffset;
  const cdEnd = Math.min(buf.length, cdOffset + cdSize);

  for (let i = 0; i < totalEntries && ptr < cdEnd; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break; // Central Directory File Header

    const flags = buf.readUInt16LE(ptr + 8);
    const compressionMethod = buf.readUInt16LE(ptr + 10);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const uncompressedSize = buf.readUInt32LE(ptr + 24);
    const fileNameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);

    const isUtf8 = (flags & 0x0800) !== 0;
    const rawNameBuf = buf.subarray(ptr + 46, ptr + 46 + fileNameLen);
    const entryPath = (isUtf8 ? rawNameBuf.toString('utf8') : rawNameBuf.toString('latin1')).replace(/\\/g, '/');

    ptr += 46 + fileNameLen + extraLen + commentLen;

    // Ignora pastas, arquivos ocultos do macOS (__MACOSX) e arquivos que não sejam PDF
    if (
      entryPath.endsWith('/') ||
      entryPath.includes('__MACOSX/') ||
      path.basename(entryPath).startsWith('._') ||
      !entryPath.toLowerCase().endsWith('.pdf') ||
      uncompressedSize === 0
    ) {
      continue;
    }

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      continue;
    }

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) continue;

    const compressedData = buf.subarray(dataStart, dataEnd);
    let pdfBuffer: Buffer;
    if (compressionMethod === 0) {
      pdfBuffer = Buffer.from(compressedData);
    } else if (compressionMethod === 8) {
      pdfBuffer = zlib.inflateRawSync(compressedData);
    } else {
      continue; // Método de compressão não suportado
    }

    const fileId = idGenerator();
    const storedPath = path.join(destDir, `${fileId}.pdf`);
    await fsp.writeFile(storedPath, pdfBuffer);

    results.push({
      originalName: path.basename(entryPath),
      relativePath: entryPath,
      storedPath,
      size: pdfBuffer.length,
    });
  }

  return results;
}

