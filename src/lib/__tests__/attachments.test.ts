import {
  buildAttachmentMetadataPayload,
  fetchTransactionAttachments,
  sanitizeAttachmentFilename,
  uploadTransactionAttachment,
} from '../attachments';

describe('attachments helpers', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('sanitizeAttachmentFilename', () => {
    it('falls back to a safe default name and extension from mimeType', () => {
      expect(sanitizeAttachmentFilename('', 'image/jpeg')).toBe('recibo.jpg');
      expect(sanitizeAttachmentFilename(undefined, 'image/png')).toBe('recibo.png');
      expect(sanitizeAttachmentFilename('   ', undefined)).toBe('recibo.jpg');
    });

    it('strips directory paths and unsafe characters while keeping valid extensions', () => {
      expect(sanitizeAttachmentFilename('file:///var/mobile/IMG 2026:01?.PNG', 'image/png')).toBe('IMG_2026_01.png');
      expect(sanitizeAttachmentFilename('../../secret/recibo café.JPG')).toBe('recibo_café.jpg');
    });

    it('appends an inferred extension when filename has none', () => {
      expect(sanitizeAttachmentFilename('factura-supermercado', 'image/png')).toBe('factura-supermercado.png');
      expect(sanitizeAttachmentFilename('comprobante.', 'image/jpeg')).toBe('comprobante.jpg');
    });

    it('clamps filenames to at most 120 characters while preserving the extension', () => {
      const longName = `${'a'.repeat(160)}.png`;
      const result = sanitizeAttachmentFilename(longName, 'image/png');
      expect(result.length).toBeLessThanOrEqual(120);
      expect(result.endsWith('.png')).toBe(true);
    });
  });

  describe('buildAttachmentMetadataPayload', () => {
    it('builds a TransactionJournal payload with sanitized filename and optional title', () => {
      expect(buildAttachmentMetadataPayload('42', 'mi recibo.jpg', 'Factura Mercado')).toEqual({
        filename: 'mi_recibo.jpg',
        attachable_type: 'TransactionJournal',
        attachable_id: '42',
        title: 'Factura Mercado',
      });

      expect(buildAttachmentMetadataPayload(99, 'ticket.png', '   ')).toEqual({
        filename: 'ticket.png',
        attachable_type: 'TransactionJournal',
        attachable_id: '99',
      });
    });

    it('throws when transactionJournalId is empty', () => {
      expect(() => buildAttachmentMetadataPayload('', 'recibo.jpg')).toThrow(
        'Missing transaction journal ID',
      );
    });
  });

  describe('fetchTransactionAttachments', () => {
    it('fetches and normalizes camelCase and snake_case attachment responses', async () => {
      const apiFetch = jest.fn().mockResolvedValue({
        data: [
          {
            id: '10',
            attributes: {
              filename: 'recibo.jpg',
              title: 'Recibo D1',
              size: 4096,
              downloadUrl: 'https://firefly.example/api/v1/attachments/10/download',
            },
          },
          {
            id: 11,
            attributes: {
              filename: 'factura.png',
              size: '2048',
              download_url: 'https://firefly.example/api/v1/attachments/11/download',
            },
          },
          {
            attributes: { filename: 'missing-id.jpg' },
          },
        ],
      });

      const result = await fetchTransactionAttachments(apiFetch, '123');

      expect(apiFetch).toHaveBeenCalledWith({ url: '/api/v1/transactions/123/attachments' });
      expect(result).toEqual([
        {
          id: '10',
          filename: 'recibo.jpg',
          title: 'Recibo D1',
          size: 4096,
          downloadUrl: 'https://firefly.example/api/v1/attachments/10/download',
        },
        {
          id: '11',
          filename: 'factura.png',
          title: 'factura.png',
          size: 2048,
          downloadUrl: 'https://firefly.example/api/v1/attachments/11/download',
        },
      ]);
    });

    it('returns an empty list without calling apiFetch when transactionId is blank', async () => {
      const apiFetch = jest.fn();
      await expect(fetchTransactionAttachments(apiFetch, '')).resolves.toEqual([]);
      expect(apiFetch).not.toHaveBeenCalled();
    });
  });

  describe('uploadTransactionAttachment', () => {
    it('executes the 2-step Firefly III attachment upload with octet-stream blob', async () => {
      const fakeBlob = { size: 1234 } as Blob;
      const fetchMock = jest.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              id: '77',
              attributes: {
                filename: 'foto_recibo.jpg',
                title: 'foto_recibo.jpg',
                size: 0,
                download_url: 'https://firefly.example/api/v1/attachments/77/download',
              },
            },
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          blob: async () => fakeBlob,
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 204,
        });

      global.fetch = fetchMock as unknown as typeof fetch;

      const uploaded = await uploadTransactionAttachment(
        'https://firefly.example/',
        'Bearer secret-token',
        '501',
        'file:///tmp/foto recibo.jpg',
        'foto recibo.jpg',
        'image/jpeg',
      );

      expect(fetchMock).toHaveBeenNthCalledWith(
        1,
        'https://firefly.example/api/v1/attachments',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer secret-token',
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({
            filename: 'foto_recibo.jpg',
            attachable_type: 'TransactionJournal',
            attachable_id: '501',
          }),
        }),
      );
      expect(fetchMock).toHaveBeenNthCalledWith(2, 'file:///tmp/foto recibo.jpg');
      expect(fetchMock).toHaveBeenNthCalledWith(
        3,
        'https://firefly.example/api/v1/attachments/77/upload',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: 'Bearer secret-token',
            'Content-Type': 'application/octet-stream',
          }),
          body: fakeBlob,
        }),
      );
      expect(uploaded).toEqual({
        id: '77',
        filename: 'foto_recibo.jpg',
        title: 'foto_recibo.jpg',
        size: 1234,
        downloadUrl: 'https://firefly.example/api/v1/attachments/77/download',
      });
    });

    it('throws when metadata creation fails', async () => {
      global.fetch = jest.fn().mockResolvedValueOnce({
        ok: false,
        status: 422,
      }) as unknown as typeof fetch;

      await expect(
        uploadTransactionAttachment(
          'https://firefly.example',
          'Bearer token',
          '501',
          'file:///tmp/receipt.jpg',
          'receipt.jpg',
          'image/jpeg',
        ),
      ).rejects.toThrow('Attachment metadata failed (422)');
    });

    it('throws when binary upload fails', async () => {
      const fakeBlob = { size: 512 } as Blob;
      global.fetch = jest.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({ data: { id: '88' } }),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          blob: async () => fakeBlob,
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
        }) as unknown as typeof fetch;

      await expect(
        uploadTransactionAttachment(
          'https://firefly.example',
          'Bearer token',
          '501',
          'file:///tmp/receipt.png',
          'receipt.png',
          'image/png',
        ),
      ).rejects.toThrow('Attachment binary upload failed (500)');
    });

    it('validates required connection and file parameters', async () => {
      await expect(
        uploadTransactionAttachment('', 'Bearer token', '1', 'file:///a.jpg', 'a.jpg'),
      ).rejects.toThrow('No backend URL configured');

      await expect(
        uploadTransactionAttachment('https://firefly.example', '', '1', 'file:///a.jpg', 'a.jpg'),
      ).rejects.toThrow('Missing authorization header');

      await expect(
        uploadTransactionAttachment('https://firefly.example', 'Bearer token', '1', '', 'a.jpg'),
      ).rejects.toThrow('Missing file URI');
    });
  });
});
