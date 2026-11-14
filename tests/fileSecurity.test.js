const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  detectImageMime,
  isPdfHeader,
  assertSafeImageUpload,
  assertSafePdfUpload,
  sanitizeNumericSegment,
  resolveUploadPath,
  canAccessUploadPath,
  hashToken,
} = require('../src/utils/fileSecurity');

function writeTempFile(name, content) {
  const filePath = path.join(os.tmpdir(), `cash-loan-security-${Date.now()}-${name}`);
  fs.writeFileSync(filePath, content);
  return filePath;
}

describe('fileSecurity', () => {
  test('detects jpeg/png/pdf signatures', () => {
    expect(detectImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(detectImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(
      'image/png'
    );
    expect(isPdfHeader(Buffer.from('%PDF-1.4'))).toBe(true);
    expect(detectImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe(
      'image/svg+xml'
    );
  });

  test('rejects svg and mismatched image uploads', () => {
    const svgPath = writeTempFile('bad.svg', '<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    expect(() =>
      assertSafeImageUpload({
        path: svgPath,
        mimetype: 'image/svg+xml',
        originalname: 'bad.svg',
      })
    ).toThrow(/SVG/i);

    const textAsPng = writeTempFile('fake.png', 'not-an-image');
    expect(() =>
      assertSafeImageUpload({
        path: textAsPng,
        mimetype: 'image/png',
        originalname: 'fake.png',
      })
    ).toThrow(/valid image/i);

    fs.unlinkSync(svgPath);
    fs.unlinkSync(textAsPng);
  });

  test('rejects non-pdf content even with pdf extension', () => {
    const fakePdf = writeTempFile('fake.pdf', 'hello world');

    expect(() =>
      assertSafePdfUpload({
        path: fakePdf,
        mimetype: 'application/pdf',
        originalname: 'fake.pdf',
      })
    ).toThrow(/valid PDF/i);

    fs.unlinkSync(fakePdf);
  });

  test('sanitizes numeric path segments and blocks traversal', () => {
    expect(sanitizeNumericSegment('42')).toBe('42');
    expect(() => sanitizeNumericSegment('../etc')).toThrow(/Invalid/);
    expect(resolveUploadPath('/uploads/loan-documents/1/file.pdf')).toContain(
      `${path.sep}uploads${path.sep}loan-documents${path.sep}1${path.sep}file.pdf`
    );
    expect(resolveUploadPath('/uploads/../server.js')).toBeNull();
    expect(resolveUploadPath('/etc/passwd')).toBeNull();
  });

  test('enforces upload ownership rules', () => {
    const user = { userId: 7, role: 'user' };
    const admin = { userId: 1, role: 'admin' };

    expect(canAccessUploadPath(user, '/uploads/loan-documents/7/1/certifiedId.pdf')).toBe(true);
    expect(canAccessUploadPath(user, '/uploads/loan-documents/8/1/certifiedId.pdf')).toBe(false);
    expect(canAccessUploadPath(user, '/uploads/proof-of-payment/3/1/proof.jpg')).toBe(false);
    expect(canAccessUploadPath(admin, '/uploads/proof-of-payment/3/1/proof.jpg')).toBe(true);
  });

  test('hashes tokens consistently', () => {
    expect(hashToken('abc')).toHaveLength(64);
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).not.toBe(hashToken('abcd'));
  });
});
