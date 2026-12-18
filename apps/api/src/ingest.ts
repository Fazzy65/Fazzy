import { createWriteStream } from 'node:fs';
import { stat, rename as fsRename, unlink } from 'node:fs/promises';
import { lookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import { ApiError } from './http.js';

const BLOCKED_HOST_SUFFIXES = [
  'youtube.com', 'youtu.be', 'youtube-nocookie.com', 'tiktok.com', 'instagram.com', 'facebook.com', 'fb.watch',
  'x.com', 'twitter.com', 'vimeo.com', 'twitch.tv', 'dailymotion.com', 'snapchat.com', 'linkedin.com',
];

const ALLOWED_EXTENSIONS = new Set(['.mp4', '.mov', '.webm', '.m4v', '.mkv', '.avi']);

/** Validates an owner-supplied public video link before any network access. */
export function validateSourceUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ApiError(422, 'invalid_url', 'That does not look like a valid URL.');
  }
  if (url.protocol !== 'https:') {
    throw new ApiError(422, 'invalid_url', 'Only https:// links are accepted.');
  }
  if (url.username || url.password) {
    throw new ApiError(422, 'invalid_url', 'Links with embedded credentials are not accepted.');
  }
  const host = url.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new ApiError(422, 'blocked_host', 'That host is not a public internet address.');
  }
  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (host === suffix || host.endsWith(`.${suffix}`)) {
      throw new ApiError(
        422,
        'unsupported_platform',
        `Links from ${suffix} cannot be downloaded because the platform does not allow direct media downloads. Host the video on your own storage/direct URL, or upload the file instead.`,
      );
    }
  }
  return url;
}

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

/** True when an IP literal is a public unicast address (blocks SSRF targets). */
export function isPublicAddress(ip: string): boolean {
  const address = ip.trim().toLowerCase();
  if (address.includes(':')) {
    if (address.startsWith('::ffff:')) {
      const v4 = address.slice('::ffff:'.length);
      if (v4.includes('.')) return isPublicAddress(v4);
      // hex form ::ffff:7f00:1
      const hex = v4.split(':').pop() ?? '';
      if (hex.length === 8) {
        const bytes = [0, 2, 4, 6].map((i) => parseInt(hex.slice(i, i + 2), 16));
        if (bytes.every((n) => Number.isInteger(n))) return isPublicAddress(bytes.join('.'));
      }
      return false;
    }
    if (address === '::' || address === '::1') return false;
    const groups = address.split(':');
    const first = parseInt(groups[0] || '0', 16);
    const second = parseInt(groups[1] || '0', 16);
    if (!Number.isInteger(first)) return false;
    if (first === 0) return false; // ::/128, ::1 and IPv4-compatible range
    if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
    if ((first & 0xff00) === 0xff00) return false; // multicast
    if (first === 0x2001 && second === 0x0db8) return false; // documentation
    if (first === 0x0064 && second === 0xff9b) return false; // NAT64
    if (first === 0x2002) return false; // 6to4 (can embed private v4)
    return true;
  }
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) return false;
  return !isPrivateIPv4(address);
}

export async function resolvePublicHost(hostname: string): Promise<string> {
  if (/^[\d.]+$/.test(hostname) || hostname.includes(':')) {
    if (!isPublicAddress(hostname)) {
      throw new ApiError(422, 'blocked_host', 'That host resolves to a private or reserved address and is blocked.');
    }
    return hostname;
  }
  let records: Awaited<ReturnType<typeof lookup>>;
  try {
    records = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new ApiError(422, 'dns_failed', `Could not resolve ${hostname}. Check the link and try again.`);
  }
  const list = Array.isArray(records) ? records : [{ address: (records as { address: string }).address, family: 4 }];
  if (list.length === 0) {
    throw new ApiError(422, 'dns_failed', `Could not resolve ${hostname}.`);
  }
  for (const record of list) {
    if (!isPublicAddress(record.address)) {
      throw new ApiError(422, 'blocked_host', 'That host resolves to a private or reserved address and is blocked.');
    }
  }
  return list[0]!.address;
}

/** A dns lookup replacement that refuses private addresses at connect time (DNS rebinding guard). */
function safeLookup(): LookupFunction {
  return ((hostname: string, options: unknown, callback: (err: NodeJS.ErrnoException | null, address: string, family: number) => void) => {
    const opts = typeof options === 'object' && options !== null ? (options as { all?: boolean }) : {};
    lookup(hostname, { all: true, verbatim: true })
      .then((records) => {
        if (records.length === 0) {
          callback(Object.assign(new Error(`Could not resolve ${hostname}`), { code: 'ENOTFOUND' }), '', 4);
          return;
        }
        for (const r of records) {
          if (!isPublicAddress(r.address)) {
            callback(Object.assign(new Error('Blocked private address'), { code: 'EBLOCKED' }), '', 4);
            return;
          }
        }
        const first = records[0]!;
        if (opts.all) {
          callback(null, records as unknown as string, 4);
        } else {
          callback(null, first.address, first.family);
        }
      })
      .catch((error: NodeJS.ErrnoException) => callback(error, '', 4));
  }) as unknown as LookupFunction;
}

const MIME_EXT: Array<[RegExp, string]> = [
  [/mp4|m4v/, '.mp4'],
  [/quicktime|\bmov\b/, '.mov'],
  [/webm/, '.webm'],
  [/matroska|mkv/, '.mkv'],
  [/x-msvideo|avi/, '.avi'],
];

export interface DownloadResult {
  bytes: number;
  mime: string;
  suggestedName: string;
  extension: string;
  finalUrl: string;
}

export interface DownloadOptions {
  maxBytes: number;
  onProgress?: (bytes: number, total: number | null) => void;
  timeoutMs?: number;
}

/**
 * Downloads a direct public video URL into destPath with SSRF protection:
 * only https, public IPs only, redirects re-validated (max 5), size caps and an
 * idle timeout. HTML pages are rejected with an honest message.
 */
export async function downloadSource(rawUrl: string, destPath: string, options: DownloadOptions): Promise<DownloadResult> {
  let current = validateSourceUrl(rawUrl);
  const startedAt = Date.now();
  const timeoutMs = options.timeoutMs ?? 20 * 60_000;

  for (let hop = 0; hop <= 5; hop += 1) {
    await resolvePublicHost(current.hostname);
    const result = await new Promise<DownloadResult | { redirect: string }>((resolve, reject) => {
      const req = httpsRequest(
        current,
        {
          method: 'GET',
          headers: {
            'user-agent': 'FazzyClipsAI/1.0 (private owner video clipper)',
            accept: 'video/mp4,video/quicktime,video/webm,video/*;q=0.9,application/octet-stream;q=0.5,*/*;q=0.1',
          },
          lookup: safeLookup(),
          timeout: 60_000,
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
            res.resume();
            try {
              const next = new URL(res.headers.location, current).toString();
              resolve({ redirect: next });
            } catch {
              reject(new ApiError(422, 'invalid_redirect', 'The link redirected to an invalid address.'));
            }
            return;
          }
          if (status !== 200) {
            res.resume();
            reject(new ApiError(422, 'download_failed', `The video host responded with HTTP ${status}. Check that the link is public and still available.`));
            return;
          }
          const mime = String(res.headers['content-type'] || '').split(';')[0]!.trim().toLowerCase();
          if (mime.startsWith('text/html') || mime.startsWith('application/xhtml') || mime.startsWith('text/plain')) {
            res.resume();
            reject(new ApiError(422, 'not_a_video', 'That link returned a web page, not a video file. Paste a direct link to an MP4, MOV or WEBM file instead.'));
            return;
          }
          const declared = Number(res.headers['content-length'] || 0);
          if (declared > options.maxBytes) {
            res.resume();
            reject(new ApiError(413, 'file_too_large', `That video is larger than the ${Math.round(options.maxBytes / (1024 * 1024))} MB limit.`));
            return;
          }
          const out = createWriteStream(destPath);
          let bytes = 0;
          let finished = false;
          const fail = (error: Error) => {
            if (finished) return;
            finished = true;
            res.destroy();
            out.destroy();
            reject(error);
          };
          res.on('data', (chunk: Buffer) => {
            bytes += chunk.length;
            if (bytes > options.maxBytes) {
              fail(new ApiError(413, 'file_too_large', `That video is larger than the ${Math.round(options.maxBytes / (1024 * 1024))} MB limit.`));
              return;
            }
            if (Date.now() - startedAt > timeoutMs) {
              fail(new ApiError(504, 'download_timeout', 'The download took too long and was cancelled.'));
              return;
            }
            options.onProgress?.(bytes, declared > 0 ? declared : null);
            if (!out.write(chunk)) res.pause();
          });
          out.on('drain', () => res.resume());
          res.on('error', (error) => fail(new ApiError(502, 'download_failed', `The download was interrupted: ${error.message}`)));
          res.on('aborted', () => fail(new ApiError(502, 'download_failed', 'The connection closed before the video finished downloading.')));
          res.on('end', () => {
            if (finished) return;
            finished = true;
            out.end(() => {
              if (bytes === 0) {
                reject(new ApiError(422, 'download_failed', 'The video host returned an empty file.'));
                return;
              }
              const pathName = decodeURIComponent(current.pathname.split('/').pop() || 'video');
              const cleanName = pathName.replace(/[^\w.\-() ]+/g, '').slice(0, 100) || 'video';
              const lower = cleanName.toLowerCase();
              const byName = [...ALLOWED_EXTENSIONS].find((ext) => lower.endsWith(ext));
              const byMime = MIME_EXT.find(([re]) => re.test(mime))?.[1];
              const extension = byName ?? byMime ?? '.mp4';
              resolve({
                bytes,
                mime: mime || 'application/octet-stream',
                suggestedName: cleanName.includes('.') ? cleanName : `${cleanName}${extension}`,
                extension,
                finalUrl: current.toString(),
              });
            });
          });
        },
      );
      req.on('timeout', () => {
        req.destroy(Object.assign(new Error('Request timed out'), { code: 'ETIMEDOUT' }));
      });
      req.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EBLOCKED') {
          reject(new ApiError(422, 'blocked_host', 'The video host resolves to a private address and is blocked.'));
        } else if (error.code === 'ETIMEDOUT') {
          reject(new ApiError(504, 'download_timeout', 'The video host did not respond in time.'));
        } else {
          reject(new ApiError(502, 'download_failed', `Could not download the video: ${error.message}`));
        }
      });
      req.end();
    });

    if ('redirect' in result) {
      current = validateSourceUrl(result.redirect);
      continue;
    }
    return result;
  }
  throw new ApiError(422, 'too_many_redirects', 'The link redirected too many times.');
}

export async function moveToFinalPath(from: string, to: string): Promise<number> {
  try {
    await fsRename(from, to);
  } catch {
    // Cross-device fallback: copy then delete.
    const { copyFile } = await import('node:fs/promises');
    await copyFile(from, to);
    await unlink(from).catch(() => undefined);
  }
  return (await stat(to)).size;
}
