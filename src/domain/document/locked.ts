import type { BlockType, TextHint } from "@/domain/document/types";

/**
 * Identity detection (R-43). Contact details and the candidate's name must survive every
 * transformation untouched: inventing or "correcting" an email address is a data-integrity
 * failure, not a style choice.
 *
 * The rules are intentionally conservative. A false negative (an unlocked block that happens
 * to hold an address) costs an edit; a false positive would silently freeze content.
 */
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const PHONE = /(?:\+\d{1,3}[\s-]?)?(?:\(\d{2,4}\)[\s-]?)?\d{3,4}[\s-]?\d{3,4}(?:[\s-]?\d{2,4})?/;
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b(?:linkedin\.com|github\.com)\/\S+/i;

const CONTACT_SECTION = /\b(contact|personal|personal details|profile|header|identity|details)\b/i;

const CONTACT_LABEL =
  /^(?:name|e-?mail|phone|mobile|tel|address|location|website|portfolio|linkedin|github)\s*[:：]/i;

/**
 * A phone-shaped run must also contain enough digits to avoid matching dates and ranges.
 * Digits are counted in the matched run only: counting the whole block would false-lock
 * ordinary paragraphs whose years and metrics add up to 9+ digits ("2021-2024 … 40%").
 */
function looksLikePhone(text: string): boolean {
  const match = text.match(PHONE);
  if (!match) return false;
  const digits = match[0].replace(/\D/g, "");
  return digits.length >= 9 && digits.length <= 15;
}

export function isContactText(text: string): boolean {
  return (
    EMAIL.test(text) || LINK.test(text) || looksLikePhone(text) || CONTACT_LABEL.test(text.trim())
  );
}

export function detectLockedBlock(input: {
  type: BlockType;
  text: string;
  sectionTitle: string;
  hint?: TextHint;
}): boolean {
  if (input.type === "heading") return false;
  if (isContactText(input.text)) return true;

  // A "Contact" style block is identity by construction, even without an address in it.
  if (CONTACT_SECTION.test(input.sectionTitle) && input.text.trim().length <= 120) return true;

  if (input.hint?.styleName && /contact|personal/i.test(input.hint.styleName)) return true;

  return false;
}
