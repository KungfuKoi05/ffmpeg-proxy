// Text that cannot be engraved. Matching is whole-phrase and case-insensitive:
// dots and apostrophes are dropped and other punctuation becomes a space before
// comparing, so "U.S. Army", "us army" and "US-ARMY" all match "us army".
//
// Keep these lists short and reviewed by the owner. Every blocked attempt is logged
// server-side (text only) so false blocks can be found and fixed.

// Branch names need a licence (plan §5). TODO(owner): add rank / insignia words.
export const BLOCKED_PHRASES: string[] = [
  'army',
  'navy',
  'marines',
  'marine corps',
  'marinecorps',
  'usmc',
  'air force',
  'airforce',
  'space force',
  'spaceforce',
  'coast guard',
  'coastguard',
  'us army',
  'usarmy',
  'us navy',
  'usnavy',
];

// [v2] Checked BEFORE the blocklist, so common non-military phrases still work.
export const ALLOWED_PHRASES: string[] = ['navy blue', 'old navy'];

// Profanity / slurs. Whole words only. TODO(owner): review and extend.
export const PROFANITY: string[] = [
  'fuck', 'fucking', 'fucker', 'fucked', 'motherfucker',
  'shit', 'shitty', 'bullshit',
  'bitch', 'cunt', 'dick', 'cock', 'pussy', 'asshole', 'bastard',
  'slut', 'whore', 'twat', 'wanker',
  'fag', 'faggot', 'nigger', 'nigga', 'retard', 'kike', 'spic', 'chink',
];
