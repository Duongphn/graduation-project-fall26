// Vietnamese mobile numbers. Stored in E.164 form (+84 and 9 digits), masked in lists (GB-35).

/**
 * A mobile number written the way the address book stores it: 0 + 9 digits, mobile prefix 3/5/7/8/9.
 * Every number accepted here also passes normalizeVietnamPhone, so a saved address always works
 * at Buy now (NEW-02). The frontend copy lives in frontend/src/utils/phone.ts.
 */
export const DOMESTIC_MOBILE_PATTERN = /^0[35789]\d{8}$/;

/** "0912 345 678", "84912345678" or "+84912345678" -> "+84912345678"; otherwise undefined. */
export const normalizeVietnamPhone = (value: string): string | undefined => {
  const compact = value.replace(/[\s.\-()]/g, '');
  const match = /^(?:\+84|84|0)([35789]\d{8})$/.exec(compact);
  return match ? `+84${match[1]}` : undefined;
};

/**
 * Every form the same number may be stored in ("0912345678", "+84912345678", "84912345678"), so a
 * number typed with spaces or +84 still finds an account saved as 0912... and the other way round.
 * Not a phone number -> empty list.
 */
export const phoneLookupForms = (value: string): string[] => {
  const normalized = normalizeVietnamPhone(value);
  if (!normalized) return [];
  const digits = normalized.slice(3);
  return [`0${digits}`, `+84${digits}`, `84${digits}`];
};

/** "+84912345678" -> "+8491***5678". Anything that is not a phone number becomes "***". */
export const maskPhone = (phone: string | null | undefined): string => {
  const normalized = phone ? normalizeVietnamPhone(phone) : undefined;
  if (!normalized) return '***';
  return `${normalized.slice(0, 5)}***${normalized.slice(-4)}`;
};

/**
 * The digits to look for in stored numbers: "0912345678" -> "912345678", "0912" -> "912".
 * Build the query with escapeRegex from text.ts.
 */
export const phoneSearchDigits = (search: string): string => {
  const normalized = normalizeVietnamPhone(search);
  if (normalized) return normalized.slice(3);
  return search.replace(/\D/g, '').replace(/^(?:84|0)/, '');
};
