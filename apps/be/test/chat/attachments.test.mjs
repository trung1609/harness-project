import assert from 'node:assert/strict';
import test from 'node:test';
import { Buffer } from 'node:buffer';
import { parseUploadedAttachments } from '../../dist/chat/chat-attachments.js';

const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const jpgHeader = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const webpHeader = Buffer.from('524946460000000057454250', 'hex');
const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n', 'utf8');

test('validates magic bytes and builds Gemini parts for PNG, JPEG, WEBP, PDF, and UTF-8 text files', () => {
  const parsed = parseUploadedAttachments([
    { originalname: 'screen.png', mimetype: 'image/png', size: pngHeader.length, buffer: pngHeader },
    { originalname: 'notes.md', mimetype: 'application/octet-stream', size: 12, buffer: Buffer.from('# Hello\nText', 'utf8') },
  ]);
  assert.equal(parsed.metas.length, 2);
  assert.equal(parsed.metas[0].mimeType, 'image/png');
  assert.equal(parsed.metas[1].mimeType, 'text/markdown');
  assert.ok(parsed.parts[0].inlineData?.data);
  assert.match(parsed.parts[1].text, /notes\.md/u);
  assert.match(parsed.parts[1].text, /# Hello/u);

  const media = parseUploadedAttachments([
    { originalname: 'photo.jpg', mimetype: 'image/jpeg', size: jpgHeader.length, buffer: jpgHeader },
    { originalname: 'doc.pdf', mimetype: 'application/pdf', size: pdfBytes.length, buffer: pdfBytes },
  ]);
  assert.equal(media.parts[0].inlineData?.mimeType, 'image/jpeg');
  assert.equal(media.parts[1].inlineData?.mimeType, 'application/pdf');

  const webp = parseUploadedAttachments([
    { originalname: 'pic.webp', mimetype: 'image/webp', size: webpHeader.length, buffer: webpHeader },
  ]);
  assert.equal(webp.parts[0].inlineData?.mimeType, 'image/webp');

  const webmAudio = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42]);
  const wavAudio = Buffer.from('524946462400000057415645', 'hex');
  const audio = parseUploadedAttachments([
    { originalname: 'voice.webm', mimetype: 'audio/webm;codecs=opus', size: webmAudio.length, buffer: webmAudio },
    { originalname: 'memo.wav', mimetype: 'audio/wav', size: wavAudio.length, buffer: wavAudio },
  ]);
  assert.equal(audio.parts[0].inlineData?.mimeType, 'audio/webm');
  assert.equal(audio.parts[1].inlineData?.mimeType, 'audio/wav');
});

test('rejects spoofed MIME types, unsupported files, >2 files, NUL bytes, and >3 MB payloads', () => {
  assert.throws(
    () => parseUploadedAttachments([
      { originalname: 'fake.webm', mimetype: 'audio/webm', size: 8, buffer: Buffer.from('not-webm') },
    ]),
    (err) => err.status === 400 || err.getStatus?.() === 400,
  );
  assert.throws(
    () => parseUploadedAttachments([
      { originalname: 'fake.png', mimetype: 'image/png', size: 10, buffer: Buffer.from('not a png!') },
    ]),
    (err) => err.status === 400 || err.getStatus?.() === 400,
  );
  assert.throws(
    () => parseUploadedAttachments([
      { originalname: 'script.exe', mimetype: 'application/x-msdownload', size: 4, buffer: Buffer.from('MZ00') },
    ]),
    (err) => err.getStatus?.() === 400,
  );
  assert.throws(
    () => parseUploadedAttachments([
      { originalname: 'nul.txt', mimetype: 'text/plain', size: 4, buffer: Buffer.from('a\u0000b') },
    ]),
    (err) => err.getStatus?.() === 400,
  );
  assert.throws(
    () => parseUploadedAttachments([
      { originalname: '1.txt', mimetype: 'text/plain', size: 1, buffer: Buffer.from('a') },
      { originalname: '2.txt', mimetype: 'text/plain', size: 1, buffer: Buffer.from('b') },
      { originalname: '3.txt', mimetype: 'text/plain', size: 1, buffer: Buffer.from('c') },
    ]),
    (err) => err.getStatus?.() === 400,
  );
  assert.throws(
    () => parseUploadedAttachments([
      { originalname: 'big.txt', mimetype: 'text/plain', size: 3 * 1024 * 1024 + 1, buffer: Buffer.alloc(3 * 1024 * 1024 + 1, 0x61) },
    ]),
    (err) => err.getStatus?.() === 413,
  );
});
