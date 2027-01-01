import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getAddressError,
  getCommitMessageError,
  getEntryNameCharacterError,
  getEntryNameError,
  getPromptError,
  getSearchQueryError,
  trimEntryName,
  VALIDATION_TOAST_MESSAGE,
} from "../src/Validation.ts";
import { getUserMessage } from "../src/UserMessage.ts";

test("entry names trim spaces, reject empty and invalid names", () => {
  assert.equal(trimEntryName("  notes.txt  "), "notes.txt");
  assert.equal(getEntryNameError("   "), "Enter a name.");
  assert.equal(getEntryNameError("a/b"), 'Name cannot use \\ / : * ? " < > |.');
  assert.equal(getEntryNameCharacterError("a?b"), 'Name cannot use \\ / : * ? " < > |.');
  assert.equal(getEntryNameCharacterError("a b.txt"), null);
  assert.equal(getEntryNameError("CON.txt"), "This name is reserved. Choose another.");
  assert.equal(getEntryNameError("notes."), "Name cannot end with a period.");
  assert.equal(getEntryNameError("."), "Name cannot be . or ..");
  assert.equal(getEntryNameError("x".repeat(255)), null);
  assert.equal(getEntryNameError("x".repeat(256)), "Name must be 255 characters or fewer.");
  assert.equal(getEntryNameError("<script>alert(1)</script>"), 'Name cannot use \\ / : * ? " < > |.');
  assert.equal(getEntryNameError("  notes.txt  "), null);
});

test("commit messages and prompts require trimmed text within limits", () => {
  assert.equal(getCommitMessageError("  "), "Enter a commit message.");
  assert.equal(getCommitMessageError("fix login"), null);
  assert.equal(getCommitMessageError("x".repeat(5000)), null);
  assert.equal(getCommitMessageError("x".repeat(5001)), "Commit message must be 5000 characters or fewer.");
  assert.equal(getCommitMessageError("<script>alert(1)</script>"), null);
  assert.equal(getPromptError("   "), "Enter a message.");
  assert.equal(getPromptError("hello"), null);
  assert.equal(getPromptError("x".repeat(10000)), null);
  assert.equal(getPromptError("x".repeat(10001)), "Message must be 10000 characters or fewer.");
  assert.equal(getPromptError("<script>alert(1)</script>"), null);
});

test("addresses and search queries enforce format and length", () => {
  assert.equal(getAddressError("  "), "Enter an address or search term.");
  assert.equal(getAddressError("  example.com  "), null);
  assert.equal(getAddressError("https://example.com/path"), null);
  assert.equal(getAddressError("file:///secret.txt"), "Use an http:// or https:// address.");
  assert.equal(getAddressError("x".repeat(2048)), null);
  assert.equal(getAddressError("x".repeat(2049)), "Address must be 2048 characters or fewer.");
  assert.equal(getSearchQueryError("app"), null);
  assert.equal(getSearchQueryError("x".repeat(256)), null);
  assert.equal(getSearchQueryError("x".repeat(257)), "Search must be 256 characters or fewer.");
  assert.equal(VALIDATION_TOAST_MESSAGE, "Please fix the highlighted fields.");
});

test("server messages hide technical details behind a fallback", () => {
  assert.equal(getUserMessage("File changed outside the app. Save was canceled; your edits are still available.", "Could not save."), "File changed outside the app. Save was canceled; your edits are still available.");
  assert.equal(getUserMessage("Cannot create file: C:\\secret\\notes.txt", "Could not create the file. Try again."), "Could not create the file. Try again.");
  assert.equal(getUserMessage(new Error("Access denied."), "Could not open the file. Try again."), "Access denied.");
  assert.equal(getUserMessage(null, "Could not open the file. Try again."), "Could not open the file. Try again.");
});
