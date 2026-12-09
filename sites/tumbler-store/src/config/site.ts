// Store-wide settings. Everything marked TODO(owner) or UNVERIFIED must be decided
// or checked before launch — see README "Before you go live".

export const SITE = {
  // TODO(owner): replacement brand name, checked on USPTO / Etsy / Google first.
  // Do NOT use "FTX Precision CO" or "FORGED EDC".
  brandName: 'BRAND NAME TBD',
  tagline: 'Engraved with your name, date or coordinates.',
  description:
    'Laser-engraved 20 oz insulated tumbler in matte black. Your name, a date or coordinates, checked by a person before it is made.',
  // Customer replies to proof emails, contact and bulk forms go here.
  contactEmail: 'DigitalDesignsbyKoi@gmail.com',
  // UNVERIFIED — used for the change-window deadline shown to customers. Owner to confirm.
  businessTimeZone: 'America/Los_Angeles',
  // [v2] How long the customer has to reply with a correction. Owner to confirm 12 or 24.
  changeWindowHours: 12,
  remakePromise: 'If we make a mistake, we remake it free.',
  // [v2] Gift note: decision pending (plan §11 item 7). The field, validation and
  // storage are built; it stays hidden until this is true AND the sample shows what
  // the packing slip looks like.
  giftNoteEnabled: false,
} as const;

export type SiteConfig = typeof SITE;
