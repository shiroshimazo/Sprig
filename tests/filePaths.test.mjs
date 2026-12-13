import assert from "node:assert/strict";
import { test } from "node:test";
import { changedTreePaths, fileName, normalizePath, isInsideFolder, stripVerbatimPrefix } from "../src/filePaths.ts";

test("Git markers include exact paths and ancestors but not similarly named siblings", () => {
  const changed = changedTreePaths(["/r/src/a", "/r/src/b", "\\\\?\\C:\\r\\lib\\c"]);
  for (const path of ["/r", "/r/src", "/r/src/b", "\\\\?\\C:\\r\\lib", "\\\\?\\C:\\r\\lib\\c"]) {
    assert.ok(changed.has(path));
  }
  assert.ok(!changed.has("/r/s"));
  assert.ok(!changed.has("/r/src/ab"));
});

test("fileName uses native separators and preserves the filename", () => {
  assert.equal(fileName("/workspace/My File.txt"), "My File.txt");
  if (process.platform === "win32") {
    assert.equal(fileName("\\\\?\\C:\\workspace\\My File.txt"), "My File.txt");
  } else {
    assert.equal(fileName("/workspace/name\\literal"), "name\\literal");
  }
});

test("normalizePath strips the verbatim prefix and matches the plain path", () => {
  assert.equal(normalizePath("\\\\?\\C:\\repo\\src"), normalizePath("C:\\repo\\src"));
});

test("clipboard paths strip the Windows prefix without changing case", () => {
  assert.equal(stripVerbatimPrefix("\\\\?\\C:\\My Project\\File.ts"), "C:\\My Project\\File.ts");
  assert.equal(stripVerbatimPrefix("\\\\?\\UNC\\Server\\Share\\File.ts"), "\\\\Server\\Share\\File.ts");
});

test("POSIX paths keep spaces and literal backslashes in filenames", { skip: process.platform === "win32" }, () => {
  assert.equal(isInsideFolder("/repo/name ", "/repo/name /nested"), true);
  assert.equal(isInsideFolder("/repo/name", "/repo/name "), false);
  assert.equal(isInsideFolder("/repo/name", "/repo/name\\literal"), false);
});

test("normalizePath rewrites verbatim UNC paths to plain UNC paths", () => {
  assert.equal(normalizePath("\\\\?\\UNC\\server\\share"), "\\\\server\\share");
});

test("normalizePath converts forward slashes to backslashes", () => {
  assert.equal(normalizePath("C:/repo/src"), normalizePath("C:\\repo\\src"));
});

test("normalizePath drops trailing separators but keeps the drive root separator", () => {
  assert.equal(normalizePath("C:\\repo\\src\\"), normalizePath("C:\\repo\\src"));
  const expectedRoot = process.platform === "win32" ? "c:\\" : "C:\\";
  assert.equal(normalizePath("C:\\"), expectedRoot);
  assert.equal(normalizePath("C:/"), expectedRoot);
});

test("normalizePath lowercases only on Windows", { skip: process.platform !== "win32" }, () => {
  assert.equal(normalizePath("C:\\Repo\\SRC"), "c:\\repo\\src");
  assert.equal(normalizePath("c:\\repo\\src"), "c:\\repo\\src");
});

test("normalizePath preserves case off Windows", { skip: process.platform === "win32" }, () => {
  assert.equal(normalizePath("C:\\Repo\\SRC"), "C:\\Repo\\SRC");
});

test("isInsideFolder accepts the folder itself", () => {
  assert.equal(isInsideFolder("C:\\repo\\src", "C:\\repo\\src"), true);
});

test("isInsideFolder accepts nested paths", () => {
  assert.equal(isInsideFolder("C:\\repo\\src", "C:\\repo\\src\\components\\App.tsx"), true);
});

test("isInsideFolder rejects siblings that only share a prefix", () => {
  assert.equal(isInsideFolder("C:\\repo\\src", "C:\\repo\\src2"), false);
});

test("isInsideFolder rejects unrelated paths", () => {
  assert.equal(isInsideFolder("C:\\repo\\src", "C:\\other\\file.ts"), false);
});

test("isInsideFolder ignores case on Windows", { skip: process.platform !== "win32" }, () => {
  assert.equal(isInsideFolder("C:\\Repo\\src", "C:\\repo\\SRC\\file.ts"), true);
});
