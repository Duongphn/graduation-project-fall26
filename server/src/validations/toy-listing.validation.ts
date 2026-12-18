import { AppError } from '../utils/app-error.js';
import { hasBlockedContactDetails } from '../utils/contact-details.js';
import type { ListingType, ToyAgeRange } from '../interfaces/toy-listing.ports.js';

export interface CreateToyListingInput {
  title: string;
  description: string;
  condition: string;
  categoryId: string;
  listingType: ListingType;
  priceOrRate: number;
  depositPrice?: number;
  ageRange: ToyAgeRange;
  quantity?: number;
  /** The Owner ticked every safety commitment of the form (UC05); false when not sent. */
  safetyDeclaration: boolean;
  /** GB-45 question of the Safety section; undefined when not sent (older clients). */
  hasSmallParts?: boolean;
}

export interface UpdateToyListingInput {
  title?: string;
  description?: string;
  condition?: string;
  categoryId?: string;
  listingType?: ListingType;
  priceOrRate?: number;
  depositPrice?: number;
  ageRange?: ToyAgeRange;
  /** Sent again with every edit of a rent or sale listing (UC05); false when not sent. */
  safetyDeclaration: boolean;
  /** GB-45; undefined keeps the stored answer. */
  hasSmallParts?: boolean;
}

const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

/**
 * Field rules of the Post Rental Listing and Post Resale Listing screens (R03 III.3.1.1 (5), (9),
 * (11), (12); III.3.1.2 (6), (10), (12); R04 toys). The title and description rules apply to
 * donation posts too (R03 III.5.2.1 (1)): POST /donation-posts calls assertListingTextRules.
 */
export const LISTING_FIELD_RULES = {
  titleMax: 100,
  descriptionMin: 50,
  descriptionMax: 1000,
  rentPricePerDay: { min: 5_000, max: 5_000_000 },
  salePrice: { min: 10_000, max: 50_000_000 },
} as const;

const fieldError = (field: string, message: string) =>
  new AppError(400, 'VALIDATION_ERROR', message, { field });

/** Title of at most 100 characters and a description of 50 to 1000, for the fields that are set. */
export function assertListingTextRules(listing: {
  title?: string | undefined;
  description?: string | undefined;
}): void {
  const rules = LISTING_FIELD_RULES;
  if (listing.title !== undefined && listing.title.length > rules.titleMax) {
    throw fieldError('title', `title: please enter no more than ${rules.titleMax} characters.`);
  }
  if (
    listing.description !== undefined &&
    (listing.description.length < rules.descriptionMin ||
      listing.description.length > rules.descriptionMax)
  ) {
    throw fieldError(
      'description',
      `description must be between ${rules.descriptionMin} and ${rules.descriptionMax} characters.`,
    );
  }
}

/**
 * MSG22 (R03 GB-11), in the words the web app shows under the field. Only the strong patterns
 * block a save; bank or e-wallet names, chat apps, long digit runs and bare domains stay Admin
 * warnings (services/toy-moderation.warnings.ts).
 */
export const CONTACT_DETAILS_MESSAGES = {
  title: 'Không được ghi số điện thoại, email hoặc đường link trong tên đồ chơi.',
  description: 'Không được ghi số điện thoại, email hoặc đường link trong mô tả.',
} as const;

/**
 * Refuses a title or description with a phone number, an email address or an http(s)/www link
 * (R03 GB-11, MSG22): 400 CONTACT_DETAILS_NOT_ALLOWED with `details.field`. Rent, sale and
 * donation posts, on create and on edit; only the fields that are set are checked.
 */
export function assertNoContactDetails(listing: {
  title?: string | undefined;
  description?: string | undefined;
}): void {
  for (const field of ['title', 'description'] as const) {
    const value = listing[field];
    if (value !== undefined && hasBlockedContactDetails(value)) {
      throw new AppError(400, 'CONTACT_DETAILS_NOT_ALLOWED', CONTACT_DETAILS_MESSAGES[field], {
        field,
      });
    }
  }
}

export const SAFETY_DECLARATION_MESSAGE =
  'Vui lòng xác nhận cam kết an toàn trước khi đăng tin.';

/**
 * Refuses a rent or sale listing whose Owner did not declare the toy safe (UC05):
 * 400 SAFETY_DECLARATION_REQUIRED with `details.field`. Asked on create and on every edit, since an
 * edit sends the listing back to review. Donation posts are checked by assertDonationPostSafe.
 */
export function assertSafetyDeclared(
  listingType: 'rent' | 'sell' | 'donate',
  declared: boolean,
): void {
  if (listingType === 'donate' || declared) return;
  throwSafetyDeclarationRequired();
}

function throwSafetyDeclarationRequired(): never {
  throw new AppError(400, 'SAFETY_DECLARATION_REQUIRED', SAFETY_DECLARATION_MESSAGE, {
    field: 'safetyDeclaration',
  });
}

/** GB-45: youngest suitable age, in years (36 months), of a toy with small parts. */
export const SMALL_PARTS_MIN_AGE = 3;

export const SMALL_PARTS_AGE_MESSAGE =
  'Đồ chơi có chi tiết nhỏ, nam châm nhỏ hoặc pin cúc áo chỉ dành cho trẻ từ 3 tuổi trở lên. Vui lòng chọn độ tuổi từ 3 - 6 tuổi trở lên.';

/**
 * GB-45 (STC_CSF_10): a toy with small parts, small magnets or a button or coin cell battery must
 * have a minimum suitable age of 3 years or more: 400 SMALL_PARTS_AGE_TOO_LOW with
 * `details { field: 'ageRange', minAge }`. Rent, sale and donation posts, on create and edit.
 * No answer (older clients and listings) is not checked.
 */
export function assertSmallPartsAge(
  hasSmallParts: boolean | undefined,
  ageRange: ToyAgeRange | undefined,
): void {
  if (hasSmallParts !== true || !ageRange || ageRange.minAge >= SMALL_PARTS_MIN_AGE) return;
  throw new AppError(400, 'SMALL_PARTS_AGE_TOO_LOW', SMALL_PARTS_AGE_MESSAGE, {
    field: 'ageRange',
    minAge: SMALL_PARTS_MIN_AGE,
  });
}

/**
 * Yes/no answer to the GB-45 question: `true`/`false` (JSON) or `"true"`/`"false"` (multipart).
 * Not sent (or empty) is undefined; anything else is refused.
 */
function parseHasSmallParts(raw: unknown): boolean | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (raw === true || raw === 'true') return true;
  if (raw === false || raw === 'false') return false;
  throw fieldError(
    'hasSmallParts',
    'Vui lòng trả lời đồ chơi có chi tiết nhỏ, nam châm nhỏ hoặc pin cúc áo hay không.',
  );
}

/**
 * Toys a donation post may not offer (the "refused categories" of the donation form): a title or
 * description holding one of these words, compared without diacritics or case and as whole
 * words, is refused. Same list as the web form (donation-post-schema.ts BANNED_TOY_TERMS).
 */
export const DONATION_BANNED_TERMS = [
  { term: 'sung ban dan', label: 'súng bắn đạn' },
  { term: 'sung hoi', label: 'súng hơi' },
  { term: 'phao hoa', label: 'pháo hoa' },
  { term: 'phao no', label: 'pháo nổ' },
  { term: 'slime', label: 'slime' },
  { term: 'nam cham nho', label: 'nam châm nhỏ' },
  { term: 'pin cuc ao', label: 'pin cúc áo' },
  { term: 'hoa chat', label: 'hoá chất' },
] as const;

export const DONATION_BANNED_TERM_MESSAGE =
  'Đồ chơi thuộc danh mục bị từ chối tiếp nhận, không thể tạo phiếu.';

/** The banned words found in the texts (labels with diacritics), in list order. */
export function findDonationBannedTerms(...texts: string[]): string[] {
  const normalized = texts
    .join(' ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
  const haystack = ` ${normalized} `;
  return DONATION_BANNED_TERMS.filter(({ term }) => haystack.includes(` ${term} `)).map(
    ({ label }) => label,
  );
}

/**
 * Server side of the donation form's safety section (R03 III.5.2.1 (3), GB-44): the Donor must
 * tick the four safety checks (sent as `safetyDeclaration`, like a rent or sale listing:
 * 400 SAFETY_DECLARATION_REQUIRED), and the toy must not be in a refused category
 * (400 BANNED_TOY_TERM with `details.field` and `details.terms`).
 */
export function assertDonationPostSafe(post: {
  title: string;
  description: string;
  safetyDeclaration: boolean;
}): void {
  if (!post.safetyDeclaration) throwSafetyDeclarationRequired();
  assertNoDonationBannedTerms(post.title, post.description);
}

/**
 * 400 BANNED_TOY_TERM when a donation post's title or description holds a refused word.
 * `details.field` names the box holding it: the title when the word is there, else the description (NEW-03).
 */
export function assertNoDonationBannedTerms(title: string, description: string): void {
  const terms = findDonationBannedTerms(title, description);
  if (terms.length > 0) {
    throw new AppError(400, 'BANNED_TOY_TERM', DONATION_BANNED_TERM_MESSAGE, {
      field: findDonationBannedTerms(title).length > 0 ? 'title' : 'description',
      terms,
    });
  }
}

/** Only `true` (JSON) or `"true"` (multipart) declares the toy safe; anything else does not. */
function parseSafetyDeclaration(raw: unknown): boolean {
  return raw === true || raw === 'true';
}

/**
 * Checks the fields of a rent or sale listing that are set: on create all of them, on an edit the
 * ones it sends, with the stored values for the others (deposit against the daily price).
 */
export function assertListingFieldRules(listing: {
  title?: string | undefined;
  description?: string | undefined;
  listingType: ListingType;
  priceOrRate?: number | undefined;
  depositPrice?: number | undefined;
}): void {
  const rules = LISTING_FIELD_RULES;
  assertListingTextRules(listing);
  if (listing.priceOrRate !== undefined) {
    const range = listing.listingType === 'rent' ? rules.rentPricePerDay : rules.salePrice;
    if (!Number.isInteger(listing.priceOrRate)) {
      throw fieldError('priceOrRate', 'priceOrRate must be a whole number of VND.');
    }
    if (listing.priceOrRate < range.min || listing.priceOrRate > range.max) {
      throw fieldError(
        'priceOrRate',
        `priceOrRate must be between ${range.min} and ${range.max}.`,
      );
    }
  }
  if (listing.listingType === 'rent' && listing.depositPrice !== undefined) {
    if (!Number.isInteger(listing.depositPrice)) {
      throw fieldError('depositPrice', 'depositPrice must be a whole number of VND.');
    }
    if (listing.priceOrRate !== undefined && listing.depositPrice < listing.priceOrRate) {
      throw fieldError(
        'depositPrice',
        'depositPrice must be at least one day of rental (priceOrRate).',
      );
    }
  }
}

/**
 * Photos per listing type (R03 GB-10, III.3.1.1 (1)-(2), III.3.1.2 (3)-(4); R04 toys.images).
 * Donation posts are created by POST /donation-posts; their limit applies when one is edited here.
 */
export const LISTING_PHOTO_LIMITS = {
  rent: { min: 3, max: 8 },
  sell: { min: 4, max: 8 },
  donate: { min: 3, max: 10 },
} as const;

/** Refuses a photo count outside GB-10 for the listing type, with MSG21 for too few photos. */
export function assertListingPhotoCount(
  listingType: keyof typeof LISTING_PHOTO_LIMITS,
  count: number,
): void {
  const { min, max } = LISTING_PHOTO_LIMITS[listingType];
  if (count < min) {
    throw new AppError(400, 'TOO_FEW_PHOTOS', `Please upload at least ${min} photos.`, { min, max });
  }
  if (count > max) {
    throw new AppError(400, 'TOO_MANY_PHOTOS', `Please upload no more than ${max} photos.`, {
      min,
      max,
    });
  }
}

function parseNonEmptyString(val: unknown, fieldName: string): string {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', `${fieldName} must be a non-empty string.`);
  }
  return val.trim();
}

function parseCategoryId(val: unknown): string {
  if (typeof val !== 'string' || !OBJECT_ID_REGEX.test(val.trim())) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'categoryId must be a valid 24-character hexadecimal ObjectId.',
    );
  }
  // Lower-case like ObjectId#toString() so string comparisons with stored ids are exact.
  return val.trim().toLowerCase();
}

function parseAgeRange(raw: unknown): ToyAgeRange {
  let val = raw;
  if (typeof val === 'string') {
    try {
      val = JSON.parse(val);
    } catch {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'ageRange must be a valid object with whole non-negative integers minAge and maxAge.',
      );
    }
  }

  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'ageRange must be an object containing minAge and maxAge.',
    );
  }

  const obj = val as Record<string, unknown>;
  const minAge = typeof obj.minAge === 'string' ? Number(obj.minAge) : obj.minAge;
  const maxAge = typeof obj.maxAge === 'string' ? Number(obj.maxAge) : obj.maxAge;

  if (
    typeof minAge !== 'number' ||
    typeof maxAge !== 'number' ||
    !Number.isInteger(minAge) ||
    !Number.isInteger(maxAge) ||
    minAge < 0 ||
    maxAge < 0
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'ageRange minAge and maxAge must be whole non-negative integers.',
    );
  }

  if (minAge > maxAge) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'ageRange minAge must be less than or equal to maxAge.',
    );
  }

  return { minAge, maxAge };
}

export function validateCreateToyListingInput(raw: unknown): CreateToyListingInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Listing payload must be an object.');
  }

  const data = raw as Record<string, unknown>;

  // Disallow client-controlled actor/status fields
  if ('ownerId' in data && data.ownerId !== undefined) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Field "ownerId" is not allowed in input.');
  }
  if ('owner' in data && data.owner !== undefined) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Field "owner" is not allowed in input.');
  }
  if ('status' in data && data.status !== undefined) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Field "status" is not allowed in input.');
  }
  if ('sold' in data && data.sold !== undefined) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Field "sold" is not allowed in input.');
  }

  const title = parseNonEmptyString(data.title, 'title');
  const description = parseNonEmptyString(data.description, 'description');
  const condition = parseNonEmptyString(data.condition, 'condition');
  const categoryId = parseCategoryId(data.categoryId);

  if (data.listingType !== 'rent' && data.listingType !== 'sell') {
    throw new AppError(400, 'VALIDATION_ERROR', 'listingType must be "rent" or "sell".');
  }
  const listingType: ListingType = data.listingType;

  const rawPrice = data.priceOrRate !== undefined ? data.priceOrRate : data.price;
  if (rawPrice === undefined || rawPrice === null || rawPrice === '') {
    throw new AppError(400, 'VALIDATION_ERROR', 'priceOrRate is required.');
  }
  const parsedPrice = typeof rawPrice === 'string' ? Number(rawPrice.trim()) : Number(rawPrice);
  if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'priceOrRate must be a positive number (> 0).');
  }

  let parsedDeposit: number | undefined;
  const rawDeposit = data.depositPrice !== undefined ? data.depositPrice : data.deposit;

  if (listingType === 'rent') {
    if (rawDeposit === undefined || rawDeposit === null || rawDeposit === '') {
      throw new AppError(400, 'VALIDATION_ERROR', 'depositPrice is required for rent listings.');
    }
    const num = typeof rawDeposit === 'string' ? Number(rawDeposit.trim()) : Number(rawDeposit);
    if (!Number.isFinite(num) || num < 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'depositPrice must be a non-negative number (>= 0) for rent listings.',
      );
    }
    parsedDeposit = num;
  } else {
    // listingType === 'sell'
    if (rawDeposit !== undefined && rawDeposit !== null && rawDeposit !== '') {
      throw new AppError(400, 'VALIDATION_ERROR', 'depositPrice is not allowed for sell listings.');
    }
    parsedDeposit = undefined;
  }

  if (data.quantity !== undefined && data.quantity !== null && data.quantity !== '') {
    const parsedQty =
      typeof data.quantity === 'string' ? Number(data.quantity.trim()) : Number(data.quantity);
    if (parsedQty !== 1) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Quantity must be 1.');
    }
  }

  const ageRange = parseAgeRange(data.ageRange);

  return {
    title,
    description,
    condition,
    categoryId,
    listingType,
    priceOrRate: parsedPrice,
    ...(parsedDeposit !== undefined ? { depositPrice: parsedDeposit } : {}),
    ageRange,
    quantity: 1,
    safetyDeclaration: parseSafetyDeclaration(data.safetyDeclaration),
    ...withSmallParts(parseHasSmallParts(data.hasSmallParts)),
  };
}

const withSmallParts = (hasSmallParts: boolean | undefined) =>
  hasSmallParts !== undefined ? { hasSmallParts } : {};

export function validateUpdateToyListingInput(raw: unknown): UpdateToyListingInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Update payload must be an object.');
  }

  const data = raw as Record<string, unknown>;

  // Disallow client-controlled actor/status/quantity fields
  if ('ownerId' in data && data.ownerId !== undefined) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Field "ownerId" is not allowed in update.');
  }
  if ('owner' in data && data.owner !== undefined) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Field "owner" is not allowed in update.');
  }
  if ('status' in data && data.status !== undefined) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Field "status" is not allowed in update.');
  }
  if ('sold' in data && data.sold !== undefined) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Field "sold" is not allowed in update.');
  }
  if ('quantity' in data && data.quantity !== undefined) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Field "quantity" cannot be updated.');
  }

  const result: UpdateToyListingInput = {
    safetyDeclaration: parseSafetyDeclaration(data.safetyDeclaration),
    ...withSmallParts(parseHasSmallParts(data.hasSmallParts)),
  };

  if (data.title !== undefined) {
    result.title = parseNonEmptyString(data.title, 'title');
  }

  if (data.description !== undefined) {
    result.description = parseNonEmptyString(data.description, 'description');
  }

  if (data.condition !== undefined) {
    result.condition = parseNonEmptyString(data.condition, 'condition');
  }

  if (data.categoryId !== undefined) {
    result.categoryId = parseCategoryId(data.categoryId);
  }

  if (data.ageRange !== undefined) {
    result.ageRange = parseAgeRange(data.ageRange);
  }

  if (data.listingType !== undefined) {
    if (data.listingType !== 'rent' && data.listingType !== 'sell') {
      throw new AppError(400, 'VALIDATION_ERROR', 'listingType must be "rent" or "sell".');
    }
    result.listingType = data.listingType;
  }

  const rawPrice = data.priceOrRate !== undefined ? data.priceOrRate : data.price;
  if (rawPrice !== undefined) {
    if (rawPrice === null || rawPrice === '') {
      throw new AppError(400, 'VALIDATION_ERROR', 'priceOrRate cannot be empty.');
    }
    const parsedPrice = typeof rawPrice === 'string' ? Number(rawPrice.trim()) : Number(rawPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'priceOrRate must be a positive number (> 0).');
    }
    result.priceOrRate = parsedPrice;
  }

  const rawDeposit = data.depositPrice !== undefined ? data.depositPrice : data.deposit;
  if (rawDeposit !== undefined) {
    if (result.listingType === 'sell') {
      throw new AppError(400, 'VALIDATION_ERROR', 'depositPrice is not allowed for sell listings.');
    }
    if (rawDeposit === null || rawDeposit === '') {
      throw new AppError(400, 'VALIDATION_ERROR', 'depositPrice cannot be empty.');
    }
    const parsedDeposit =
      typeof rawDeposit === 'string' ? Number(rawDeposit.trim()) : Number(rawDeposit);
    if (!Number.isFinite(parsedDeposit) || parsedDeposit < 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'depositPrice must be a non-negative number (>= 0).',
      );
    }
    result.depositPrice = parsedDeposit;
  }

  return result;
}
