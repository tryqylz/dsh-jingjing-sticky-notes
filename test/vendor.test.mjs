import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const CLIENT_FILE = join(ROOT, "client.js")
const LOCK_FILE = join(ROOT, "vendor", "katex.lock.json")
const SCRIPT_FILE = join(ROOT, "scripts", "vendor-katex.mjs")
const NOTICE_FILE = join(ROOT, "THIRD_PARTY_NOTICES.md")
const TARBALL_FILE = join(ROOT, ".review", "katex187", "katex-0.18.7.tgz")
const UMD_ANCHOR = '!function(e,t){"object"==typeof exports'
const CSS_LINE_RE = /^([ \t]*)const[ \t]+(_*KATEX_CSS)[ \t]*=[ \t]*("(?:[^"\\]|\\.)*")[ \t]*;?[ \t]*$/

function sha256(value) {
  return createHash("sha256").update(value).digest("hex")
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"))
}

function trimIndent(line) {
  return line.replace(/^[ \t]*/, "")
}

function readClientLines() {
  const text = readFileSync(CLIENT_FILE, "utf8")
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  const lines = text.split(eol)
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop()
  return { text, lines }
}

function findUmdLines(lines) {
  return lines.filter((line) => trimIndent(line).startsWith(UMD_ANCHOR))
}

function findCssLines(lines) {
  return lines.filter((line) => CSS_LINE_RE.test(line))
}

function parseCssLine(line) {
  const match = CSS_LINE_RE.exec(line)
  assert.ok(match, "KATEX_CSS line must be a single-line string literal")
  return JSON.parse(match[3])
}

function runScript(args, options) {
  return spawnSync(process.execPath, [SCRIPT_FILE].concat(args), {
    cwd: ROOT,
    encoding: "utf8",
    ...options,
  })
}

function assertSha(value, label) {
  assert.match(value, /^[0-9a-f]{64}$/, label + " must be a lowercase sha256 hex digest")
}

const lock = readJson(LOCK_FILE)
const client = readClientLines()

test("lock file pins KaTeX 0.18.7 with every fingerprint", () => {
  assert.equal(lock.name, "katex")
  assert.equal(lock.version, "0.18.7")
  assert.equal(lock.license, "MIT")
  assert.equal(lock.source.registry, "https://registry.npmjs.org")
  assert.equal(lock.source.tarballUrl, "https://registry.npmjs.org/katex/-/katex-0.18.7.tgz")
  assert.equal(lock.source.tarballFile, "katex-0.18.7.tgz")
  assert.equal(lock.client.file, "client.js")
  assert.equal(lock.client.jsAnchor, UMD_ANCHOR)
  assert.equal(lock.generatedBy, "scripts/vendor-katex.mjs")
  assert.ok(!Number.isNaN(Date.parse(lock.generatedAt)), "generatedAt must be an ISO timestamp")

  assert.equal(lock.tarball.bytes, 1498417)
  assert.equal(lock.tarball.sha256, "9a80a3fba2367e99bf67b52bfff52e9534c8c7f198e4eaa12699e4f1df9a0bda")
  assertSha(lock.tarball.sha256, "tarball sha256")

  assert.equal(lock.katexMinJs.path, "package/dist/katex.min.js")
  assert.equal(lock.katexMinJs.bytes, 272715)
  assert.equal(lock.katexMinJs.sha256, "10a91b479cd927446ceb60409fb0d72b5d0d05eaf446c9e52fafd64058c84540")

  assert.equal(lock.katexMinCss.path, "package/dist/katex.min.css")
  assert.equal(lock.katexMinCss.bytes, 24788)
  assert.equal(lock.katexMinCss.sha256, "50d9c78e03da144a021001b7de679133355179bcb06fd11e9e309223056a03dd")

  assert.equal(lock.cssWithoutFontFace.fontFaceRules, 20)
  assert.equal(lock.cssWithoutFontFace.bytes, 19705)
  assert.equal(lock.cssWithoutFontFace.sha256, "ec65f1dcb3e741f9339281b63e45494b4779cff1d2db4a11e711574b90cac43f")
  assert.equal(lock.cssWithoutFontFace.removedBytes, lock.katexMinCss.bytes - lock.cssWithoutFontFace.bytes)

  assert.equal(lock.licenseFile.path, "package/LICENSE")
  assert.equal(lock.licenseFile.bytes, 1107)
  assert.equal(lock.licenseFile.sha256, "766ccc1f306c885aa45542a9846bbd0a505b27a0374f146778171c2254ce18e3")
})

test("THIRD_PARTY_NOTICES reproduces the pinned KaTeX license verbatim", () => {
  const notice = readFileSync(NOTICE_FILE, "utf8")
  const match = /```text\n([\s\S]*?)```/.exec(notice)
  assert.ok(match, "THIRD_PARTY_NOTICES.md must contain a text code block with the license")
  const licenseText = match[1]
  assert.equal(Buffer.byteLength(licenseText, "utf8"), lock.licenseFile.bytes)
  assert.equal(sha256(Buffer.from(licenseText, "utf8")), lock.licenseFile.sha256)
  assert.match(licenseText, /^The MIT License \(MIT\)\n/)
  assert.match(licenseText, /Copyright \(c\) 2013-2020 Khan Academy and other contributors\n/)
  assert.ok(licenseText.endsWith("\n"), "the license block must keep the final newline")
  assert.ok(!licenseText.includes("\r\n"), "the license block must use LF line endings")
})

test("client.js embeds the pinned KaTeX UMD exactly once", () => {
  const umdLines = findUmdLines(client.lines)
  assert.equal(umdLines.length, 1, "client.js must contain exactly one KaTeX UMD line")
  assert.ok(umdLines[0].startsWith(UMD_ANCHOR), "the UMD line must start at column 0")
  assert.equal(Buffer.byteLength(umdLines[0], "utf8"), lock.katexMinJs.bytes)
  assert.equal(sha256(Buffer.from(umdLines[0], "utf8")), lock.katexMinJs.sha256)
})

test("client.js embeds the CSS without @font-face or data fonts", () => {
  const cssLines = findCssLines(client.lines)
  assert.equal(cssLines.length, 1, "client.js must contain exactly one KATEX_CSS line")
  const css = parseCssLine(cssLines[0])
  assert.equal(Buffer.byteLength(css, "utf8"), lock.cssWithoutFontFace.bytes)
  assert.equal(sha256(Buffer.from(css, "utf8")), lock.cssWithoutFontFace.sha256)
  assert.ok(!client.text.includes("@font-face"), "client.js must not contain @font-face")
  assert.ok(!client.text.includes("data:font"), "client.js must not embed fonts as data URIs")
  assert.ok(!css.includes("@font-face"), "inline KaTeX CSS must not contain @font-face")
  assert.ok(!css.includes("data:font"), "inline KaTeX CSS must not embed fonts")
})

test("--check verifies client.js against the lock file without writing", () => {
  const clientBefore = readFileSync(CLIENT_FILE)
  const lockBefore = readFileSync(LOCK_FILE)
  const result = runScript(["--check"])
  assert.equal(result.status, 0, "vendor-katex --check failed: " + result.stdout + result.stderr)
  assert.match(result.stdout, /vendor check passed/)
  assert.match(result.stdout, /client\.js inline KaTeX JS: 272715 B, sha256 10a91b/)
  assert.match(result.stdout, /client\.js inline KaTeX CSS: 19705 B, sha256 ec65f1d/)
  assert.ok(readFileSync(CLIENT_FILE).equals(clientBefore), "--check must not modify client.js")
  assert.ok(readFileSync(LOCK_FILE).equals(lockBefore), "--check must not modify the lock file")
})

test("missing --tgz target fails clearly before touching client.js", () => {
  const clientBefore = readFileSync(CLIENT_FILE)
  const result = runScript(["--tgz", join(ROOT, "vendor", "katex-0.18.7.tgz"), "--lock-only"])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /tarball not found/)
  assert.match(result.stderr, /--tgz/)
  assert.ok(readFileSync(CLIENT_FILE).equals(clientBefore), "a failed run must not modify client.js")
})

const localTarball = existsSync(TARBALL_FILE) ? TARBALL_FILE : null

test("default mode rewrites the two anchor lines from a local tarball", { skip: localTarball ? false : "local KaTeX tarball not available" }, () => {
  const workspace = createTempWorkspace()
  try {
    const clientFile = join(workspace, "client.js")
    writeFileSync(
      clientFile,
      [
        "const module = { exports: {} }",
        "const exports = module.exports",
        UMD_ANCHOR + "placeholder()",
        '    const KATEX_CSS = "placeholder"',
        "console.log(module.exports)",
        "",
      ].join("\n"),
    )
    const result = spawnSync(process.execPath, [join(workspace, "scripts", "vendor-katex.mjs"), "--tgz", localTarball], { cwd: workspace, encoding: "utf8" })
    assert.equal(result.status, 0, "vendor-katex rewrite failed: " + result.stdout + result.stderr)
    assert.match(result.stdout, /replaced the inline KaTeX JS and CSS lines/)

    const rewritten = readFileSync(clientFile, "utf8").split("\n")
    assert.equal(rewritten.length, 6)
    assert.equal(rewritten[0], "const module = { exports: {} }")
    assert.equal(rewritten[1], "const exports = module.exports")
    assert.ok(rewritten[2].startsWith(UMD_ANCHOR))
    assert.equal(Buffer.byteLength(rewritten[2], "utf8"), lock.katexMinJs.bytes)
    assert.equal(sha256(Buffer.from(rewritten[2], "utf8")), lock.katexMinJs.sha256)
    assert.match(rewritten[3], /^ {4}const KATEX_CSS = "/)
    assert.ok(!rewritten[3].endsWith(";"), "the KATEX_CSS line must keep the project style without a trailing semicolon")
    assert.equal(sha256(Buffer.from(parseCssLine(rewritten[3]), "utf8")), lock.cssWithoutFontFace.sha256)
    assert.equal(rewritten[4], "console.log(module.exports)")

    const check = spawnSync(process.execPath, [join(workspace, "scripts", "vendor-katex.mjs"), "--check"], { cwd: workspace, encoding: "utf8" })
    assert.equal(check.status, 0, "rewritten workspace failed --check: " + check.stdout + check.stderr)
  } finally {
    rmSync(workspace, { recursive: true, force: true })
  }
})

test("duplicate anchors fail and leave client.js untouched", { skip: localTarball ? false : "local KaTeX tarball not available" }, () => {
  const workspace = createTempWorkspace()
  try {
    const clientFile = join(workspace, "client.js")
    const duplicated = [UMD_ANCHOR + "A", UMD_ANCHOR + "B", '    const KATEX_CSS = "x"', ""].join("\n")
    writeFileSync(clientFile, duplicated)
    const result = spawnSync(process.execPath, [join(workspace, "scripts", "vendor-katex.mjs"), "--tgz", localTarball], { cwd: workspace, encoding: "utf8" })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /exactly one KaTeX UMD line/)
    assert.equal(readFileSync(clientFile, "utf8"), duplicated)
  } finally {
    rmSync(workspace, { recursive: true, force: true })
  }
})

function createTempWorkspace() {
  const base = join(ROOT, ".review", "tmp")
  mkdirSync(base, { recursive: true })
  const workspace = mkdtempSync(join(base, "vendor-test-"))
  mkdirSync(join(workspace, "scripts"), { recursive: true })
  mkdirSync(join(workspace, "vendor"), { recursive: true })
  copyFileSync(SCRIPT_FILE, join(workspace, "scripts", "vendor-katex.mjs"))
  return workspace
}
