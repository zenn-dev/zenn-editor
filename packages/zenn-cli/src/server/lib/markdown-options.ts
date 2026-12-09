import markdownToHtml from 'zenn-markdown-html';

type MarkdownOptions = NonNullable<Parameters<typeof markdownToHtml>[1]>;

/** `zenn file upload` でアップロードした音声・動画の配信元 */
const UPLOAD_ORIGINS = ['https://user-upload.zenn.studio'];

/** プレビューで記事・チャプターを HTML に変換するときのオプションを返す */
export function getMarkdownOptions(): MarkdownOptions {
  return {
    embedOrigin: process.env.VITE_EMBED_SERVER_ORIGIN,
    htmlEmbed: true,
    audioEmbed: true,
    audioOrigins: UPLOAD_ORIGINS,
    // `files` ディレクトリの音声・動画（`@[audio](/files/…)` など）は、プレビューサーバーが配信する
    audioLocalPaths: true,
    videoEmbed: true,
    videoOrigins: UPLOAD_ORIGINS,
    videoLocalPaths: true,
  };
}
