/* eslint-disable camelcase, import/prefer-default-export */
import moment from 'moment';

type FireflyPage = {
  data?: Array<{
    attributes?: { transactions?: Array<{ external_id?: string, externalId?: string }> }
  }>;
  meta?: { pagination?: { total_pages?: number, totalPages?: number } };
};

/**
 * Check the original accounting day with an uncached, authenticated read.
 * Failure or incomplete pagination must not be interpreted as permission to replay a POST.
 */
export async function findExistingExternalIds(
  get: (url: string) => Promise<unknown>,
  date: string,
  externalIds: string[],
): Promise<Set<string>> {
  const found = new Set<string>();
  const wanted = new Set(externalIds.filter(Boolean));
  if (wanted.size === 0) return found;
  const day = date.slice(0, 10);
  if (!moment(day, 'YYYY-MM-DD', true).isValid()) {
    throw new Error('Fecha de transacción inválida.');
  }
  // A JS Date serialized in UTC can be one calendar day away from Firefly's local date.
  const start = moment(day).subtract(1, 'day').format('YYYY-MM-DD');
  const end = moment(day).add(1, 'day').format('YYYY-MM-DD');
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page += 1) {
    // eslint-disable-next-line no-await-in-loop
    const body = await get(`/api/v1/transactions?start=${start}&end=${end}&limit=100&page=${page}`) as FireflyPage;
    if (!Array.isArray(body?.data)) throw new Error('Respuesta de movimientos inválida.');
    const pagination = body.meta?.pagination;
    const pages = Number(pagination?.total_pages ?? pagination?.totalPages ?? (body.data.length < 100 ? 1 : NaN));
    if (!Number.isSafeInteger(pages) || pages < page || pages > 100) {
      throw new Error('No se pudo comprobar el historial completo.');
    }
    totalPages = pages;
    body.data.forEach((group) => {
      const splits = group?.attributes?.transactions;
      if (!Array.isArray(splits)) throw new Error('Movimiento incompleto.');
      splits.forEach((split) => {
        const id = split.external_id || split.externalId;
        if (id && wanted.has(id)) found.add(id);
      });
    });
    if (found.size === wanted.size) break;
  }
  return found;
}
