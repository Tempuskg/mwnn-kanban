import type { FileSystemLike, UnreadableCardFile } from './boardStore';
import { parseColumns, repairCardText } from './serialization';

export interface CardRepairOutcome {
  readonly repaired: readonly { readonly fileName: string; readonly fixes: readonly string[] }[];
  readonly failed: readonly UnreadableCardFile[];
}

/**
 * Rewrite each unreadable card file into the canonical card shape where
 * {@link repairCardText} can recover it. A file it cannot recover is left
 * untouched and reported with the reason, so the user fixes it by hand.
 * Writing the files is enough: the board's watcher reloads them.
 */
export async function repairUnreadableCards(
  fileSystem: Pick<FileSystemLike, 'readFile' | 'writeFile'>,
  boardFolder: string,
  files: readonly UnreadableCardFile[],
  now: number = Date.now(),
): Promise<CardRepairOutcome> {
  const { columns } = parseColumns(await fileSystem.readFile(`${boardFolder}/columns.json`));
  const repaired: { fileName: string; fixes: readonly string[] }[] = [];
  const failed: UnreadableCardFile[] = [];

  for (const file of files) {
    const filePath = `${boardFolder}/cards/${file.fileName}`;
    try {
      const result = repairCardText(await fileSystem.readFile(filePath), {
        fileName: file.fileName,
        columns,
        now,
      });
      if (!result.ok) {
        failed.push({ fileName: file.fileName, reason: result.reason });
        continue;
      }
      await fileSystem.writeFile(filePath, result.text);
      repaired.push({ fileName: file.fileName, fixes: result.fixes });
    } catch (error) {
      failed.push({ fileName: file.fileName, reason: error instanceof Error ? error.message : String(error) });
    }
  }

  return { repaired, failed };
}
