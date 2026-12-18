import { createReadStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * Streams a private media file with single-range Range support so the browser
 * can seek and play clips/sources without exposing the storage path.
 */
export async function sendFileRange(
  request: FastifyRequest,
  reply: FastifyReply,
  filePath: string,
  contentType: string,
  options: { downloadName?: string } = {},
): Promise<void> {
  if (!filePath || !existsSync(filePath)) {
    reply.code(404).send({ error: { code: 'file_not_found', message: 'That file is no longer available.' } });
    return;
  }
  const info = await stat(filePath);
  if (!info.isFile() || info.size === 0) {
    reply.code(404).send({ error: { code: 'file_not_found', message: 'That file is no longer available.' } });
    return;
  }
  const size = info.size;
  reply.header('accept-ranges', 'bytes');
  reply.header('content-type', contentType);
  reply.header('cache-control', 'private, no-store');
  if (options.downloadName) {
    const safe = options.downloadName.replace(/[^\w.\-() ]+/g, '_').slice(0, 120) || 'download';
    reply.header('content-disposition', `attachment; filename="${safe}"`);
  }

  const rangeHeader = request.headers.range;
  const match = typeof rangeHeader === 'string' ? /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim()) : null;
  if (match) {
    const startRaw = match[1] ?? '';
    const endRaw = match[2] ?? '';
    let start = startRaw === '' ? NaN : Number(startRaw);
    let end = endRaw === '' ? NaN : Number(endRaw);
    if (Number.isNaN(start) && Number.isNaN(end)) {
      reply.header('content-range', `bytes */${size}`);
      reply.code(416).send();
      return;
    }
    if (Number.isNaN(start)) {
      const suffix = Math.max(0, end);
      start = Math.max(0, size - suffix);
      end = size - 1;
    } else if (Number.isNaN(end)) {
      end = size - 1;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
      reply.header('content-range', `bytes */${size}`);
      reply.code(416).send();
      return;
    }
    end = Math.min(end, size - 1);
    reply.code(206);
    reply.header('content-range', `bytes ${start}-${end}/${size}`);
    reply.header('content-length', String(end - start + 1));
    reply.send(createReadStream(filePath, { start, end }));
    return;
  }

  reply.header('content-length', String(size));
  reply.send(createReadStream(filePath));
}
