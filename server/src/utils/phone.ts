import crypto from 'node:crypto';

// Vietnamese mobile numbers. Stored in E.164 form (+84 and 9 digits), masked in lists (GB-35).

const NO_PHONE_PREFIX = 'no-phone:';

/**
 * users.phone is required and unique, but a Google sign-up has no number yet (R03 UC01 step 1.1).
 * The stored value is unique and is not a phone number, so it can never be the number of a real
 * person (DEF-IT-09). It has no digits, so a search by phone number does not find it either.
 */
export const createNoPhoneValue = (): string =>
  NO_PHONE_PREFIX +
  crypto.randomUUID().replace(/-/g, '').replace(/\d/g, (digit) => 'ghijklmnop'[Number(digit)]!);

/** The phone number to show: empty when the account has none yet (see createNoPhoneValue). */
export const visiblePhone = (phone: string | undefined): string =>
  !phone || phone.startsWith(NO_PHONE_PREFIX) ? '' : phone;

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
