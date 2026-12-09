import { describe, expect, test } from 'vitest';
import markdownToHtml from 'zenn-markdown-html';
import { getMarkdownOptions } from '../../lib/markdown-options';

describe('getMarkdownOptions', () => {
  test('htmlEmbed を有効にする', () => {
    expect(getMarkdownOptions().htmlEmbed).toBe(true);
  });

  test('アップロードした音声の埋め込みを有効にする', () => {
    const options = getMarkdownOptions();

    expect(options.audioEmbed).toBe(true);
    expect(options.audioOrigins).toEqual(['https://user-upload.zenn.studio']);
  });

  test('アップロードした音声のURLを <audio /> に変換できる', async () => {
    const url =
      'https://user-upload.zenn.studio/audio/0123456789abcdef0123456789abcdef.m4a';
    const html = await markdownToHtml(`@[audio](${url})`, getMarkdownOptions());

    expect(html).toContain(`<audio controls preload="metadata" src="${url}">`);
  });

  test('files ディレクトリの音声のパスを <audio /> に変換できる', async () => {
    expect(getMarkdownOptions().audioLocalPaths).toBe(true);

    const html = await markdownToHtml(
      '@[audio](/files/intro.m4a)',
      getMarkdownOptions()
    );

    expect(html).toContain(
      '<audio controls preload="metadata" src="/files/intro.m4a">'
    );
  });

  test('アップロードした動画のURLを <video /> に変換できる', async () => {
    const options = getMarkdownOptions();
    expect(options.videoEmbed).toBe(true);
    expect(options.videoOrigins).toEqual(['https://user-upload.zenn.studio']);

    const url =
      'https://user-upload.zenn.studio/video/0123456789abcdef0123456789abcdef.mp4';
    const html = await markdownToHtml(`@[video](${url})`, options);

    expect(html).toContain(
      `<video controls preload="metadata" playsinline src="${url}">`
    );
  });

  test('files ディレクトリの動画のパスを <video /> に変換できる', async () => {
    expect(getMarkdownOptions().videoLocalPaths).toBe(true);

    const html = await markdownToHtml(
      '@[video](/files/demo.mp4)',
      getMarkdownOptions()
    );

    expect(html).toContain(
      '<video controls preload="metadata" playsinline src="/files/demo.mp4">'
    );
  });
});
