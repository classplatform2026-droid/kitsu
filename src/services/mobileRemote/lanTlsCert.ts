import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../../../database/db.ts';

export interface LanTlsCertBundle {
  keyPem: string;
  certPem: string;
  hosts: string[];
  expiresAt: number;
}

const CERT_VALIDITY_DAYS = 365;
const RENEW_BEFORE_MS = 30 * 24 * 60 * 60 * 1000;

function encodeDerLength(len: number): Buffer {
  if (len < 0x80) {
    return Buffer.from([len]);
  }
  const bytes: number[] = [];
  let remaining = len;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), encodeDerLength(content.length), content]);
}

function derSequence(items: Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(items: Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derIntegerFromBytes(raw: Buffer): Buffer {
  let start = 0;
  while (start < raw.length - 1 && raw[start] === 0) {
    start += 1;
  }
  let sliced = raw.subarray(start);
  if (sliced.length === 0) {
    sliced = Buffer.from([0]);
  }
  if (sliced[0] & 0x80) {
    sliced = Buffer.concat([Buffer.from([0x00]), sliced]);
  }
  return derTag(0x02, sliced);
}

function derSmallInt(value: number): Buffer {
  return derIntegerFromBytes(Buffer.from([value]));
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map((p) => Number(p));
  if (parts.length < 2) {
    throw new Error(`Invalid OID: ${oid}`);
  }
  const out: number[] = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i += 1) {
    let val = parts[i];
    if (val === 0) {
      out.push(0);
      continue;
    }
    const chunk: number[] = [];
    while (val > 0) {
      chunk.unshift(val & 0x7f);
      val >>>= 7;
    }
    for (let j = 0; j < chunk.length - 1; j += 1) {
      chunk[j] |= 0x80;
    }
    out.push(...chunk);
  }
  return derTag(0x06, Buffer.from(out));
}

function derUtf8String(value: string): Buffer {
  return derTag(0x0c, Buffer.from(value, 'utf8'));
}

function derOctetString(content: Buffer): Buffer {
  return derTag(0x04, content);
}

function derBitString(content: Buffer, unusedBits = 0): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([unusedBits]), content]));
}

function derBoolean(value: boolean): Buffer {
  return derTag(0x01, Buffer.from([value ? 0xff : 0x00]));
}

function derUtcTime(date: Date): Buffer {
  const yy = String(date.getUTCFullYear() % 100).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const min = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return derTag(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${min}${ss}Z`, 'ascii'));
}

function derExplicit(tagNumber: number, inner: Buffer): Buffer {
  return derTag(0xa0 | tagNumber, inner);
}

function buildNameRdn(commonName: string, orgName: string): Buffer {
  // O=orgName, CN=commonName
  const orgAttr = derSequence([derOid('2.5.4.10'), derUtf8String(orgName)]);
  const cnAttr = derSequence([derOid('2.5.4.3'), derUtf8String(commonName)]);
  return derSequence([derSet([orgAttr]), derSet([cnAttr])]);
}

function parseIpv4Bytes(ip: string): Buffer | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return Buffer.from(nums);
}

function buildExtension(oid: string, critical: boolean, valueDer: Buffer): Buffer {
  const items: Buffer[] = [derOid(oid)];
  if (critical) {
    items.push(derBoolean(true));
  }
  items.push(derOctetString(valueDer));
  return derSequence(items);
}

function toPem(label: string, der: Buffer): string {
  const b64 = der.toString('base64');
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

export function generateSelfSignedLanCert(lanIps: string[]): LanTlsCertBundle {
  const normalizedHosts = Array.from(
    new Set(['127.0.0.1', ...lanIps.map((h) => h.trim()).filter(Boolean)])
  ).sort();

  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });

  const spkiDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  // ECDSA with SHA-256 (1.2.840.10045.4.3.2) - no parameters field
  const sigAlgDer = derSequence([derOid('1.2.840.10045.4.3.2')]);

  const serialBytes = crypto.randomBytes(16);
  serialBytes[0] &= 0x7f;
  if (serialBytes[0] === 0) serialBytes[0] = 1;
  const serialDer = derIntegerFromBytes(serialBytes);

  const now = Date.now();
  const notBefore = new Date(now - 24 * 60 * 60 * 1000);
  const notAfter = new Date(now + CERT_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
  const validityDer = derSequence([derUtcTime(notBefore), derUtcTime(notAfter)]);

  const subjectDer = buildNameRdn('Kitsu Mobile Remote LAN', 'Kitsu Desktop');

  // Subject Alternative Names: DNS:localhost + IPv4 entries
  const sanEntries: Buffer[] = [derTag(0x82, Buffer.from('localhost', 'ascii'))];
  for (const host of normalizedHosts) {
    const ipBytes = parseIpv4Bytes(host);
    if (ipBytes) {
      sanEntries.push(derTag(0x87, ipBytes));
    } else if (/^[a-z0-9.-]+$/i.test(host)) {
      sanEntries.push(derTag(0x82, Buffer.from(host, 'ascii')));
    }
  }
  const sanExt = buildExtension('2.5.29.17', false, derSequence(sanEntries));

  // BasicConstraints: CA=FALSE
  const basicConstraintsExt = buildExtension('2.5.29.19', true, derSequence([]));

  // KeyUsage: digitalSignature (bit 0 => 0x80, 7 unused bits)
  const keyUsageExt = buildExtension('2.5.29.15', true, derBitString(Buffer.from([0x80]), 7));

  // ExtendedKeyUsage: id-kp-serverAuth (1.3.6.1.5.5.7.3.1)
  const extKeyUsageExt = buildExtension(
    '2.5.29.37',
    false,
    derSequence([derOid('1.3.6.1.5.5.7.3.1')])
  );

  const extensionsDer = derExplicit(
    3,
    derSequence([basicConstraintsExt, keyUsageExt, extKeyUsageExt, sanExt])
  );

  const tbsDer = derSequence([
    derExplicit(0, derSmallInt(2)), // v3
    serialDer,
    sigAlgDer,
    subjectDer, // issuer (self-signed)
    validityDer,
    subjectDer, // subject
    spkiDer,
    extensionsDer,
  ]);

  const signatureDer = crypto.sign('sha256', tbsDer, privateKey);
  const certDer = derSequence([tbsDer, sigAlgDer, derBitString(signatureDer, 0)]);
  const certPem = toPem('CERTIFICATE', certDer);

  return {
    keyPem,
    certPem,
    hosts: normalizedHosts,
    expiresAt: notAfter.getTime(),
  };
}

export function getOrCreateLanTlsCert(lanIps: string[]): LanTlsCertBundle {
  const desiredHosts = Array.from(
    new Set(['127.0.0.1', ...lanIps.map((h) => h.trim()).filter(Boolean)])
  ).sort();

  const certDir = path.join(DATA_DIR, 'certs');
  const cachePath = path.join(certDir, 'mobile-remote-lan.json');

  try {
    if (fs.existsSync(cachePath)) {
      const raw = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as Partial<LanTlsCertBundle>;
      if (
        typeof raw.keyPem === 'string' &&
        typeof raw.certPem === 'string' &&
        Array.isArray(raw.hosts) &&
        typeof raw.expiresAt === 'number' &&
        raw.expiresAt - Date.now() > RENEW_BEFORE_MS
      ) {
        const cachedSet = new Set(raw.hosts);
        const allPresent = desiredHosts.every((h) => cachedSet.has(h));
        if (allPresent) {
          return {
            keyPem: raw.keyPem,
            certPem: raw.certPem,
            hosts: raw.hosts,
            expiresAt: raw.expiresAt,
          };
        }
      }
    }
  } catch {
    // Regenerate cleanly if cache is unreadable
  }

  const bundle = generateSelfSignedLanCert(desiredHosts);
  try {
    fs.mkdirSync(certDir, { recursive: true });
    fs.writeFileSync(cachePath, JSON.stringify(bundle, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Non-fatal if DATA_DIR is read-only; keep in-memory bundle
  }
  return bundle;
}
