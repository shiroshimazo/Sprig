export const MAX_ENTRY_NAME_LENGTH = 255;
export const MAX_COMMIT_MESSAGE_LENGTH = 5000;
export const MAX_PROMPT_LENGTH = 10000;
export const MAX_ADDRESS_LENGTH = 2048;
export const MAX_SEARCH_QUERY_LENGTH = 256;

export const VALIDATION_TOAST_MESSAGE = "Please fix the highlighted fields.";

export const ENTRY_NAME_HINT = 'Cannot use \\ / : * ? " < > |.';
export const PROMPT_HINT = `Up to ${MAX_PROMPT_LENGTH} characters.`;
export const COMMIT_MESSAGE_HINT = `Up to ${MAX_COMMIT_MESSAGE_LENGTH} characters. Ctrl+Enter commits staged changes.`;

const FORBIDDEN_ENTRY_CHARACTERS = /[\\/:*?"<>|\u0000-\u001f\u007f]/;
const RESERVED_ENTRY_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\..*)?$/i;

export function trimEntryName(name: string): string {
  return name.trim();
}

export function getEntryNameCharacterError(name: string): string | null {
  return FORBIDDEN_ENTRY_CHARACTERS.test(name) ? 'Name cannot use \\ / : * ? " < > |.' : null;
}

export function getEntryNameError(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Enter a name.";
  if ([...trimmed].length > MAX_ENTRY_NAME_LENGTH) return `Name must be ${MAX_ENTRY_NAME_LENGTH} characters or fewer.`;
  const characterError = getEntryNameCharacterError(trimmed);
  if (characterError) return characterError;
  if (trimmed === "." || trimmed === "..") return "Name cannot be . or ..";
  if (trimmed.endsWith(".")) return "Name cannot end with a period.";
  if (RESERVED_ENTRY_NAME.test(trimmed)) return "This name is reserved. Choose another.";
  return null;
}

export function getCommitMessageError(message: string): string | null {
  const trimmed = message.trim();
  if (!trimmed) return "Enter a commit message.";
  if ([...trimmed].length > MAX_COMMIT_MESSAGE_LENGTH) return `Commit message must be ${MAX_COMMIT_MESSAGE_LENGTH} characters or fewer.`;
  return null;
}

export function getPromptError(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return "Enter a message.";
  if ([...trimmed].length > MAX_PROMPT_LENGTH) return `Message must be ${MAX_PROMPT_LENGTH} characters or fewer.`;
  return null;
}

export function getAddressError(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return "Enter an address or search term.";
  if ([...trimmed].length > MAX_ADDRESS_LENGTH) return `Address must be ${MAX_ADDRESS_LENGTH} characters or fewer.`;
  if (trimmed.includes("://") && !/\s/.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "Use an http:// or https:// address.";
    } catch {
      return "Enter a valid HTTP or HTTPS address.";
    }
  }
  return null;
}

export function getSearchQueryError(query: string): string | null {
  return [...query].length > MAX_SEARCH_QUERY_LENGTH ? `Search must be ${MAX_SEARCH_QUERY_LENGTH} characters or fewer.` : null;
}
