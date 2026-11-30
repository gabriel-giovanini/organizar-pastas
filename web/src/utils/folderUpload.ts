export type SelectedFileItem = {
  file: File;
  relativePath: string;
};

function hasAllowedExtension(filename: string, extensions: string[]): boolean {
  const lower = filename.toLowerCase();
  return extensions.some((ext) => lower.endsWith(ext.toLowerCase()));
}

/**
 * Lê todas as entradas de um FileSystemDirectoryEntry em loop, pois o Chromium/Edge
 * retorna no máximo 100 itens por chamada de readEntries().
 */
async function readAllDirectoryEntries(dirEntry: any): Promise<any[]> {
  const reader = dirEntry.createReader();
  const entries: any[] = [];
  while (true) {
    const batch: any[] = await new Promise((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (!batch || batch.length === 0) break;
    entries.push(...batch);
  }
  return entries;
}

/**
 * Percorre recursivamente pastas e subpastas (qualquer nível de profundidade)
 * retornando apenas os arquivos com as extensões permitidas (ex: ['.pdf', '.zip']).
 */
async function traverseEntry(
  entry: any,
  prefix: string,
  extensions: string[],
  out: SelectedFileItem[],
): Promise<void> {
  if (!entry) return;
  if (entry.isFile) {
    const file: File = await new Promise((resolve, reject) => entry.file(resolve, reject));
    if (file && hasAllowedExtension(file.name, extensions)) {
      const relPath = prefix ? `${prefix}/${file.name}` : file.name;
      out.push({ file, relativePath: relPath });
    }
  } else if (entry.isDirectory) {
    const dirPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const children = await readAllDirectoryEntries(entry);
    for (const child of children) {
      await traverseEntry(child, dirPath, extensions, out);
    }
  }
}

/**
 * Extrai todos os arquivos permitidos de um evento Drag & Drop,
 * suportando arrastar arquivos soltos OU pastas inteiras com subpastas aninhadas.
 */
export async function extractFilesFromDropEvent(
  dataTransfer: DataTransfer,
  extensions: string[] = ['.pdf', '.zip'],
): Promise<SelectedFileItem[]> {
  const out: SelectedFileItem[] = [];

  if (dataTransfer.items && dataTransfer.items.length > 0) {
    const entries: any[] = [];
    const fallbackFiles: File[] = [];

    for (let i = 0; i < dataTransfer.items.length; i++) {
      const item = dataTransfer.items[i];
      if (item.kind !== 'file') continue;
      const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
      if (entry) {
        entries.push(entry);
      } else {
        const f = item.getAsFile();
        if (f) fallbackFiles.push(f);
      }
    }

    for (const entry of entries) {
      await traverseEntry(entry, '', extensions, out);
    }
    for (const f of fallbackFiles) {
      if (hasAllowedExtension(f.name, extensions)) {
        out.push({ file: f, relativePath: f.webkitRelativePath || f.name });
      }
    }
    return out;
  }

  if (dataTransfer.files) {
    for (let i = 0; i < dataTransfer.files.length; i++) {
      const f = dataTransfer.files[i];
      if (hasAllowedExtension(f.name, extensions)) {
        out.push({ file: f, relativePath: f.webkitRelativePath || f.name });
      }
    }
  }
  return out;
}

/**
 * Extrai todos os arquivos permitidos de um <input type="file"> (incluindo webkitdirectory),
 * pegando automaticamente todos os PDFs dentro da pasta selecionada e de todas as suas subpastas.
 */
export function extractFilesFromInput(
  fileList: FileList | null,
  extensions: string[] = ['.pdf', '.zip'],
): SelectedFileItem[] {
  if (!fileList) return [];
  const out: SelectedFileItem[] = [];
  for (let i = 0; i < fileList.length; i++) {
    const f = fileList[i];
    if (hasAllowedExtension(f.name, extensions)) {
      out.push({ file: f, relativePath: f.webkitRelativePath || f.name });
    }
  }
  return out;
}
