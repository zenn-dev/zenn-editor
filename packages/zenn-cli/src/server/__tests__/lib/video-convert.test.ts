import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  buildFfmpegArgs,
  findFfmpegInPath,
  isUploadableMp4,
  MAX_VIDEO_BYTES,
  prepareVideoForUpload,
  VideoInputError,
  type VideoConvertDependencies,
} from '../../lib/video-convert';

const fixtures = path.join(__dirname, '..', 'fixtures', 'video');
// H.264・320x180・1秒・タイトルのメタデータつき
const titledMp4 = path.join(fixtures, 'with-title-1s.mp4');
// H.264・1920x1080（長辺の上限を超える）
const largeMp4 = path.join(fixtures, '1920x1080.mp4');

describe('prepareVideoForUpload', () => {
  let directory: string;
  let findFfmpeg: ReturnType<
    typeof vi.fn<VideoConvertDependencies['findFfmpeg']>
  >;
  let runFfmpeg: ReturnType<
    typeof vi.fn<VideoConvertDependencies['runFfmpeg']>
  >;
  let dependencies: VideoConvertDependencies;

  // ffmpegの代わりに、用意したファイルを出力先（最後の引数）へ書く
  function ffmpegWrites(source: string, stderr = '') {
    runFfmpeg.mockImplementation(async (_ffmpegPath, args) => {
      await copyFile(source, args[args.length - 1]);
      return { code: 0, stderr };
    });
  }

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'zenn-video-test-'));
    findFfmpeg = vi.fn(async () => ({
      path: '/usr/local/bin/ffmpeg',
      excluded: false,
    }));
    runFfmpeg = vi.fn(async () => ({ code: 1, stderr: '' }));
    dependencies = { findFfmpeg, runFfmpeg };
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  describe('条件を満たすMP4', () => {
    test('ffmpegを使わずに詰め替える', async () => {
      const video = await prepareVideoForUpload(titledMp4, dependencies);

      expect(video.converted).toBe(false);
      expect(video.trimmed).toBe(false);
      expect(video.contentType).toBe('video/mp4');
      expect(await isUploadableMp4(video.bytes)).toBe(true);
      expect(findFfmpeg).not.toHaveBeenCalled();
      expect(runFfmpeg).not.toHaveBeenCalled();
    });

    test('メタデータを出力に含めない', async () => {
      const source = await readFile(titledMp4);
      expect(source.includes('secret title')).toBe(true);

      const video = await prepareVideoForUpload(titledMp4, dependencies);

      const output = Buffer.from(video.bytes);
      expect(output.includes('secret title')).toBe(false);
      expect(output.includes('udta')).toBe(false);
    });

    test('詰め替えたMP4をもう一度通しても同じバイト列になる', async () => {
      const first = await prepareVideoForUpload(titledMp4, dependencies);
      const file = path.join(directory, 'again.mp4');
      await writeFile(file, first.bytes);

      const second = await prepareVideoForUpload(file, dependencies);

      expect(Buffer.from(second.bytes).equals(Buffer.from(first.bytes))).toBe(
        true
      );
    });
  });

  describe('ffmpegでの変換', () => {
    test('条件を満たさない動画はffmpegで変換してから詰め替える', async () => {
      ffmpegWrites(titledMp4);

      const video = await prepareVideoForUpload(largeMp4, dependencies);

      expect(video.converted).toBe(true);
      expect(video.trimmed).toBe(false);
      expect(await isUploadableMp4(video.bytes)).toBe(true);
      expect(Buffer.from(video.bytes).includes('secret title')).toBe(false);
      const [ffmpegPath, args] = runFfmpeg.mock.calls[0];
      expect(ffmpegPath).toBe('/usr/local/bin/ffmpeg');
      expect(args[args.indexOf('-i') + 1]).toBe(largeMp4);
      expect(args[args.indexOf('-f') + 1]).toBe('mov');
    });

    test.each([
      [
        'WebM・Matroska',
        [0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0],
        'matroska',
      ],
      ['AVI', [...Buffer.from('RIFF\0\0\0\0AVI ')], 'avi'],
      ['QuickTime', [0, 0, 0, 0x14, ...Buffer.from('ftypqt  ')], 'mov'],
    ])(
      '%sは、先頭のバイトから決めた形式をffmpegに指定する',
      async (_name, bytes, format) => {
        const file = path.join(directory, 'input.bin');
        await writeFile(file, Buffer.from(bytes));
        ffmpegWrites(titledMp4);

        await prepareVideoForUpload(file, dependencies);

        const args = runFfmpeg.mock.calls[0][1];
        expect(args[args.indexOf('-f') + 1]).toBe(format);
      }
    );

    test('制限時間を超えて打ち切られたらエラーにする', async () => {
      runFfmpeg.mockResolvedValue({ code: null, stderr: '', timedOut: true });

      const error = await prepareVideoForUpload(largeMp4, dependencies).catch(
        (e) => e
      );

      expect(error).toBeInstanceOf(VideoInputError);
      expect(error.message).toContain('10分');
    });

    test('入力の長さが30秒を超えていれば trimmed を true にする', async () => {
      ffmpegWrites(
        titledMp4,
        "Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'in.mp4':\n  Duration: 00:01:05.12, start: 0.000000, bitrate: 900 kb/s\n"
      );

      const video = await prepareVideoForUpload(largeMp4, dependencies);

      expect(video.trimmed).toBe(true);
    });

    test('入力と出力は絶対パスで渡す', async () => {
      // `-` で始まる相対パスが、ffmpegのオプションとして解釈されないようにする
      const name = '-version.mp4';
      await copyFile(largeMp4, path.join(directory, name));
      vi.spyOn(process, 'cwd').mockReturnValue(directory);
      ffmpegWrites(titledMp4);

      try {
        await prepareVideoForUpload(name, dependencies);
      } finally {
        vi.restoreAllMocks();
      }

      const args = runFfmpeg.mock.calls[0][1];
      const inputPath = args[args.indexOf('-i') + 1];
      expect(inputPath).toBe(path.join(directory, name));
      expect(path.isAbsolute(args[args.length - 1])).toBe(true);
    });

    test('変換の途中のファイルを残さない', async () => {
      let workDirectory = '';
      runFfmpeg.mockImplementation(async (_ffmpegPath, args) => {
        workDirectory = path.dirname(args[args.length - 1]);
        await copyFile(titledMp4, args[args.length - 1]);
        return { code: 0, stderr: '' };
      });

      await prepareVideoForUpload(largeMp4, dependencies);

      await expect(readdir(workDirectory)).rejects.toThrow();
    });

    test('ffmpegが見つからなければ、導入の方法を案内して変換しない', async () => {
      findFfmpeg.mockResolvedValue({ path: null, excluded: false });

      const error = await prepareVideoForUpload(largeMp4, dependencies).catch(
        (e) => e
      );

      expect(error).toBeInstanceOf(VideoInputError);
      expect(error.message).toContain('ffmpeg');
      expect(runFfmpeg).not.toHaveBeenCalled();
    });

    test('使わなかったffmpegがあれば、未導入とは別の案内をする', async () => {
      findFfmpeg.mockResolvedValue({ path: null, excluded: false });
      const notInstalled = await prepareVideoForUpload(
        largeMp4,
        dependencies
      ).catch((e) => e);
      findFfmpeg.mockResolvedValue({ path: null, excluded: true });
      const excluded = await prepareVideoForUpload(
        largeMp4,
        dependencies
      ).catch((e) => e);

      expect(excluded).toBeInstanceOf(VideoInputError);
      expect(excluded.message).not.toBe(notInstalled.message);
      expect(runFfmpeg).not.toHaveBeenCalled();
    });

    test('ffmpegが失敗したらエラーにする', async () => {
      runFfmpeg.mockResolvedValue({
        code: 1,
        stderr: 'line1\nUnknown encoder \u001b[31mlibx264\n',
      });

      const error = await prepareVideoForUpload(largeMp4, dependencies).catch(
        (e) => e
      );

      expect(error).toBeInstanceOf(VideoInputError);
      // 端末の制御文字は表示しない
      expect(error.message).not.toContain('\u001b');
    });

    test('ffmpegを起動できなければエラーにする', async () => {
      runFfmpeg.mockRejectedValue(new Error('spawn EACCES'));

      await expect(
        prepareVideoForUpload(largeMp4, dependencies)
      ).rejects.toBeInstanceOf(VideoInputError);
    });

    test('変換後も条件を満たさなければエラーにする', async () => {
      ffmpegWrites(largeMp4);

      await expect(
        prepareVideoForUpload(largeMp4, dependencies)
      ).rejects.toBeInstanceOf(VideoInputError);
    });
  });

  describe('受け付けない入力', () => {
    test.each([
      ['プレイリスト', Buffer.from('#EXTM3U\n#EXTINF:10,\n/etc/passwd\n')],
      ['連結の指定', Buffer.from("ffconcat version 1.0\nfile '/etc/passwd'\n")],
      ['空のファイル', Buffer.alloc(0)],
      [
        '画像',
        Buffer.from([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
        ]),
      ],
    ])('%sは、拡張子が動画でもffmpegに渡さない', async (_name, bytes) => {
      const file = path.join(directory, 'input.mp4');
      await writeFile(file, bytes);

      await expect(
        prepareVideoForUpload(file, dependencies)
      ).rejects.toBeInstanceOf(VideoInputError);
      expect(runFfmpeg).not.toHaveBeenCalled();
    });

    test.each([
      ['HEICの画像', 'heic'],
      ['AVIFの画像', 'avif'],
      ['音声だけのm4a', 'M4A '],
    ])('%sはffmpegに渡さない', async (_name, brand) => {
      const file = path.join(directory, 'input.mp4');
      await writeFile(
        file,
        Buffer.concat([
          Buffer.from([0, 0, 0, 0x18]),
          Buffer.from(`ftyp${brand}`, 'latin1'),
          Buffer.alloc(12),
        ])
      );

      await expect(
        prepareVideoForUpload(file, dependencies)
      ).rejects.toBeInstanceOf(VideoInputError);
      expect(runFfmpeg).not.toHaveBeenCalled();
    });

    test('存在しないファイルやディレクトリはエラーにする', async () => {
      await expect(
        prepareVideoForUpload(path.join(directory, 'none.mp4'), dependencies)
      ).rejects.toBeInstanceOf(VideoInputError);
      await expect(
        prepareVideoForUpload(directory, dependencies)
      ).rejects.toBeInstanceOf(VideoInputError);
      expect(runFfmpeg).not.toHaveBeenCalled();
    });
  });
});

describe('isUploadableMp4', () => {
  test('長辺が1280pxを超えるMP4は false を返す', async () => {
    expect(await isUploadableMp4(await readFile(largeMp4))).toBe(false);
  });

  test('8MBを超えるデータやMP4でないデータは false を返す', async () => {
    expect(await isUploadableMp4(Buffer.alloc(MAX_VIDEO_BYTES + 1))).toBe(
      false
    );
    expect(await isUploadableMp4(Buffer.from('not a video'))).toBe(false);
  });
});

describe('buildFfmpegArgs', () => {
  test('入力は -i の直後に、出力は最後に、そのままの文字列で渡す', () => {
    const input = '/tmp/a b; rm -rf $(x).mov';
    const args = buildFfmpegArgs(input, '/tmp/out.mp4', 'mov');

    expect(args[args.indexOf('-i') + 1]).toBe(input);
    expect(args[args.length - 1]).toBe('/tmp/out.mp4');
    expect(args.filter((arg) => arg === '-i')).toHaveLength(1);
  });

  test('入力の形式と読み込み元の制限は、入力より前に指定する', () => {
    const args = buildFfmpegArgs('/tmp/in.mkv', '/tmp/out.mp4', 'matroska');
    const inputIndex = args.indexOf('-i');
    const valueBeforeInput = (name: string) => {
      const index = args.indexOf(name);
      return index >= 0 && index < inputIndex ? args[index + 1] : undefined;
    };

    expect(valueBeforeInput('-f')).toBe('matroska');
    expect(valueBeforeInput('-protocol_whitelist')).toBe('file');
    expect(args).toContain('-nostdin');
  });

  test('先頭30秒の、最初の映像と音声だけを、メタデータなしで出力する', () => {
    const args = buildFfmpegArgs('/tmp/in.mp4', '/tmp/out.mp4', 'mov');
    const valuesOf = (name: string) =>
      args.flatMap((arg, index) => (arg === name ? [args[index + 1]] : []));

    expect(valuesOf('-t')).toEqual(['30']);
    expect(valuesOf('-map')).toEqual(['0:v:0', '0:a:0?']);
    expect(valuesOf('-map_metadata')).toEqual(['-1']);
    expect(valuesOf('-map_chapters')).toEqual(['-1']);
    expect(valuesOf('-c:v')).toEqual(['libx264']);
    expect(valuesOf('-c:a')).toEqual(['aac']);
  });

  test('大きさを変えるフィルタの後で、画素を正方形にする', () => {
    const args = buildFfmpegArgs('/tmp/in.mp4', '/tmp/out.mp4', 'mov');
    const filters = args[args.indexOf('-vf') + 1].split(
      /,(?![^']*'(?:[^']*'[^']*')*[^']*$)/
    );
    const lastScale = filters.findLastIndex((filter) =>
      filter.startsWith('scale=')
    );

    expect(lastScale).toBeGreaterThanOrEqual(0);
    expect(filters.indexOf('setsar=1', lastScale)).toBeGreaterThan(lastScale);
  });

  test('フレームレートの上限は、フィルタの式ではなく出力のオプションで指定する', () => {
    // fpsフィルターの式は ffmpeg 4.4 では書けず、変換が必ず失敗する
    const args = buildFfmpegArgs('/tmp/in.mp4', '/tmp/out.mp4', 'mov');
    const inputIndex = args.indexOf('-i');
    const fpsmaxIndex = args.indexOf('-fpsmax');

    expect(fpsmaxIndex).toBeGreaterThan(inputIndex);
    expect(fpsmaxIndex).toBeLessThan(args.length - 2);
    expect(args[fpsmaxIndex + 1]).toBe('30');
    expect(args[args.indexOf('-vf') + 1]).not.toMatch(/(^|,)fps=/);
  });
});

describe('findFfmpegInPath', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'zenn-ffmpeg-test-'));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  });

  async function executable(dir: string, name: string) {
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, name);
    await writeFile(file, '');
    await chmod(file, 0o755);
    return file;
  }

  const name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';

  test('PATHの絶対パスのディレクトリから探す', async () => {
    const bin = path.join(directory, 'bin');
    const expected = await executable(bin, name);

    const found = await findFfmpegInPath({
      PATH: [path.join(directory, 'empty'), bin].join(path.delimiter),
    });

    expect(found).toEqual({ path: expected, excluded: false });
  });

  test('カレントディレクトリや相対パスのディレクトリにあるものは使わない', async () => {
    await executable(directory, name);
    await executable(path.join(directory, 'relative'), name);
    vi.spyOn(process, 'cwd').mockReturnValue(directory);

    const found = await findFfmpegInPath({
      PATH: ['', '.', 'relative'].join(path.delimiter),
    });

    expect(found).toEqual({ path: null, excluded: false });
  });

  test('node_modules の中にあるものは使わない', async () => {
    // npx などは、作業ディレクトリや祖先の node_modules/.bin をPATHの先頭に足す
    const bin = path.join(directory, 'node_modules', '.bin');
    await executable(bin, name);

    expect(await findFfmpegInPath({ PATH: bin })).toEqual({
      path: null,
      excluded: true,
    });
  });

  test('作業ディレクトリの中にあるものは、絶対パスで指定されていても使わない', async () => {
    const bin = path.join(directory, 'tools');
    await executable(bin, name);
    vi.spyOn(process, 'cwd').mockReturnValue(directory);

    expect(await findFfmpegInPath({ PATH: bin })).toEqual({
      path: null,
      excluded: true,
    });
  });

  test('PATHのディレクトリが node_modules の中なら、リンク先が外でも使わない', async (context) => {
    const real = await executable(path.join(directory, 'pkg'), name);
    const bin = path.join(directory, 'node_modules', '.bin');
    await mkdir(bin, { recursive: true });
    try {
      await symlink(real, path.join(bin, name));
    } catch {
      return context.skip();
    }
    // 実体もリンクも含まないディレクトリで実行する
    const elsewhere = path.join(directory, 'elsewhere');
    await mkdir(elsewhere);
    vi.spyOn(process, 'cwd').mockReturnValue(elsewhere);

    const found = await findFfmpegInPath({ PATH: bin });

    expect(found.path).toBeNull();
    expect(found.excluded).toBe(true);
  });

  test('PATHのディレクトリが作業ディレクトリの中なら、リンク先が外でも使わない', async (context) => {
    const real = await executable(path.join(directory, 'outside'), name);
    const work = path.join(directory, 'work');
    const bin = path.join(work, 'tools');
    await mkdir(bin, { recursive: true });
    try {
      await symlink(real, path.join(bin, name));
    } catch {
      return context.skip();
    }
    vi.spyOn(process, 'cwd').mockReturnValue(work);

    expect(await findFfmpegInPath({ PATH: bin })).toEqual({
      path: null,
      excluded: true,
    });
  });

  test('PATHになければ null を返す', async () => {
    const none = { path: null, excluded: false };
    expect(await findFfmpegInPath({ PATH: directory })).toEqual(none);
    expect(await findFfmpegInPath({})).toEqual(none);
  });
});
