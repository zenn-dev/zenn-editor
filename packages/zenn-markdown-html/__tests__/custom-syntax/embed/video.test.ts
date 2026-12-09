import { describe, test, expect } from 'vitest';
import { parse } from 'node-html-parser';
import markdownToHtml from '../../../src/index';
import {
  isZennVideoUrl,
  normalizeLocalVideoPath,
} from '../../../src/utils/url-matcher';

const videoOrigin = 'https://user-upload.zenn.studio';
const videoId = '0123456789abcdef0123456789abcdef';
const validUrl = `${videoOrigin}/video/${videoId}.mp4`;
const invalidUrlMessage = 'Zennにアップロードした動画のURLを指定してください';

describe('動画埋め込み要素のテスト', () => {
  const options = { videoEmbed: true, videoOrigins: [videoOrigin] };

  test('Zennにアップロードした動画は <video /> を生成する', async () => {
    const html = await markdownToHtml(`@[video](${validUrl})`, options);
    const video = parse(html).querySelector('span.embed-video video');

    expect(video?.attributes).toEqual(
      expect.objectContaining({
        src: validUrl,
        controls: '',
        preload: 'metadata',
        playsinline: '',
      })
    );
  });

  test('自動再生などの属性は出力しない', async () => {
    const html = await markdownToHtml(`@[video](${validUrl})`, options);
    const video = parse(html).querySelector('video');

    expect(video?.attributes).not.toHaveProperty('autoplay');
    expect(video?.attributes).not.toHaveProperty('loop');
    expect(video?.attributes).not.toHaveProperty('muted');
    expect(video?.attributes).not.toHaveProperty('poster');
  });

  test.each([
    ['外部ホスト', `https://example.com/video/${videoId}.mp4`],
    [
      'ホスト名の前方一致',
      `https://user-upload.zenn.studio.evil.example/video/${videoId}.mp4`,
    ],
    ['http', `http://user-upload.zenn.studio/video/${videoId}.mp4`],
    ['クエリ付き', `${validUrl}?x=1`],
    ['音声のパス', `${videoOrigin}/audio/${videoId}.m4a`],
    ['.m4a の拡張子', `${videoOrigin}/video/${videoId}.m4a`],
    ['.mov の拡張子', `${videoOrigin}/video/${videoId}.mov`],
    ['属性の挿入', `${validUrl}" autoplay="`],
  ])('%sのURLでは <video /> を生成しない', async (_name, url) => {
    const html = await markdownToHtml(`@[video](${url})`, options);

    expect(parse(html).querySelector('video')).toBeNull();
    expect(html).toContain(invalidUrlMessage);
  });

  describe('videoEmbed が有効でない場合', () => {
    test.each([
      ['オプションなし', undefined],
      ['videoOrigins だけを指定', { videoOrigins: [videoOrigin] }],
      [
        'videoEmbed が false',
        { videoEmbed: false, videoOrigins: [videoOrigin] },
      ],
    ])('%sでは <video /> を生成せずリンクにする', async (_name, opts) => {
      const html = await markdownToHtml(`@[video](${validUrl})`, opts);
      const root = parse(html);

      expect(root.querySelector('video')).toBeNull();
      expect(root.querySelector('a')?.attributes).toEqual(
        expect.objectContaining({
          href: validUrl,
          rel: 'noreferrer noopener nofollow',
          target: '_blank',
        })
      );
    });

    test.each([
      ['javascript スキーム', 'javascript:alert(1)'],
      ['大文字が混ざった javascript スキーム', 'JaVaScRiPt:alert(1)'],
      ['data スキーム', 'data:video/mp4;base64,AAAA'],
      ['スキームの省略', '//example.com/a.mp4'],
    ])('%sはリンクにしない', async (_name, url) => {
      const html = await markdownToHtml(`@[video](${url})`);
      const root = parse(html);

      expect(root.querySelector('video')).toBeNull();
      expect(root.querySelector('a')).toBeNull();
      expect(html).toContain('URLが不正です');
    });
  });

  test('videoOrigins を指定しない場合は <video /> を生成しない', async () => {
    const html = await markdownToHtml(`@[video](${validUrl})`, {
      videoEmbed: true,
    });

    expect(parse(html).querySelector('video')).toBeNull();
    expect(html).toContain(invalidUrlMessage);
  });
});

describe('音声と動画のオプションは独立している', () => {
  const audioUrl = `${videoOrigin}/audio/${videoId}.m4a`;

  test('audioEmbed だけでは @[video] を <video /> にしない', async () => {
    const html = await markdownToHtml(
      `@[video](${validUrl})\n\n@[video](/files/demo.mp4)`,
      {
        audioEmbed: true,
        audioOrigins: [videoOrigin],
        audioLocalPaths: true,
        videoOrigins: [videoOrigin],
        videoLocalPaths: true,
      }
    );

    expect(parse(html).querySelector('video')).toBeNull();
  });

  test('videoEmbed だけでは @[audio] を <audio /> にしない', async () => {
    const html = await markdownToHtml(
      `@[audio](${audioUrl})\n\n@[audio](/files/intro.m4a)`,
      {
        videoEmbed: true,
        videoOrigins: [videoOrigin],
        videoLocalPaths: true,
        audioOrigins: [videoOrigin],
        audioLocalPaths: true,
      }
    );

    expect(parse(html).querySelector('audio')).toBeNull();
  });

  test('videoLocalPaths では @[video] に音声のパスを書けない', async () => {
    const html = await markdownToHtml('@[video](/files/intro.m4a)', {
      videoEmbed: true,
      videoLocalPaths: true,
      audioEmbed: true,
      audioLocalPaths: true,
    });

    expect(parse(html).querySelector('video')).toBeNull();
    expect(parse(html).querySelector('audio')).toBeNull();
  });
});

describe('isZennVideoUrl', () => {
  const origins = [videoOrigin];

  test('許可した配信元の動画のURLは true を返す', () => {
    expect(isZennVideoUrl(validUrl, origins)).toBe(true);
  });

  test('配信元の末尾のスラッシュは無視する', () => {
    expect(isZennVideoUrl(validUrl, [`${videoOrigin}/`])).toBe(true);
  });

  test('複数の配信元のいずれかに当てはまれば true を返す', () => {
    expect(
      isZennVideoUrl(validUrl, ['https://other.example.com', videoOrigin])
    ).toBe(true);
  });

  test('videoOrigins が空・未指定なら false を返す', () => {
    expect(isZennVideoUrl(validUrl)).toBe(false);
    expect(isZennVideoUrl(validUrl, [])).toBe(false);
  });

  test.each([
    ['URLでない文字列', 'video.mp4'],
    ['外部ホスト', `https://example.com/video/${videoId}.mp4`],
    [
      'ホスト名の前方一致',
      `https://user-upload.zenn.studio.evil.example/video/${videoId}.mp4`,
    ],
    [
      'ホスト名の後方一致',
      `https://evil-user-upload.zenn.studio/video/${videoId}.mp4`,
    ],
    [
      '認証情報でホストを偽装',
      `https://user-upload.zenn.studio@evil.example/video/${videoId}.mp4`,
    ],
    [
      '認証情報付き',
      `https://user@user-upload.zenn.studio/video/${videoId}.mp4`,
    ],
    ['別のポート', `https://user-upload.zenn.studio:8443/video/${videoId}.mp4`],
    ['http', `http://user-upload.zenn.studio/video/${videoId}.mp4`],
    [
      '大文字のスキーム',
      `HTTPS://user-upload.zenn.studio/video/${videoId}.mp4`,
    ],
    ['大文字のホスト', `https://USER-UPLOAD.zenn.studio/video/${videoId}.mp4`],
    ['パスの遡り', `${videoOrigin}/images/../video/${videoId}.mp4`],
    ['video からの遡り', `${videoOrigin}/video/../video/${videoId}.mp4`],
    [
      'エンコードされたパスの遡り',
      `${videoOrigin}/images/%2e%2e/video/${videoId}.mp4`,
    ],
    ['エンコードされた文字', `${videoOrigin}/video/${videoId}%2emp4`],
    ['バックスラッシュ', `${videoOrigin}\\video\\${videoId}.mp4`],
    ['重複したスラッシュ', `${videoOrigin}//video/${videoId}.mp4`],
    ['video 以外のパス', `${videoOrigin}/images/${videoId}.mp4`],
    ['video より深いパス', `${videoOrigin}/video/a/${videoId}.mp4`],
    ['短いID', `${videoOrigin}/video/0123456789ab.mp4`],
    ['大文字のID', `${videoOrigin}/video/${videoId.toUpperCase()}.mp4`],
    ['別の拡張子', `${videoOrigin}/video/${videoId}.mp3`],
    ['クエリ付き', `${validUrl}?x=1`],
    ['空のクエリ', `${validUrl}?`],
    ['フラグメント付き', `${validUrl}#t=10`],
    ['空のフラグメント', `${validUrl}#`],
    ['前後の空白', ` ${validUrl}`],
    ['末尾の改行', `${validUrl}\n`],
    ['属性の挿入', `${validUrl}" autoplay="`],
    [
      '既定のポートの明示',
      `https://user-upload.zenn.studio:443/video/${videoId}.mp4`,
    ],
    ['全角のホスト', `https://ｕser-upload.zenn.studio/video/${videoId}.mp4`],
    [
      '末尾がドットのホスト',
      `https://user-upload.zenn.studio./video/${videoId}.mp4`,
    ],
    [
      'ホストの途中のタブ',
      `https://user-up\tload.zenn.studio/video/${videoId}.mp4`,
    ],
    ['スラッシュの省略', `https:user-upload.zenn.studio/video/${videoId}.mp4`],
    [
      'スラッシュの過多',
      `https:///user-upload.zenn.studio/video/${videoId}.mp4`,
    ],
    [
      'バックスラッシュと認証情報でホストを偽装',
      `https://evil.example\\@user-upload.zenn.studio/video/${videoId}.mp4`,
    ],
    ['エンコードされたパス', `${videoOrigin}/%61udio/${videoId}.mp4`],
    ['カレントディレクトリ', `${videoOrigin}/video/./${videoId}.mp4`],
    ['末尾のスラッシュ', `${validUrl}/`],
    ['末尾のNULL文字', `${validUrl}%00`],
  ])('%sは false を返す', (_name, url) => {
    expect(isZennVideoUrl(url, origins)).toBe(false);
  });

  test('videoOrigins が配列でなければ false を返す', () => {
    expect(isZennVideoUrl(validUrl, videoOrigin as unknown as string[])).toBe(
      false
    );
  });

  describe('配信元にパスの接頭辞を指定した場合', () => {
    const prefixed = ['http://localhost:8787/uploads/bucket'];

    test('接頭辞の下の動画のURLは true を返す', () => {
      expect(
        isZennVideoUrl(
          `http://localhost:8787/uploads/bucket/video/${videoId}.mp4`,
          prefixed
        )
      ).toBe(true);
    });

    test.each([
      ['接頭辞なし', `http://localhost:8787/video/${videoId}.mp4`],
      [
        '接頭辞の前方一致',
        `http://localhost:8787/uploads/bucket-evil/video/${videoId}.mp4`,
      ],
      [
        '接頭辞からの遡り',
        `http://localhost:8787/uploads/bucket/../other/video/${videoId}.mp4`,
      ],
      [
        '別のポート',
        `http://localhost:8788/uploads/bucket/video/${videoId}.mp4`,
      ],
    ])('%sは false を返す', (_name, url) => {
      expect(isZennVideoUrl(url, prefixed)).toBe(false);
    });
  });

  test.each([
    ['URLでない文字列', 'user-upload.zenn.studio'],
    ['http・https 以外', 'ftp://user-upload.zenn.studio'],
    ['クエリ付き', `${videoOrigin}?x=1`],
    ['空のクエリ付き', `${videoOrigin}/?`],
    ['空のフラグメント付き', `${videoOrigin}/#`],
    ['空の認証情報付き', 'https://@user-upload.zenn.studio'],
    ['パスの遡りを含む接頭辞', `${videoOrigin}/x/..`],
    ['大文字のホスト', 'https://USER-UPLOAD.zenn.studio'],
    ['既定のポートの明示', `${videoOrigin}:443`],
    ['認証情報付き', 'https://user@user-upload.zenn.studio'],
  ])('配信元が%sの場合は許可しない', (_name, origin) => {
    expect(isZennVideoUrl(validUrl, [origin])).toBe(false);
  });
});

describe('files ディレクトリの動画（videoLocalPaths）', () => {
  const options = {
    videoEmbed: true,
    videoOrigins: [videoOrigin],
    videoLocalPaths: true,
  };
  const encodedJapanese = '/files/%E6%97%A5%E6%9C%AC%E8%AA%9E.mp4';
  const videoSrc = async (path: string, opts: object = options) => {
    const html = await markdownToHtml(`@[video](${path})`, opts);
    return parse(html).querySelector('span.embed-video video')?.attributes.src;
  };

  test('相対パスを <video /> の src にそのまま出力する', async () => {
    const html = await markdownToHtml('@[video](/files/intro.mp4)', options);
    const video = parse(html).querySelector('span.embed-video video');

    expect(video?.attributes).toEqual({
      src: '/files/intro.mp4',
      controls: '',
      preload: 'metadata',
      playsinline: '',
    });
  });

  test('videoOrigins を指定しなくても相対パスを出力する', async () => {
    expect(
      await videoSrc('/files/intro.mp4', {
        videoEmbed: true,
        videoLocalPaths: true,
      })
    ).toBe('/files/intro.mp4');
  });

  test('サブディレクトリのパスを出力する', async () => {
    expect(await videoSrc('/files/ch1/intro.mp4')).toBe('/files/ch1/intro.mp4');
  });

  test.each([
    ['そのまま書いた日本語', '/files/日本語.mp4'],
    ['エンコードした日本語', encodedJapanese],
  ])('%sのファイル名は、エンコードした src になる', async (_name, path) => {
    expect(await videoSrc(path)).toBe(encodedJapanese);
  });

  test('NFD のファイル名は NFC に正規化する', async () => {
    const nfd = '\u304b\u3099'; // 「か」+ 結合文字の濁点
    const nfc = '\u304c'; // 「が」
    expect(nfd).not.toBe(nfc);

    expect(await videoSrc(`/files/${nfd}.mp4`)).toBe(
      `/files/${encodeURIComponent(nfc)}.mp4`
    );
  });

  test('空白を含むファイル名は %20 にエンコードする', async () => {
    expect(await videoSrc('/files/my%20intro.mp4')).toBe(
      '/files/my%20intro.mp4'
    );
  });

  test('許可した配信元の URL は従来どおり <video /> を生成する', async () => {
    expect(await videoSrc(validUrl)).toBe(validUrl);
  });

  test('videoLocalPaths を指定しなければ相対パスを出力しない', async () => {
    const html = await markdownToHtml('@[video](/files/intro.mp4)', {
      videoEmbed: true,
      videoOrigins: [videoOrigin],
    });

    expect(parse(html).querySelector('video')).toBeNull();
    expect(html).toContain(invalidUrlMessage);
  });

  test('videoEmbed が false なら videoLocalPaths を無視する', async () => {
    const html = await markdownToHtml('@[video](/files/intro.mp4)', {
      videoEmbed: false,
      videoLocalPaths: true,
    });

    expect(parse(html).querySelector('video')).toBeNull();
    expect(html).toContain('URLが不正です');
  });

  const invalidPaths: [string, string][] = [
    ['パスの遡り', '/files/../secret.mp4'],
    ['エンコードされたパスの遡り', '/files/%2e%2e/secret.mp4'],
    ['エンコードされたスラッシュでの遡り', '/files/a%2F..%2F..%2Fx.mp4'],
    ['二重のエンコード', '/files/a%252e.mp4'],
    ['不正なエンコード', '/files/%E6.mp4'],
    ['クエリ付き', '/files/intro.mp4?x=1'],
    ['エンコードされたクエリ', '/files/intro.mp4%3Fx=1.mp4'],
    ['フラグメント付き', '/files/intro.mp4#t=10'],
    ['別の拡張子', '/files/intro.mp3'],
    ['音声の拡張子', '/files/intro.m4a'],
    ['.mov の拡張子', '/files/intro.mov'],
    ['大文字の拡張子', '/files/intro.M4A'],
    ['images ディレクトリ', '/images/intro.mp4'],
    ['プロトコル相対 URL', '//evil.example/files/a.mp4'],
    ['重複したスラッシュ', '/files//a.mp4'],
    ['カレントディレクトリ', '/files/./a.mp4'],
    ['バックスラッシュ', '/files/..\\secret.mp4'],
    ['エンコードされたバックスラッシュ', '/files/..%5Csecret.mp4'],
    ['エンコードされた NULL 文字', '/files/a%00.mp4'],
    ['先頭のスラッシュなし', 'files/intro.mp4'],
    ['相対パス', '../files/intro.mp4'],
    ['エンコードされた files', '/%66iles/intro.mp4'],
    ['ファイル名なし', '/files/'],
  ];

  test.each(invalidPaths)('%sは <video /> を生成しない', async (_n, path) => {
    const html = await markdownToHtml(`@[video](${path})`, options);

    expect(parse(html).querySelector('video')).toBeNull();
    expect(html).toContain(invalidUrlMessage);
  });

  describe('normalizeLocalVideoPath', () => {
    test('正規形のパスを返す', () => {
      expect(normalizeLocalVideoPath('/files/intro.mp4')).toBe(
        '/files/intro.mp4'
      );
      expect(normalizeLocalVideoPath('/files/日本語.mp4')).toBe(
        encodedJapanese
      );
      expect(normalizeLocalVideoPath(encodedJapanese)).toBe(encodedJapanese);
    });

    test.each(invalidPaths)('%sは null を返す', (_name, path) => {
      expect(normalizeLocalVideoPath(path)).toBeNull();
    });

    test.each([
      ['改行', '/files/a\n.mp4'],
      ['対にならないサロゲート', '/files/\ud800.mp4'],
      ['文字列でない値', undefined as unknown as string],
    ])('%sは null を返す', (_name, path) => {
      expect(normalizeLocalVideoPath(path)).toBeNull();
    });
  });
});
