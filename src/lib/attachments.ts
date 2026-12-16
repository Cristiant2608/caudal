/* eslint-disable camelcase */
export interface AttachmentMetadataPayload {
  filename: string;
  attachable_type: 'TransactionJournal';
  attachable_id: string;
  title?: string;
}
/* eslint-enable camelcase */

export interface TransactionAttachment {
  id: string;
  filename: string;
  title: string;
  size: number;
  downloadUrl: string;
}

/* eslint-disable camelcase */
interface RawAttachmentAttributes {
  filename?: string;
  title?: string;
  size?: number | string;
  downloadUrl?: string;
  download_url?: string;
}
/* eslint-enable camelcase */

interface RawAttachmentItem {
  id?: string | number;
  attributes?: RawAttachmentAttributes;
}

interface AttachmentsApiResponse {
  data?: RawAttachmentItem[] | RawAttachmentItem;
}

type ApiFetchFn = (params: { url: string }) => Promise<unknown>;

const MAX_FILENAME_LENGTH = 120;
const DEFAULT_BASENAME = 'recibo';

const MIME_EXTENSION_MAP: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/gif': '.gif',
  'application/pdf': '.pdf',
};

function extensionFromMimeType(mimeType?: string | null): string {
  if (!mimeType) return '.jpg';
  const normalized = mimeType.split(';')[0].trim().toLowerCase();
  return MIME_EXTENSION_MAP[normalized] || '.jpg';
}

/**
 * Sanitizes an attachment filename for Firefly III:
 * - Strips path segments and unsafe filesystem/header characters
 * - Preserves an existing safe extension or infers one from mimeType (default `.jpg`)
 * - Clamps total length to 120 characters while preserving the extension
 */
export function sanitizeAttachmentFilename(
  filename?: string | null,
  mimeType?: string | null,
): string {
  const defaultExt = extensionFromMimeType(mimeType);
  const raw = String(filename || '').trim();
  const baseSegment = raw.split(/[\\/]/).pop() || '';
  const withoutControl = Array.from(baseSegment)
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 32 || code === 127 ? '_' : ch;
    })
    .join('');
  const cleaned = withoutControl
    .replace(/[<>:"/\\|?*]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_.-]+|[_]+$/g, '');

  let stem = cleaned;
  let ext = '';

  const lastDot = cleaned.lastIndexOf('.');
  if (lastDot > 0 && lastDot < cleaned.length - 1) {
    const candidateExt = cleaned.slice(lastDot).toLowerCase();
    if (/^\.[a-z0-9]{1,10}$/.test(candidateExt)) {
      stem = cleaned.slice(0, lastDot).replace(/[._-]+$/g, '');
      ext = candidateExt;
    }
  } else if (cleaned.endsWith('.')) {
    stem = cleaned.replace(/\.+$/g, '');
  }

  if (!ext) {
    ext = defaultExt;
  }

  const safeStem = stem || DEFAULT_BASENAME;
  const maxStemLength = Math.max(1, MAX_FILENAME_LENGTH - ext.length);
  const truncatedStem = safeStem.slice(0, maxStemLength).replace(/[._-]+$/g, '') || DEFAULT_BASENAME.slice(0, maxStemLength);

  return `${truncatedStem}${ext}`;
}

/**
 * Builds the Firefly III `POST /api/v1/attachments` metadata payload
 * bound to a `TransactionJournal`.
 */
export function buildAttachmentMetadataPayload(
  transactionJournalId: string | number,
  filename: string,
  title?: string,
): AttachmentMetadataPayload {
  const attachableId = String(transactionJournalId ?? '').trim();
  if (!attachableId) {
    throw new Error('Missing transaction journal ID for attachment.');
  }

  const safeFilename = sanitizeAttachmentFilename(filename);
  const cleanTitle = typeof title === 'string' ? title.trim() : '';

  return {
    filename: safeFilename,
    attachable_type: 'TransactionJournal',
    attachable_id: attachableId,
    ...(cleanTitle ? { title: cleanTitle } : {}),
  };
}

function normalizeAttachment(item: RawAttachmentItem): TransactionAttachment | null {
  const id = item?.id !== undefined && item?.id !== null ? String(item.id).trim() : '';
  if (!id) return null;

  const attrs = item.attributes || {};
  const filename = String(attrs.filename || '').trim() || `adjunto-${id}`;
  const title = String(attrs.title || '').trim() || filename;
  const parsedSize = Number(attrs.size);
  const size = Number.isFinite(parsedSize) && parsedSize >= 0 ? parsedSize : 0;
  const downloadUrl = String(attrs.downloadUrl || attrs.download_url || '').trim();

  return {
    id,
    filename,
    title,
    size,
    downloadUrl,
  };
}

/**
 * Fetches and normalizes attachments for a Firefly III transaction group.
 */
export async function fetchTransactionAttachments(
  apiFetch: ApiFetchFn,
  transactionId: string | number,
): Promise<TransactionAttachment[]> {
  const cleanId = String(transactionId ?? '').trim();
  if (!cleanId) return [];

  const response = await apiFetch({
    url: `/api/v1/transactions/${encodeURIComponent(cleanId)}/attachments`,
  }) as AttachmentsApiResponse;

  const list = Array.isArray(response?.data) ? response.data : [];
  return list
    .map(normalizeAttachment)
    .filter((entry): entry is TransactionAttachment => entry !== null);
}

/**
 * Performs Firefly III's 2-step attachment upload:
 * 1. `POST /api/v1/attachments` to register attachment metadata for a TransactionJournal.
 * 2. `POST /api/v1/attachments/{id}/upload` with `Content-Type: application/octet-stream` and binary blob.
 */
export async function uploadTransactionAttachment(
  backendURL: string,
  authHeader: string,
  transactionJournalId: string | number,
  fileUri: string,
  filename: string,
  mimeType?: string | null,
): Promise<TransactionAttachment> {
  const baseUrl = String(backendURL || '').trim().replace(/\/+$/, '');
  const authorization = String(authHeader || '').trim();
  const cleanUri = String(fileUri || '').trim();

  if (!baseUrl) {
    throw new Error('No backend URL configured.');
  }
  if (!authorization) {
    throw new Error('Missing authorization header.');
  }
  if (!cleanUri) {
    throw new Error('Missing file URI.');
  }

  const safeFilename = sanitizeAttachmentFilename(filename, mimeType);
  const metadataPayload = buildAttachmentMetadataPayload(transactionJournalId, safeFilename);

  const metaResponse = await fetch(`${baseUrl}/api/v1/attachments`, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(metadataPayload),
  });

  if (!metaResponse.ok) {
    throw new Error(`Attachment metadata failed (${metaResponse.status})`);
  }

  const metaJson = await metaResponse.json() as AttachmentsApiResponse;
  const createdItem = !Array.isArray(metaJson?.data) ? metaJson?.data : undefined;
  const attachmentId = createdItem?.id !== undefined && createdItem?.id !== null
    ? String(createdItem.id).trim()
    : '';

  if (!attachmentId) {
    throw new Error('Attachment metadata response missing attachment ID.');
  }

  const fileResponse = await fetch(cleanUri);
  if (!fileResponse.ok) {
    throw new Error(`Unable to read local file (${fileResponse.status})`);
  }
  const fileBlob = await fileResponse.blob();

  const uploadResponse = await fetch(
    `${baseUrl}/api/v1/attachments/${encodeURIComponent(attachmentId)}/upload`,
    {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/octet-stream',
        Accept: 'application/json',
      },
      body: fileBlob,
    },
  );

  if (!uploadResponse.ok) {
    throw new Error(`Attachment binary upload failed (${uploadResponse.status})`);
  }

  const normalized = normalizeAttachment(createdItem || { id: attachmentId });
  return {
    id: attachmentId,
    filename: normalized?.filename || safeFilename,
    title: normalized?.title || safeFilename,
    size: normalized?.size || fileBlob.size || 0,
    downloadUrl: normalized?.downloadUrl || '',
  };
}
