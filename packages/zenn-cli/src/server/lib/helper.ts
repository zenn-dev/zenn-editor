import path from 'path';
import fs from 'fs-extra';
import crypto from 'crypto';
import fetch from 'node-fetch';
import * as cheerio from 'cheerio';
import { networkInterfaces } from 'os';
import * as Log from './log';
import pkg from '../../../package.json';
import { detect as detectPackageManager } from 'package-manager-detector/detect';
import { resolveCommand } from 'package-manager-detector/commands';
import type { Agent } from 'package-manager-detector';

export function generateSlug(): string {
  return crypto.randomBytes(7).toString('hex');
}

export function getCurrentCliVersion() {
  return pkg.version;
}

export async function getPublishedCliVersion() {
  const response = await fetch(`https://registry.npmjs.org/zenn-cli/latest`);
  const data = (await response.json()) as { version: string };
  const latest = data['version'];
  return latest;
}

export function getWorkingPath(pathFromWorkingDir: string): string {
  // Prevent directory traversal
  if (/\.\./.test(pathFromWorkingDir)) {
    Log.error(
      '取得するファイル/ディレクトリの名前に不正な文字列が含まれているため処理を終了します'
    );
    process.exit(1);
  }
  // remove beginning slash
  return path.join(process.cwd(), pathFromWorkingDir.replace(/^\//, ''));
}

export function getFileRaw(fullpath: string) {
  try {
    const raw = fs.readFileSync(fullpath, 'utf8');
    return raw;
  } catch (_err) {
    return null;
  }
}

export function getImageRaw(fullpath: string) {
  try {
    const raw = fs.readFileSync(fullpath);
    return raw;
  } catch (_err) {
    return null;
  }
}

export function listDirnames(searchDirFullpath: string) {
  try {
    const allFiles = fs.readdirSync(searchDirFullpath, {
      withFileTypes: true,
    });
    return allFiles
      .filter((file) => file.isDirectory())
      .map(({ name }) => name);
  } catch (_e) {
    return null;
  }
}

export function listDirnamesOrderByModified(searchDirFullpath: string) {
  const allDirnames = listDirnames(searchDirFullpath);
  if (!allDirnames) return allDirnames;

  return allDirnames
    .map((dirname) => {
      return {
        name: dirname,
        time: fs
          .statSync(path.join(searchDirFullpath, dirname))
          .ctime.getTime(),
      };
    })
    .sort((a, b) => b.time - a.time)
    .map(({ name }) => name);
}

export function listFilenames(searchDirFullpath: string) {
  try {
    const allFiles = fs.readdirSync(searchDirFullpath);
    return allFiles;
  } catch (_e) {
    return null;
  }
}

export function listFilenamesOrderByModified(searchDirFullpath: string) {
  const allFiles = listFilenames(searchDirFullpath);
  if (!allFiles) return allFiles;
  return allFiles
    .map((filename) => {
      return {
        name: filename,
        time: fs
          .statSync(path.join(searchDirFullpath, filename))
          .ctime.getTime(),
      };
    })
    .sort((a, b) => b.time - a.time)
    .map(({ name }) => name);
}

export function getImageSize(fullpath: string): number {
  const stat = fs.statSync(fullpath);
  return stat.size;
}

const acceptImageTypes = [
  {
    ext: '.png',
    type: 'image/png',
  },
  {
    ext: '.jpg',
    type: 'image/jpeg',
  },
  {
    ext: '.jpeg',
    type: 'image/jpeg',
  },
  {
    ext: '.webp',
    type: 'image/webp',
  },
  {
    ext: '.gif',
    type: 'image/gif',
  },
] as const;

export const acceptImageExtensions = acceptImageTypes.map(({ ext }) => ext);

type AcceptImageType = (typeof acceptImageTypes)[number]['type'];

export function inferImageTypeFromUrl(url: string): null | AcceptImageType {
  const targetImageType = acceptImageTypes.find(({ ext }) => url.endsWith(ext));
  if (!targetImageType) return null;

  return targetImageType.type;
}

export function bufferToDataURL(
  buffer: Buffer,
  mediaType: AcceptImageType
): string {
  return `data:${mediaType};base64,${buffer.toString('base64')}`;
}

export function generateFileIfNotExist(fullpath: string, content: string) {
  fs.outputFileSync(
    fullpath,
    content,
    { flag: 'wx' } // Don't overwrite
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** `files` ディレクトリに置ける音声・動画と、そのサイズの上限 */
const LOCAL_MEDIA = [
  { tag: 'audio', maxBytes: 640 * 1024, limitLabel: '640KB' },
  { tag: 'video', maxBytes: 8 * 1024 * 1024, limitLabel: '8MB' },
] as const;

export function completeHtml(html: string): string {
  const errorStyle = `data-body-error style="color: var(--c-error); font-weight: 700"`;
  const $ = cheerio.load(html);
  $('img').map((i, el) => {
    const src = el.attribs['src'];
    // サニタイズなどにより、srcが空になっている場合はスキップ
    if (!src) return;

    // srcがURLの場合はチェックしない
    if (isUrl(src)) return;

    // エラーメッセージの HTML に埋め込むため、src をエスケープしておく
    const escapedSrc = escapeHtml(src);

    // 先頭が `/images/` や `/files/` のような絶対パスであること
    if (!path.isAbsolute(src)) {
      $(el).before(
        `<p ${errorStyle}><code>${escapedSrc}</code>を表示できません。ローカルの画像を読み込むには相対パスではなく<code>/images/example.png</code>や<code>/files/example.png</code>のように<code>/images/</code>か<code>/files/</code>から始まるパスを指定してください。</p>`
      );
      $(el).remove();
      return;
    }

    // 拡張子が png,jpg,jpeg,gif,webp であること
    if (!acceptImageExtensions.some((ext) => src.endsWith(ext))) {
      $(el).before(
        `<p ${errorStyle}><code>${escapedSrc}</code>を表示できません。対応している画像の拡張子は <code>${acceptImageExtensions.join(
          ','
        )}</code> です。</p>`
      );
      $(el).remove();
      return;
    }

    // URLエンコードされた文字（%20など）をデコード
    const decodedSrc = decodeURIComponent(src);
    const filepath = getWorkingPath(decodedSrc);

    if (!fs.existsSync(filepath)) {
      $(el).before(
        `<p ${errorStyle}><code>${escapedSrc}</code>にファイルが存在しません。</p>`
      );
      $(el).remove();
      return;
    }

    const fileSize = fs.statSync(filepath).size;
    if (fileSize > 1024 * 1024 * 3) {
      $(el).before(
        `<p ${errorStyle}><code>${escapedSrc}</code>のファイルサイズ（${
          Math.trunc((fileSize * 100) / 1024 / 1024) / 100
        } MB）はアップロード可能なサイズを超えています。ファイルサイズは3MB以内にしてください。</p>`
      );
      $(el).remove();
      return;
    }
  });

  // `@[audio](/files/…)`・`@[video](/files/…)` で参照した `files` ディレクトリのファイルを検証する
  LOCAL_MEDIA.forEach(({ tag, maxBytes, limitLabel }) =>
    $(tag).map((i, el) => {
      const src = el.attribs['src'];
      if (!src) return;

      // アップロードしたファイル（URL）はチェックしない
      if (isUrl(src)) return;

      const escapedSrc = escapeHtml(src);
      // `<span class="embed-block embed-audio">` などの中にあるため、<p> ではなく <span> で表示する
      const replaceWithError = (message: string) => {
        $(el).replaceWith(
          `<span ${errorStyle}><code>${escapedSrc}</code>${message}</span>`
        );
      };

      let decodedSrc: string;
      try {
        decodedSrc = decodeURIComponent(src);
      } catch {
        replaceWithError('を再生できません。パスが不正です。');
        return;
      }
      // `getWorkingPath` は `..` を含むパス（`a..b.m4a` のようなファイル名も含む）で
      // プロセスを終了するため使わず、セグメントごとに検証してパスを組み立てる
      const segments = decodedSrc.split(/[\\/]/).slice(1);
      if (
        !decodedSrc.startsWith('/files/') ||
        segments.some((seg) => seg === '' || seg === '.' || seg === '..')
      ) {
        replaceWithError('を再生できません。パスが不正です。');
        return;
      }
      // プレビューサーバーは `.` から始まるファイル・ディレクトリを配信しない
      if (segments.some((seg) => seg.startsWith('.'))) {
        replaceWithError(
          'を再生できません。<code>.</code>から始まる名前のファイルやディレクトリは使えません。'
        );
        return;
      }

      const filepath = path.join(process.cwd(), ...segments);
      if (!fs.existsSync(filepath) || !fs.statSync(filepath).isFile()) {
        replaceWithError('にファイルが存在しません。');
        return;
      }

      const fileSize = fs.statSync(filepath).size;
      if (fileSize > maxBytes) {
        replaceWithError(
          `のファイルサイズ（${Math.ceil(
            fileSize / 1024
          )} KB）は上限を超えています。ファイルサイズは${limitLabel}以内にしてください。`
        );
        return;
      }
    })
  );

  return $.html();
}

function isUrl(text: string): boolean {
  try {
    new URL(text);
    return true;
  } catch {
    return false;
  }
}

export const getLocalIPAddress = (): string | undefined => {
  const interfaces = networkInterfaces();
  const networks = Object.values(interfaces).flatMap((v) => v ?? []);

  for (const detail of networks) {
    if (detail.family === 'IPv4' && detail.address !== '127.0.0.1') {
      return detail.address;
    }
  }
};

/**
 * `--host` 未指定時に待ち受けるホスト名。
 * ループバック（IPv4）に限定し、LAN 内の他の端末からは接続できないようにする。
 * `localhost` は環境によって ::1 に解決され、127.0.0.1 で待ち受けるサーバーとは
 * 別のプロセスにつながることがあるため、IPv4 のアドレスを明示する。
 */
export const DEFAULT_HOSTNAME = '127.0.0.1';

/**
 * 起動表示とブラウザで開く URL に使うホスト名を決める。
 * - name: このPCから開く URL のホスト名
 * - host: LAN 内の他の端末から開く URL のホスト名（全インターフェースで待ち受ける場合のみ）
 */
export const resolveHostname = (
  hostname?: string
): { name: string; host?: string } => {
  // 未指定（空文字を含む）の場合は DEFAULT_HOSTNAME だけで待ち受ける
  if (!hostname) return { name: DEFAULT_HOSTNAME };

  if (hostname === '0.0.0.0' || hostname === '::') {
    return { name: 'localhost', host: getLocalIPAddress() };
  }

  return { name: hostname, host: hostname };
};

export const resolveExecuteCommand = async (
  executeCommandArgs: string[]
): Promise<string> => {
  const detectedPackageManager = await detectPackageManager();
  const agent = (detectedPackageManager?.agent ?? 'npm') satisfies Agent;
  const resolvedCommand = resolveCommand(
    agent,
    'execute-local',
    executeCommandArgs
  );
  if (!resolvedCommand) {
    return `npx ${executeCommandArgs.join(' ')}`;
  }
  const { command, args } = resolvedCommand;
  return `${command} ${args.join(' ')}`;
};
