/** URL文字列か判定する */
export function isValidHttpUrl(str: string) {
  try {
    const url = new URL(str);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (_) {
    return false;
  }
}

export function isGithubUrl(url: string): boolean {
  return /^https:\/\/github\.com\/([a-zA-Z0-9](-?[a-zA-Z0-9]){0,38})\/([a-zA-Z0-9](-?[a-zA-Z0-9._]){0,99})\/blob\/[^~\s:?[*^/\\]{2,}\/[\w!\-_~.*%()'"/]+(?:#L\d+(?:-L\d+)?)?$/.test(
    url
  );
}

// Thanks: https://github.com/forem/forem/blob/d2d9984f28b1d0662f2a858b325a0e6b7a27a24c/app/liquid_tags/gist_tag.rb
export function isGistUrl(url: string): boolean {
  return /^https:\/\/gist\.github\.com\/([a-zA-Z0-9](-?[a-zA-Z0-9]){0,38})\/([a-zA-Z0-9]){1,32}(\/[a-zA-Z0-9]+)?(\?file=.+)?$/.test(
    url
  );
}

export function isTweetUrl(url: string): boolean {
  return /^https:\/\/(twitter|x)\.com\/[a-zA-Z0-9_-]+\/status\/[a-zA-Z0-9?=&\-_]+$/.test(
    url
  );
}

export function isStackblitzUrl(url: string): boolean {
  return /^https:\/\/stackblitz\.com\/[a-zA-Z0-9\-_/.@?&=%[\]]+$/.test(url);
}

export function isCodesandboxUrl(url: string): boolean {
  return /^https:\/\/codesandbox\.io\/embed\/[a-zA-Z0-9\-_/.@?&=%,+]+$/.test(
    url
  );
}

export function isCodepenUrl(url: string): boolean {
  return /^https:\/\/codepen\.io\/[a-zA-Z0-9\-_/@]+\/pen\/[a-zA-Z0-9\-_/.@?&=%,]+$/.test(
    url
  );
}

export function isJsfiddleUrl(url: string): boolean {
  return /^(http|https):\/\/jsfiddle\.net\/[a-zA-Z0-9_,/-]+$/.test(url);
}

// 例: https://www.docswell.com/s/ku-suke/LK7J5V-hello-docswell
// 例: https://www.docswell.com/s/ku-suke/LK7J5V-hello-docswell#p13
// 例: https://www.docswell.com/s/ku-suke/LK7J5V-hello-docswell/13
const docswellNormalUrlRegex =
  /^https:\/\/www\.docswell\.com\/s\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+(\/\d+)?(#p\d+)?$/;

// 例: https://www.docswell.com/slide/LK7J5V/embed
// 例: https://www.docswell.com/slide/LK7J5V/embed#p12
const docswellEmbedUrlRegex =
  /^https:\/\/www\.docswell\.com\/slide\/[a-zA-Z0-9_-]+\/embed(#p\d+)?$/;

export function isDocswellUrl(url: string): boolean {
  return [docswellNormalUrlRegex, docswellEmbedUrlRegex].some((pattern) =>
    pattern.test(url)
  );
}

export function isYoutubeUrl(url: string): boolean {
  // videoId(v パラメータ)にはパーセントエンコードを許可しない
  if (/[?&]v=[^?&]*%/.test(url)) return false;

  return [
    /^https?:\/\/youtu\.be\/[\w-]+(?:\?(?:[\w=&-]|%[\da-fA-F]{2})+)?$/,
    /^https?:\/\/(?:www\.)?youtube\.com\/watch\?(?:[\w=&-]|%[\da-fA-F]{2})+$/,
  ].some((pattern) => pattern.test(url));
}

/** YoutubeのVideoIdの文字列の長さ */
const YOUTUBE_VIDEO_ID_LENGTH = 11;

/**
 * youtube の URL から videoId と開始位置の秒数を取得する
 */
export function extractYoutubeVideoParameters(
  youtubeUrl: string
): { videoId: string; start?: string } | undefined {
  if (!isYoutubeUrl(youtubeUrl)) return void 0;

  const url = new URL(youtubeUrl);
  const params = new URLSearchParams(url.search || '');

  // https://youtu.be/Hoge の "HogeHoge" の部分または、
  // https://www.youtube.com/watch?v=Hoge の "Hoge" の部分を値とする
  const videoId = params.get('v') || url.pathname.split('/')[1];

  // https://www.youtube.com/watch?v=Hoge&t=100s の "100" の部分を値とする
  const start = parseYoutubeTimeParam(params.get('t'));

  if (videoId?.length !== YOUTUBE_VIDEO_ID_LENGTH) return void 0;

  return { videoId, start };
}

/**
 * YouTubeの t パラメータを秒数の文字列に変換する
 * "90", "90s" といった秒指定のほか、"1h2m3s" 形式も秒に換算する
 * 解釈できない形式の場合は undefined を返す
 */
export function parseYoutubeTimeParam(t: string | null): string | undefined {
  if (!t) return void 0;

  // 秒数のみ (例: "90", "90s")
  if (/^\d+s?$/.test(t)) {
    return t.replace(/s$/, '');
  }

  // 時・分・秒の組み合わせ (例: "1h2m3s", "2m3s", "1h30m")
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (match && (match[1] || match[2] || match[3])) {
    const seconds =
      Number(match[1] || 0) * 3600 +
      Number(match[2] || 0) * 60 +
      Number(match[3] || 0);
    return String(seconds);
  }

  return void 0;
}

export function extractDocswellEmbedUrl(url: string): string | null {
  // Embed用URLの場合、そのまま返す
  if (docswellEmbedUrlRegex.test(url)) {
    return url;
  }
  // Embed用URLでない場合 https://www.docswell.com/s/:username/{slideId}-hello-docswell のslideIdを抽出する
  const urlObj = new URL(url); // URLオブジェクトを作成
  const pathSegments = urlObj.pathname.split('/');
  // pathSegmentsの例: ["", "s", "ku-suke", "LK7J5V-hello-docswell", "10"]
  // slideIdは pathSegments[3] の先頭部分
  const slideIdPart = pathSegments.at(3);
  const slideId = slideIdPart?.split('-').at(0);

  if (!slideId) {
    return null;
  }

  let pageSuffix = '';
  // #pXX 形式のページ番号を優先 (例: #p18)
  if (urlObj.hash && /^#p\d+$/.test(urlObj.hash)) {
    pageSuffix = urlObj.hash;
  } else {
    // /XX 形式のページ番号 (例: /28)
    // 通常URLの形式: /s/{username}/{slideId-slug}/{optional_page_num}
    // ページ番号がある場合、pathSegmentsの長さは5になる (e.g., ["", "s", "username", "slide-slug", "page"])
    if (pathSegments.length === 5) {
      const pageCandidate = pathSegments.at(4);
      if (pageCandidate && /^\d+$/.test(pageCandidate)) {
        pageSuffix = `#p${pageCandidate}`;
      }
    }
  }

  return new URL(
    `/slide/${slideId}/embed${pageSuffix}`, // pageSuffixを結合
    'https://www.docswell.com'
  ).toString();
}

/** アップロードした音声・動画のパス（配信元からの相対パス） */
const AUDIO_PATH_REGEX = /^\/audio\/[0-9a-f]{32}\.m4a$/;
const VIDEO_PATH_REGEX = /^\/video\/[0-9a-f]{32}\.mp4$/;

/**
 * Zennにアップロードしたファイルの URL か判定する
 *
 * `origins` には、許可する配信元をオリジン、またはオリジンとパスの接頭辞で指定する。
 * 文字列の前方一致では `https://audio.example.com.evil.example/` のような URL を
 * 通してしまうため、URL を分解してスキーム・ホスト・パスを比べる。
 * クエリ・フラグメント・認証情報・パスの遡り（`..` や `%2e%2e`）を含む URL は許可しない
 */
function isZennUploadUrl(
  url: string,
  origins: readonly string[],
  pathRegex: RegExp
): boolean {
  // 型を通らない値（JavaScript から文字列を渡した場合など）は、許可する配信元なしとして扱う
  if (!Array.isArray(origins)) return false;

  const target = parseUrl(url);
  if (!target) return false;

  return origins.some((origin) => {
    const allowed = parseUrl(origin);
    if (!allowed) return false;
    if (allowed.protocol !== 'https:' && allowed.protocol !== 'http:') {
      return false;
    }
    // 配信元の指定も、URL の解釈で正規化される書き方（`..`、クエリ、フラグメント、認証情報、
    // 大文字のホスト、既定のポートなど）を受け付けない。`/a/..` のような接頭辞が
    // 意図より広い範囲を許可しないようにする
    const pathPrefix = allowed.pathname.replace(/\/+$/, '');
    if (origin.replace(/\/+$/, '') !== `${allowed.origin}${pathPrefix}`)
      return false;

    if (target.protocol !== allowed.protocol || target.host !== allowed.host)
      return false;

    if (!target.pathname.startsWith(`${pathPrefix}/`)) return false;

    const filePath = target.pathname.slice(pathPrefix.length);
    if (!pathRegex.test(filePath)) return false;

    // URL の解釈で正規化された部分（`..`、認証情報、空のクエリなど）が無いことを、
    // 入力の文字列と組み立て直した URL が一致することで確かめる
    return url === `${allowed.origin}${pathPrefix}${filePath}`;
  });
}

/**
 * Zennにアップロードした音声のURLか判定する
 * アップロード時にしか長さを制限できないため、外部の音声は埋め込めないようにする
 */
export function isZennAudioUrl(
  url: string,
  audioOrigins: readonly string[] = []
): boolean {
  return isZennUploadUrl(url, audioOrigins, AUDIO_PATH_REGEX);
}

/**
 * Zennにアップロードした動画のURLか判定する
 * アップロード時にしか長さや大きさを制限できないため、外部の動画は埋め込めないようにする
 */
export function isZennVideoUrl(
  url: string,
  videoOrigins: readonly string[] = []
): boolean {
  return isZennUploadUrl(url, videoOrigins, VIDEO_PATH_REGEX);
}

/** 相対パスで音声・動画を参照できるディレクトリ */
const LOCAL_FILE_PATH_PREFIX = '/files/';

/** 相対パスのセグメントに含められない文字（バックスラッシュ・%・クエリ・フラグメント・制御文字） */
// eslint-disable-next-line no-control-regex
const INVALID_LOCAL_PATH_SEGMENT_REGEX = /[\\%?#\u0000-\u001f\u007f]/;

/**
 * `/files/…/<名前><拡張子>` の相対パスを検証し、セグメントごとにパーセントエンコードした形を返す。
 * 許可しない形なら null を返す
 *
 * `@[audio](…)` や `@[video](…)` の中身は書いたままの文字列で渡されるため、日本語などのファイル名は
 * そのままでもパーセントエンコードしても書ける。どちらの書き方でも同じ結果になるように、
 * 一度だけデコードして検証し、エンコードし直す。
 * デコード後に `%` が残るパス（二重のエンコード）は、パスを受け取る側とデコードの回数が
 * 食い違わないように許可しない。
 * ファイル名は NFC に正規化する（macOS で作ったファイル名は NFD のことがあるため）
 */
function normalizeLocalFilePath(
  str: string,
  extension: '.m4a' | '.mp4'
): string | null {
  if (typeof str !== 'string') return null;
  if (!str.startsWith(LOCAL_FILE_PATH_PREFIX)) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(str);
  } catch (_) {
    return null; // 不正なパーセントエンコード
  }

  // デコードしてからセグメントに分けるため、`%2F` は区切りとして扱われ、
  // `..` や空のセグメントの検査に掛かる
  const segments = decoded.slice(LOCAL_FILE_PATH_PREFIX.length).split('/');
  const isValid = segments.every(
    (segment) =>
      segment !== '' &&
      segment !== '.' &&
      segment !== '..' &&
      !INVALID_LOCAL_PATH_SEGMENT_REGEX.test(segment)
  );
  if (!isValid) return null;
  if (!segments[segments.length - 1].endsWith(extension)) return null;

  try {
    return `${LOCAL_FILE_PATH_PREFIX}${segments
      .map((segment) => encodeURIComponent(segment.normalize('NFC')))
      .join('/')}`;
  } catch (_) {
    return null; // 対にならないサロゲートなど、エンコードできない文字
  }
}

/** `/files/…/<名前>.m4a` の相対パスを検証し、`<audio>` の src に出力する形を返す */
export function normalizeLocalAudioPath(str: string): string | null {
  return normalizeLocalFilePath(str, '.m4a');
}

/** `/files/…/<名前>.mp4` の相対パスを検証し、`<video>` の src に出力する形を返す */
export function normalizeLocalVideoPath(str: string): string | null {
  return normalizeLocalFilePath(str, '.mp4');
}

function parseUrl(str: string): URL | null {
  try {
    return new URL(str);
  } catch (_) {
    return null;
  }
}

/**
 * 参考: https://blueprintue.com/
 * 生成されるURLをもとに正規表現を定義した
 */

export function isBlueprintUEUrl(url: string): boolean {
  return /^https:\/\/blueprintue\.com\/render\/[-\w]+\/?$/.test(url);
}

/**
 * Figma URL バリデーション
 * Embed Kit 2.0 (embed.figma.com) と v1 (www.figma.com) の両方をサポート
 * 参考: https://developers.figma.com/docs/embeds/embed-kit-2.0/
 */
export function isFigmaUrl(url: string): boolean {
  return /^https:\/\/((www|embed)\.)?figma\.com\/(file|proto|design|board|slides|deck)\/([0-9a-zA-Z]{22,128})(?:\/[\w.?=&%-]+)?(?:\?[\w.?=&%-]+)?$/.test(
    url
  );
}

/**
 * Figma URL を Embed Kit 2.0 形式 (embed.figma.com) に変換する
 * - www.figma.com/file/... → embed.figma.com/design/...
 * - www.figma.com/proto/... → embed.figma.com/proto/...
 * - embed.figma.com/... → そのまま
 */
export function convertToFigmaEmbedUrl(url: string): string | null {
  if (!isFigmaUrl(url)) return null;

  try {
    const urlObj = new URL(url);
    const pathParts = urlObj.pathname.split('/').filter(Boolean);

    // pathParts: [type, fileKey, ...slugParts]
    const [type, fileKey, ...slugParts] = pathParts;

    if (!type || !fileKey) return null;

    // v1 → v2 変換: file → design
    const embedType = type === 'file' ? 'design' : type;

    // embed.figma.com 形式のURLを構築（slug があれば保持する）
    const embedPath = `/${embedType}/${fileKey}${
      slugParts.length ? `/${slugParts.join('/')}` : ''
    }`;
    const embedUrl = new URL(embedPath, 'https://embed.figma.com');

    // 既存のクエリパラメータをコピー
    urlObj.searchParams.forEach((value, key) => {
      embedUrl.searchParams.set(key, value);
    });

    // 旧パラメータ名 (embed_host) があれば削除し、embed-host=zenn を設定
    embedUrl.searchParams.delete('embed_host');
    embedUrl.searchParams.set('embed-host', 'zenn');

    return embedUrl.toString();
  } catch {
    return null;
  }
}
