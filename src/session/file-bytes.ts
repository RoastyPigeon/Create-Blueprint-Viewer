export const blueprintLimit = 128 * 1024 * 1024;
export const resourceLimit = 256 * 1024 * 1024;

export class FileTooLarge extends Error {}
export function checkFileSize(size: number, limit = blueprintLimit) {
  if (size > limit)
    throw new FileTooLarge(
      limit === blueprintLimit ? '蓝图文件超过 128 MB。' : '资源文件超过 256 MB，请拆分资源包。'
    );
}

export function fileBytes(file: Blob, limit = blueprintLimit) {
  checkFileSize(file.size, limit);
  return file.arrayBuffer();
}

// Check the declared length early, then bound the actual stream even without a length header.
export async function blueprintBytes(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('蓝图文件为空。');
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    checkFileSize(Number(response.headers.get('content-length')));
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      checkFileSize(size);
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    result.set(chunk, at);
    at += chunk.length;
  }
  return result.buffer;
}
