import type { MarkdownOptions } from './types';

import { md } from './utils/markdown-it';
import {
  sanitizeEmbedToken,
  generateEmbedServerIframe,
} from './utils/embed-helper';
import {
  isGistUrl,
  isTweetUrl,
  isGithubUrl,
  isStackblitzUrl,
  isCodesandboxUrl,
  isCodepenUrl,
  isJsfiddleUrl,
  isBlueprintUEUrl,
  isZennAudioUrl,
  isZennVideoUrl,
  normalizeLocalAudioPath,
  normalizeLocalVideoPath,
  convertToFigmaEmbedUrl,
  isValidHttpUrl,
  isDocswellUrl,
  extractYoutubeVideoParameters,
  extractDocswellEmbedUrl,
} from './utils/url-matcher';

/* 埋め込み要素の種別 */
export type EmbedType =
  | 'youtube'
  | 'slideshare'
  | 'speakerdeck'
  | 'jsfiddle'
  | 'docswell'
  | 'codepen'
  | 'codesandbox'
  | 'stackblitz'
  | 'tweet'
  | 'blueprintue'
  | 'figma'
  | 'audio'
  | 'video'
  | 'card'
  | 'gist'
  | 'github'
  | 'mermaid';

/**
 * embedサーバーで表示する埋め込み要素の種別
 * `html` は ```html-embed のコードブロック専用のため、`EmbedType` には含めない
 * (`EmbedType` に含めると `@[html](...)` 記法でも埋め込めてしまう)
 */
export type EmbedServerType =
  Extract<EmbedType, 'tweet' | 'card' | 'mermaid' | 'github' | 'gist'> | 'html';

/** 埋め込み要素のHTMLを生成する関数 */
export type EmbedGenerator = (str: string, options?: MarkdownOptions) => string;
export type EmbedGeneratorList = Record<EmbedType, EmbedGenerator>;

/** 埋め込み要素のHTMLを生成する関数をまとめたオブジェクト */
export const embedGenerators: Readonly<EmbedGeneratorList> = {
  youtube(str) {
    const params = extractYoutubeVideoParameters(str) || { videoId: str };

    if (!params.videoId.match(/^[a-zA-Z0-9_-]+$/)) {
      return 'YouTubeのvideoIDが不正です';
    }

    const escapedVideoId = md.utils.escapeHtml(params.videoId);
    const time = Math.min(Number(params.start || 0), 48 * 60 * 60); // 48時間以内
    const startQuery = time ? `?start=${time}` : '';

    return `<span class="embed-block embed-youtube"><iframe src="https://www.youtube-nocookie.com/embed/${escapedVideoId}${startQuery}" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe></span>`;
  },
  slideshare(key) {
    if (!key?.match(/^[a-zA-Z0-9_-]+$/)) {
      return 'Slide Shareのkeyが不正です';
    }
    return `<span class="embed-block embed-slideshare"><iframe src="https://www.slideshare.net/slideshow/embed_code/key/${md.utils.escapeHtml(
      key
    )}" scrolling="no" allowfullscreen loading="lazy"></iframe></span>`;
  },
  speakerdeck(str) {
    if (!str?.match(/^[a-zA-Z0-9_-]+(?:\?slide=\d+)?$/)) {
      return 'Speaker Deckのkeyが不正です';
    }

    const [key, slideParamStr] = str.split('?');
    const slideQuery = slideParamStr ? `?${slideParamStr}` : '';

    return `<span class="embed-block embed-speakerdeck"><iframe src="https://speakerdeck.com/player/${md.utils.escapeHtml(
      key
    )}${md.utils.escapeHtml(slideQuery)}" scrolling="no" allowfullscreen allow="encrypted-media" loading="lazy"></iframe></span>`;
  },
  docswell(str) {
    const errorMessage = 'DocswellのスライドURLが不正です';
    if (!isDocswellUrl(str)) {
      return errorMessage;
    }
    const slideUrl = extractDocswellEmbedUrl(str);
    if (!slideUrl) {
      return errorMessage;
    }
    return `<span class="embed-block embed-docswell"><iframe src="${slideUrl}" allowfullscreen="true" class="docswell-iframe" width="100%" style="border: 1px solid #ccc; display: block; margin: 0px auto; padding: 0px; aspect-ratio: 16/9"></iframe></span>`;
  },
  jsfiddle(str) {
    if (!isJsfiddleUrl(str)) {
      return 'jsfiddleのURLが不正です';
    }
    // URLを~/embedded/とする
    // ※ すでにembeddedもしくはembedが含まれるURLが入力されている場合は、そのままURLを使用する。
    let url = str;
    if (!url.includes('embed')) {
      url = url.endsWith('/') ? `${url}embedded/` : `${url}/embedded/`;
    }
    return `<span class="embed-block embed-jsfiddle"><iframe src="${sanitizeEmbedToken(
      url
    )}" scrolling="no" frameborder="no" loading="lazy"></iframe></span>`;
  },
  codepen(str) {
    if (!isCodepenUrl(str)) {
      return 'CodePenのURLが不正です';
    }
    const url = new URL(str.replace('/pen/', '/embed/'));
    url.searchParams.set('embed-version', '2');
    return `<span class="embed-block embed-codepen"><iframe src="${sanitizeEmbedToken(
      url.toString()
    )}" scrolling="no" frameborder="no" loading="lazy"></iframe></span>`;
  },
  codesandbox(str) {
    if (!isCodesandboxUrl(str)) {
      return '「https://codesandbox.io/embed/」から始まる正しいURLを入力してください';
    }
    // パフォーマンスのため、自動実行を抑止するclick-to-load(runonclick=1)を一律強制する。
    // runonclickが既に指定されている場合はrunonclick=1に上書きし、無ければ付与する。
    const url = /[?&]runonclick=/.test(str)
      ? str.replace(/([?&]runonclick=)[^&]*/, (_match, prefix) => `${prefix}1`)
      : str + (str.includes('?') ? '&runonclick=1' : '?runonclick=1');
    return `<span class="embed-block embed-codesandbox"><iframe src="${sanitizeEmbedToken(
      url
    )}" style="width:100%;height:500px;border:none;overflow:hidden;" allow="accelerometer; ambient-light-sensor; camera; encrypted-media; geolocation; gyroscope; hid; microphone; midi; payment; usb; vr; xr-spatial-tracking" loading="lazy" sandbox="allow-modals allow-forms allow-popups allow-scripts allow-same-origin"></iframe></span>`;
  },
  stackblitz(str) {
    if (!isStackblitzUrl(str)) {
      return 'StackBlitzのembed用のURLを指定してください';
    }
    // パフォーマンスのため、自動実行を抑止するclick-to-load(ctl=1)を一律強制する。
    // ctlが既に指定されている場合はctl=1に上書きし、無ければ付与する。
    const url = /[?&]ctl=/.test(str)
      ? str.replace(/([?&]ctl=)[^&]*/, (_match, prefix) => `${prefix}1`)
      : str + (str.includes('?') ? '&ctl=1' : '?ctl=1');
    return `<span class="embed-block embed-stackblitz"><iframe src="${sanitizeEmbedToken(
      url
    )}" scrolling="no" frameborder="no" loading="lazy"></iframe></span>`;
  },
  blueprintue(str) {
    if (!isBlueprintUEUrl(str))
      return '「https://blueprintue.com/render/」から始まる正しいURLを指定してください';
    return `<span class="embed-block embed-blueprintue"><iframe src="${sanitizeEmbedToken(
      str
    )}" width="100%" style="aspect-ratio: 16/9" scrolling="no" frameborder="no" loading="lazy" allowfullscreen></iframe></span>`;
  },
  figma(str: string) {
    const embedUrl = convertToFigmaEmbedUrl(str);
    if (!embedUrl) return '埋め込みに対応しているFigma URLを指定してください';
    return `<span class="embed-block embed-figma"><iframe src="${sanitizeEmbedToken(
      embedUrl
    )}" width="100%" style="aspect-ratio: 16/9" scrolling="no" frameborder="no" loading="lazy" allowfullscreen></iframe></span>`;
  },
  audio(str, options) {
    // 音声を表示する場所は呼び出し側が決めるため、有効にしたときだけ <audio> を出力する
    if (!options?.audioEmbed) {
      return isValidHttpUrl(str) ? generateFallbackLink(str) : 'URLが不正です';
    }
    // 相対パスは、呼び出し側が差し替えるか配信する場合にだけ出力する
    const localPath = options.audioLocalPaths
      ? normalizeLocalAudioPath(str)
      : null;
    if (!localPath && !isZennAudioUrl(str, options.audioOrigins))
      return 'Zennにアップロードした音声のURLを指定してください';
    return `<span class="embed-block embed-audio"><audio controls preload="metadata" src="${sanitizeEmbedToken(
      localPath ?? str
    )}"></audio></span>`;
  },
  video(str, options) {
    // 動画を表示する場所は呼び出し側が決めるため、有効にしたときだけ <video> を出力する
    if (!options?.videoEmbed) {
      return isValidHttpUrl(str) ? generateFallbackLink(str) : 'URLが不正です';
    }
    // 相対パスは、呼び出し側が差し替えるか配信する場合にだけ出力する
    const localPath = options.videoLocalPaths
      ? normalizeLocalVideoPath(str)
      : null;
    if (!localPath && !isZennVideoUrl(str, options.videoOrigins))
      return 'Zennにアップロードした動画のURLを指定してください';
    // playsinline は、iOS の Safari が再生時に全画面へ切り替えないようにするため
    return `<span class="embed-block embed-video"><video controls preload="metadata" playsinline src="${sanitizeEmbedToken(
      localPath ?? str
    )}"></video></span>`;
  },

  // 以下は埋め込みサーバーが絡む要素。
  // embedOrigin が指定されていれば埋め込みサーバーを iframe で表示、
  // なければデフォルトの挙動(リンクの表示など)を行います。

  card(str, options) {
    if (!isValidHttpUrl(str)) return 'URLが不正です';
    if (options?.embedOrigin)
      return generateEmbedServerIframe('card', str, options.embedOrigin);

    return generateFallbackLink(str);
  },
  tweet(str, options) {
    if (!isTweetUrl(str)) return 'ツイートページのURLを指定してください';
    if (options?.embedOrigin)
      return generateEmbedServerIframe('tweet', str, options.embedOrigin);

    return generateFallbackLink(str);
  },
  gist(str, options) {
    /**
     * gistのURL は
     * - https://gist.github.com/foo/bar.json
     * - https://gist.github.com/foo/bar.json?file=example.js
     * のような形式
     */
    if (!isGistUrl(str)) return 'GitHub GistのページURLを指定してください';
    if (options?.embedOrigin)
      return generateEmbedServerIframe('gist', str, options.embedOrigin);

    return generateFallbackLink(str);
  },
  github(str, options) {
    if (!isGithubUrl(str))
      return 'GitHub のファイルURLまたはパーマリンクを指定してください';
    if (options?.embedOrigin)
      return generateEmbedServerIframe('github', str, options.embedOrigin);

    return generateFallbackLink(str);
  },
  mermaid(str, options) {
    if (options?.embedOrigin)
      return generateEmbedServerIframe('mermaid', str, options.embedOrigin);

    // エスケープ処理しておく
    const src = md.utils.escapeHtml(str);

    // ブラウザじゃないと mermaid はレンダリングできないので、Node.jsで描画するときはコードブロックのまま出力する
    return `<div class="code-block-container"><pre><code>${src}</code></pre></div>`;
  },
} as const;

/**
 * 埋め込みサーバーを使わない場合のリンクを生成する
 * URL はユーザーの入力値なので、属性値とテキストの両方でエスケープする
 */
function generateFallbackLink(url: string): string {
  const escapedUrl = md.utils.escapeHtml(url);
  return `<a href="${escapedUrl}" rel="noreferrer noopener nofollow" target="_blank">${escapedUrl}</a>`;
}

/** 埋め込み要素の種別配列 */
export const embedKeys = Object.keys(embedGenerators) as EmbedType[];
