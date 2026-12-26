// Phase 0 검증용 테스트 패키지를 만든다. (macOS 전용: sips로 JPEG 변환)
// 실행: npm run make:test-zip
//
// 사진마다 파일 번호와 다른 '확인 코드' 3자리를 크게 그려 넣는다.
// ChatGPT가 코드를 정확히 읽어 내면 ZIP 안의 사진을 실제로 열어 봤다는 뜻이다.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { buildGptPackages } from '../src/features/gpt-handoff/build-package';

const COUNT = 48;
const OUT = 'phase0-test';
const TMP = join(OUT, '.tmp');
const W = 800;
const H = 600;

const FONT: Record<string, string[]> = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
};

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

function drawImage(code: string, index: number): Buffer {
  const px = Buffer.alloc(W * H * 3);
  const bg = hslToRgb((index * 47) % 360, 0.6, 0.55);
  const rect = (x0: number, y0: number, w: number, h: number, c: [number, number, number]) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const o = (y * W + x) * 3;
        px[o] = c[0];
        px[o + 1] = c[1];
        px[o + 2] = c[2];
      }
    }
  };
  rect(0, 0, W, H, bg);
  const S = 28;
  const textW = code.length * 5 * S + (code.length - 1) * S;
  const textH = 7 * S;
  const x0 = Math.floor((W - textW) / 2);
  const y0 = Math.floor((H - textH) / 2);
  rect(x0 - 2 * S, y0 - 2 * S, textW + 4 * S, textH + 4 * S, [0, 0, 0]);
  [...code].forEach((ch, ci) => {
    FONT[ch].forEach((row, ry) => {
      [...row].forEach((bit, rx) => {
        if (bit === '1') rect(x0 + ci * 6 * S + rx * S, y0 + ry * S, S, S, [255, 255, 255]);
      });
    });
  });
  return encodePng(px);
}

function encodePng(rgb: Buffer): Buffer {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) rgb.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 매번 같은 결과가 나오도록 고정된 난수로, 파일 번호와 겹치지 않는 서로 다른 코드를 만든다. */
function makeCodes(): string[] {
  let seed = 20261224;
  const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0);
  const used = new Set<number>();
  const codes: string[] = [];
  while (codes.length < COUNT) {
    const code = 100 + (next() % 900);
    if (used.has(code) || code === codes.length + 1) continue;
    used.add(code);
    codes.push(String(code));
  }
  return codes;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(TMP, { recursive: true });
mkdirSync(join(OUT, '분할'), { recursive: true });

const codes = makeCodes();
const jpegs = new Map<string, ArrayBuffer>();
codes.forEach((code, i) => {
  const png = join(TMP, `${i + 1}.png`);
  const jpg = join(TMP, `${i + 1}.jpg`);
  writeFileSync(png, drawImage(code, i));
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', png, '--out', jpg], { stdio: 'ignore' });
  const buf = readFileSync(jpg);
  jpegs.set(`p${i + 1}`, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
});

const base = {
  project: {
    id: '00000000-0000-4000-8000-000000000001',
    name: '고잉돌테스트',
    memoMode: 'in-chat' as const,
    digits: 3,
    postType: 'story' as const,
    memo: '',
    keywords: '',
    campaignGuide: '',
  },
  photos: codes.map((_, i) => ({
    meta: { id: `p${i + 1}`, mimeType: 'image/jpeg', width: W, height: H },
    number: i + 1,
  })),
  guides: [],
  image: { maxEdge: 0, quality: 0.85, unifyJpeg: false },
  io: {
    loadPhoto: async (id: string) => jpegs.get(id)!,
    toJpeg: async () => {
      throw new Error('테스트 패키지는 변환하지 않습니다.');
    },
  },
};

const single = await buildGptPackages({ ...base, requestId: 'req-001', batchSize: null });
const split = await buildGptPackages({ ...base, requestId: 'req-001', batchSize: 10 });
for (const f of single.files) writeFileSync(join(OUT, f.name), Buffer.from(await f.blob.arrayBuffer()));
for (const f of split.files) writeFileSync(join(OUT, '분할', f.name), Buffer.from(await f.blob.arrayBuffer()));

const answer = `# Phase 0 테스트 — 정답표

이 파일은 ChatGPT에 올리지 않습니다. ChatGPT의 답과 비교할 때만 봅니다.

## 테스트 순서

1. (먼저) ChatGPT '고잉돌 블로그' 프로젝트 지침을 \`docs/GPT_통합지침.md\` 내용으로 바꾸고, 프로젝트 소스(파일)에 \`docs/제작기_연동규칙.txt\`를 올립니다.
2. iPad에서 프로젝트에 새 대화를 열고 \`고잉돌테스트_작성요청.zip\` 하나만 첨부해 보냅니다. 메시지는 비워 두거나 "작성 요청이야"만 적습니다.
3. 확인 ①: GPT가 사진 48장, 누락 없음이라고 먼저 보고하고 **글을 쓰지 않고 기다리는지** 봅니다.
4. 다음 메시지를 보냅니다.
   > 각 사진 파일명과, 사진 가운데 검은 상자 안에 적힌 흰색 숫자 3자리를 표로 알려줘. 직접 본 것만 적고 못 본 사진은 못 봤다고 해줘.
5. 확인 ②: 아래 정답표와 비교합니다. 48개가 모두 맞으면 ZIP 한 번 첨부 방식이 됩니다.
6. 다음 메시지를 보냅니다.
   > 테스트야. 사진 1, 2, 3번만 써서 세 문단짜리 아무 글이나 쓰고 결과 ZIP으로 돌려줘.
7. 확인 ③: \`고잉돌테스트_작성완료.zip\` 다운로드 링크가 나오는지, iPad 파일 앱에 저장되는지, 안에 \`blog.html\`과 \`metadata.json\`이 있는지 봅니다. 받은 ZIP은 보관해 두세요(결과 불러오기 개발에 씁니다).

②에서 틀리거나 못 본 사진이 많으면 \`분할/\` 폴더의 ZIP 5개를 차례로 첨부해 같은 질문을 해 봅니다.
그것도 안 되면 ZIP을 풀어 사진을 10장씩 직접 첨부해 봅니다.

## 정답표

| 번호 | 파일명 | 확인 코드 |
|---|---|---|
${single.manifest.photos.map((p, i) => `| ${p.number} | ${p.fileName} | ${codes[i]} |`).join('\n')}
`;
writeFileSync(join(OUT, '정답표.md'), answer);
rmSync(TMP, { recursive: true, force: true });
console.log(`${OUT}/ 에 테스트 패키지를 만들었습니다: ${single.files[0].name}, 분할 ${split.files.length}개, 정답표.md`);
