#!/usr/bin/env node
// Vendor the pinned KaTeX release into client.js.
//
// Default mode:
//   1. read the pinned npm tarball from --tgz (a file or a directory) or download it;
//   2. verify the tarball, katex.min.js, katex.min.css and LICENSE by sha256;
//   3. remove every @font-face rule from katex.min.css;
//   4. replace the two anchor lines in client.js in place;
//   5. write vendor/katex.lock.json.
//
// Check mode (--check):
//   read client.js and vendor/katex.lock.json, recompute the hashes of the inline
//   JS and CSS and the lock fingerprints, then exit non-zero on mismatch.
//   It never uses the network and never writes files.
//
// Lock-only mode (--lock-only):
//   verify the tarball and rewrite vendor/katex.lock.json but leave client.js
//   untouched. Useful before the client.js integration lands.
//
// Only Node.js built-in modules are used.

import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { get as httpsGet } from "node:https"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { gunzipSync } from "node:zlib"

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const CLIENT_FILE = join(ROOT, "client.js")
const LOCK_FILE = join(ROOT, "vendor", "katex.lock.json")

// Fingerprints of the pinned release. Recompute and update these when bumping KaTeX.
const PACKAGE = {
  name: "katex",
  version: "0.18.7",
  license: "MIT",
  tarballFile: "katex-0.18.7.tgz",
  tarballUrl: "https://registry.npmjs.org/katex/-/katex-0.18.7.tgz",
  tarballBytes: 1498417,
  tarballSha256: "9a80a3fba2367e99bf67b52bfff52e9534c8c7f198e4eaa12699e4f1df9a0bda",
  jsPath: "package/dist/katex.min.js",
  jsBytes: 272715,
  jsSha256: "10a91b479cd927446ceb60409fb0d72b5d0d05eaf446c9e52fafd64058c84540",
  cssPath: "package/dist/katex.min.css",
  cssBytes: 24788,
  cssSha256: "50d9c78e03da144a021001b7de679133355179bcb06fd11e9e309223056a03dd",
  cssFontFaceRules: 20,
  cssRemovedBytes: 5083,
  cssStrippedBytes: 19705,
  cssStrippedSha256: "ec65f1dcb3e741f9339281b63e45494b4779cff1d2db4a11e711574b90cac43f",
  licensePath: "package/LICENSE",
  licenseBytes: 1107,
  licenseSha256: "766ccc1f306c885aa45542a9846bbd0a505b27a0374f146778171c2254ce18e3",
}

const UMD_ANCHOR = '!function(e,t){"object"==typeof exports'
const CSS_LINE_RE = /^([ \t]*)const[ \t]+(_*KATEX_CSS)[ \t]*=[ \t]*("(?:[^"\\]|\\.)*")[ \t]*(;?)[ \t]*$/

function sha256(value) {
  return createHash("sha256").update(value).digest("hex")
}

function fail(message) {
  throw new Error(message)
}

function readLockIfExists() {
  if (!existsSync(LOCK_FILE)) return null
  try {
    return JSON.parse(readFileSync(LOCK_FILE, "utf8"))
  } catch (error) {
    fail("cannot parse " + LOCK_FILE + ": " + error.message)
  }
}

function readLock() {
  const lock = readLockIfExists()
  if (!lock) fail("vendor/katex.lock.json not found; run node scripts/vendor-katex.mjs first")
  return lock
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === "object") {
    const result = {}
    for (const key of Object.keys(value).sort()) result[key] = canonical(value[key])
    return result
  }
  return value
}

function sameJson(left, right) {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right))
}

function stripGeneratedAt(lock) {
  const copy = { ...lock }
  delete copy.generatedAt
  return copy
}

function isZeroBlock(block) {
  for (const byte of block) {
    if (byte !== 0) return false
  }
  return true
}

function readTarString(block, offset, length) {
  return block.subarray(offset, offset + length).toString("utf8").replace(/\0.*$/, "")
}

function readTarOctal(block, offset, length) {
  const text = readTarString(block, offset, length).trim()
  if (!text) return 0
  const value = parseInt(text, 8)
  if (Number.isNaN(value)) fail("invalid tar header: cannot parse octal field " + JSON.stringify(text))
  return value
}

function headerChecksumMatches(block) {
  const stored = readTarOctal(block, 148, 8)
  let sum = 0
  for (let index = 0; index < 512; index += 1) {
    sum += index >= 148 && index < 156 ? 32 : block[index]
  }
  return stored === sum
}

function parsePaxRecords(data) {
  const records = {}
  const text = data.toString("utf8")
  let offset = 0
  while (offset < text.length) {
    const space = text.indexOf(" ", offset)
    if (space === -1) break
    const length = parseInt(text.slice(offset, space), 10)
    if (!Number.isFinite(length) || length <= 0) break
    const record = text.slice(space + 1, offset + length - 1)
    const equals = record.indexOf("=")
    if (equals > 0) records[record.slice(0, equals)] = record.slice(equals + 1)
    offset += length
  }
  return records
}

function extractTarGz(gzBuffer) {
  let buffer
  try {
    buffer = gunzipSync(gzBuffer)
  } catch (error) {
    fail("cannot gunzip the tarball: " + error.message)
  }
  const entries = new Map()
  let offset = 0
  let paxPath = null
  while (offset + 512 <= buffer.length) {
    const header = buffer.subarray(offset, offset + 512)
    if (isZeroBlock(header)) {
      offset += 512
      continue
    }
    if (!headerChecksumMatches(header)) fail("invalid tar header checksum at offset " + offset)
    const name = readTarString(header, 0, 100)
    const prefix = readTarString(header, 345, 155)
    const size = readTarOctal(header, 124, 12)
    const type = String.fromCharCode(header[156])
    const dataStart = offset + 512
    if (dataStart + size > buffer.length) fail("truncated tar entry: " + name)
    const data = buffer.subarray(dataStart, dataStart + size)
    offset = dataStart + Math.ceil(size / 512) * 512
    if (type === "x") {
      paxPath = parsePaxRecords(data).path || null
      continue
    }
    if (type === "g" || type === "L") continue
    if (type !== "0" && type !== "\0") continue
    const fullName = (paxPath || (prefix ? prefix + "/" + name : name)).replace(/^\.\//, "")
    paxPath = null
    entries.set(fullName, Buffer.from(data))
  }
  if (entries.size === 0) fail("the tarball contains no file entries")
  return entries
}

function verifyAsset(entries, path, expectedBytes, expectedSha256) {
  const data = entries.get(path)
  if (!data) fail("tarball is missing " + path)
  verifyBuffer(path, data, expectedBytes, expectedSha256)
  return data
}

function verifyBuffer(label, data, expectedBytes, expectedSha256) {
  if (data.length !== expectedBytes) {
    fail(label + ": expected " + expectedBytes + " bytes, got " + data.length)
  }
  const digest = sha256(data)
  if (digest !== expectedSha256) {
    fail(label + ": expected sha256 " + expectedSha256 + ", got " + digest)
  }
  return digest
}

function stripFontFaces(css) {
  const pattern = /@font-face\s*\{[^{}]*\}/g
  const rules = css.match(pattern) || []
  const stripped = css.replace(pattern, "")
  if (stripped.includes("@font-face")) fail("failed to remove every @font-face rule from katex.min.css")
  if (stripped.includes("data:font")) fail("stripped CSS still embeds a font as a data URI")
  return { css: stripped, rules: rules.length, removedBytes: Buffer.byteLength(css) - Buffer.byteLength(stripped) }
}

function resolveTarballPath(target) {
  let file = resolve(target)
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, PACKAGE.tarballFile)
  if (!existsSync(file)) {
    fail("tarball not found: " + file + " (pass --tgz with the npm pack output, or omit --tgz to download from the npm registry)")
  }
  return file
}

function downloadTarball(url, redirects) {
  const hop = typeof redirects === "number" ? redirects : 0
  return new Promise((resolveDownload, rejectDownload) => {
    const request = httpsGet(url, { headers: { "user-agent": "dsh-sticky-notes-vendor-katex" } }, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location && hop < 5) {
        response.resume()
        downloadTarball(new URL(response.headers.location, url).toString(), hop + 1).then(resolveDownload, rejectDownload)
        return
      }
      if (response.statusCode !== 200) {
        response.resume()
        rejectDownload(new Error("download failed: HTTP " + response.statusCode + " for " + url))
        return
      }
      const chunks = []
      response.on("data", (chunk) => chunks.push(chunk))
      response.on("end", () => resolveDownload(Buffer.concat(chunks)))
      response.on("error", rejectDownload)
    })
    request.on("error", (error) => {
      rejectDownload(new Error("download failed: " + error.message + " (network unavailable? pass --tgz with a local npm pack output instead)"))
    })
  })
}

function readClientFile() {
  const text = readFileSync(CLIENT_FILE, "utf8")
  const eol = text.includes("\r\n") ? "\r\n" : "\n"
  const lines = text.split(eol)
  const finalNewline = lines.length > 1 && lines[lines.length - 1] === ""
  if (finalNewline) lines.pop()
  return { eol, lines, finalNewline }
}

function serializeClient(state) {
  return state.lines.join(state.eol) + (state.finalNewline ? state.eol : "")
}

function trimIndent(line) {
  return line.replace(/^[ \t]*/, "")
}

function locateUmdLine(lines) {
  const hits = []
  lines.forEach((line, index) => {
    if (trimIndent(line).startsWith(UMD_ANCHOR)) hits.push(index)
  })
  if (hits.length !== 1) {
    fail("expected exactly one KaTeX UMD line in client.js starting with " + JSON.stringify(UMD_ANCHOR) + ", found " + hits.length)
  }
  return hits[0]
}

function parseCssLine(line) {
  const match = CSS_LINE_RE.exec(line)
  if (!match) return null
  let css
  try {
    css = JSON.parse(match[3])
  } catch (error) {
    fail("cannot parse the KATEX_CSS string literal: " + error.message)
  }
  return { indent: match[1], name: match[2], literal: match[3], css, semicolon: match[4] === ";" }
}

function locateCssLine(lines) {
  const hits = []
  lines.forEach((line, index) => {
    if (parseCssLine(line)) hits.push(index)
  })
  if (hits.length !== 1) fail("expected exactly one const KATEX_CSS line in client.js, found " + hits.length)
  return { index: hits[0], parsed: parseCssLine(lines[hits[0]]) }
}

function assertNoInlineFonts(text) {
  if (text.includes("@font-face")) fail("client.js must not contain @font-face rules")
  if (text.includes("data:font")) fail("client.js must not embed fonts as data URIs")
}

function buildLock(assets) {
  return {
    name: PACKAGE.name,
    version: PACKAGE.version,
    license: PACKAGE.license,
    source: {
      registry: "https://registry.npmjs.org",
      tarballUrl: PACKAGE.tarballUrl,
      tarballFile: PACKAGE.tarballFile,
    },
    tarball: {
      bytes: assets.tarballBytes,
      sha256: assets.tarballSha256,
    },
    katexMinJs: {
      path: PACKAGE.jsPath,
      bytes: assets.jsBytes,
      sha256: assets.jsSha256,
    },
    katexMinCss: {
      path: PACKAGE.cssPath,
      bytes: assets.cssBytes,
      sha256: assets.cssSha256,
    },
    cssWithoutFontFace: {
      fontFaceRules: assets.fontFaceRules,
      removedBytes: assets.removedBytes,
      bytes: assets.strippedBytes,
      sha256: assets.strippedSha256,
    },
    licenseFile: {
      path: PACKAGE.licensePath,
      bytes: assets.licenseBytes,
      sha256: assets.licenseSha256,
    },
    client: {
      file: "client.js",
      jsAnchor: UMD_ANCHOR,
      cssAnchor: 'const KATEX_CSS = "',
    },
    notes: "Fonts are not vendored. client.js carries the KaTeX JS and the official CSS with every @font-face rule removed; the KaTeX font families are expected from the DSH host page.",
    generatedBy: "scripts/vendor-katex.mjs",
    generatedAt: assets.generatedAt,
  }
}

function expectedAssets(generatedAt) {
  return {
    tarballBytes: PACKAGE.tarballBytes,
    tarballSha256: PACKAGE.tarballSha256,
    jsBytes: PACKAGE.jsBytes,
    jsSha256: PACKAGE.jsSha256,
    cssBytes: PACKAGE.cssBytes,
    cssSha256: PACKAGE.cssSha256,
    fontFaceRules: PACKAGE.cssFontFaceRules,
    removedBytes: PACKAGE.cssRemovedBytes,
    strippedBytes: PACKAGE.cssStrippedBytes,
    strippedSha256: PACKAGE.cssStrippedSha256,
    licenseBytes: PACKAGE.licenseBytes,
    licenseSha256: PACKAGE.licenseSha256,
    generatedAt,
  }
}

function verifyLock(lock) {
  if (!lock || typeof lock !== "object") fail("vendor/katex.lock.json must contain a JSON object")
  if (lock.name !== PACKAGE.name || lock.version !== PACKAGE.version) {
    fail("vendor/katex.lock.json pins " + String(lock.name) + "@" + String(lock.version) + ", expected " + PACKAGE.name + "@" + PACKAGE.version)
  }
  if (typeof lock.generatedAt !== "string" || Number.isNaN(Date.parse(lock.generatedAt))) {
    fail("vendor/katex.lock.json has a missing or invalid generatedAt timestamp")
  }
  if (!sameJson(stripGeneratedAt(lock), stripGeneratedAt(buildLock(expectedAssets(lock.generatedAt))))) {
    fail("vendor/katex.lock.json does not match the pinned KaTeX " + PACKAGE.version + " fingerprints; regenerate it with node scripts/vendor-katex.mjs")
  }
}

function writeFileAtomic(file, content) {
  const temporary = file + ".tmp-" + process.pid
  writeFileSync(temporary, content)
  renameSync(temporary, file)
}

function writeLock(lock) {
  mkdirSync(dirname(LOCK_FILE), { recursive: true })
  writeFileAtomic(LOCK_FILE, JSON.stringify(lock, null, 2) + "\n")
}

function reportCheck(label, data, expectedBytes, expectedSha256) {
  if (data.length !== expectedBytes) fail(label + ": expected " + expectedBytes + " bytes, got " + data.length)
  const digest = sha256(data)
  if (digest !== expectedSha256) fail(label + ": expected sha256 " + expectedSha256 + ", got " + digest)
  console.log("ok  " + label + ": " + expectedBytes + " B, sha256 " + digest)
}

function runCheck() {
  const lock = readLock()
  verifyLock(lock)
  const client = readClientFile()
  const jsIndex = locateUmdLine(client.lines)
  const jsBody = trimIndent(client.lines[jsIndex])
  const cssLine = locateCssLine(client.lines)
  assertNoInlineFonts(serializeClient(client))
  reportCheck("client.js inline KaTeX JS", Buffer.from(jsBody, "utf8"), lock.katexMinJs.bytes, lock.katexMinJs.sha256)
  reportCheck("client.js inline KaTeX CSS", Buffer.from(cssLine.parsed.css, "utf8"), lock.cssWithoutFontFace.bytes, lock.cssWithoutFontFace.sha256)
  console.log("ok  vendor/katex.lock.json: KaTeX " + lock.version + " fingerprints match")
  console.log("vendor check passed")
}

function rewriteClient(jsText, cssText) {
  if (jsText.includes("\n") || jsText.includes("\r")) fail("katex.min.js must be a single line")
  const client = readClientFile()
  const before = serializeClient(client)
  const jsIndex = locateUmdLine(client.lines)
  const cssHit = locateCssLine(client.lines)
  const jsLine = client.lines[jsIndex]
  const jsIndent = jsLine.slice(0, jsLine.length - trimIndent(jsLine).length)
  const cssLiteral = JSON.stringify(cssText)
  if (cssLiteral.includes("\n") || cssLiteral.includes("\r")) fail("serialized KATEX_CSS literal is not a single line")
  client.lines[jsIndex] = jsIndent + jsText
  client.lines[cssHit.index] = cssHit.parsed.indent + "const " + cssHit.parsed.name + " = " + cssLiteral + (cssHit.parsed.semicolon ? ";" : "")
  const after = serializeClient(client)
  assertNoInlineFonts(after)
  if (after === before) {
    console.log("client.js: already up to date")
    return
  }
  writeFileAtomic(CLIENT_FILE, after)
  console.log("client.js: replaced the inline KaTeX JS and CSS lines")
}

async function runWrite(options) {
  let tarballLabel
  let tarballBuffer
  if (options.tgzPath) {
    const file = resolveTarballPath(options.tgzPath)
    tarballLabel = file
    tarballBuffer = readFileSync(file)
  } else {
    tarballLabel = PACKAGE.tarballUrl
    tarballBuffer = await downloadTarball(PACKAGE.tarballUrl)
  }
  verifyBuffer("tarball", tarballBuffer, PACKAGE.tarballBytes, PACKAGE.tarballSha256)
  console.log("ok  tarball: " + tarballBuffer.length + " B, sha256 " + PACKAGE.tarballSha256 + " (" + tarballLabel + ")")

  const entries = extractTarGz(tarballBuffer)
  const js = verifyAsset(entries, PACKAGE.jsPath, PACKAGE.jsBytes, PACKAGE.jsSha256)
  const css = verifyAsset(entries, PACKAGE.cssPath, PACKAGE.cssBytes, PACKAGE.cssSha256)
  const license = verifyAsset(entries, PACKAGE.licensePath, PACKAGE.licenseBytes, PACKAGE.licenseSha256)
  console.log("ok  " + PACKAGE.jsPath + ": " + js.length + " B, sha256 " + PACKAGE.jsSha256)
  console.log("ok  " + PACKAGE.cssPath + ": " + css.length + " B, sha256 " + PACKAGE.cssSha256)
  console.log("ok  " + PACKAGE.licensePath + ": " + license.length + " B, sha256 " + PACKAGE.licenseSha256)

  const stripped = stripFontFaces(css.toString("utf8"))
  if (stripped.rules !== PACKAGE.cssFontFaceRules) {
    fail("expected " + PACKAGE.cssFontFaceRules + " @font-face rules, removed " + stripped.rules)
  }
  if (stripped.removedBytes !== PACKAGE.cssRemovedBytes) {
    fail("expected " + PACKAGE.cssRemovedBytes + " bytes of @font-face rules, removed " + stripped.removedBytes)
  }
  verifyBuffer("katex.min.css without @font-face", Buffer.from(stripped.css, "utf8"), PACKAGE.cssStrippedBytes, PACKAGE.cssStrippedSha256)
  console.log("ok  CSS without @font-face: " + PACKAGE.cssStrippedBytes + " B, sha256 " + PACKAGE.cssStrippedSha256 + " (" + stripped.rules + " rules removed)")

  const existing = readLockIfExists()
  const generatedAt =
    existing && existing.generatedAt && sameJson(stripGeneratedAt(existing), stripGeneratedAt(buildLock(expectedAssets(""))))
      ? existing.generatedAt
      : new Date().toISOString()
  const lock = buildLock({
    ...expectedAssets(generatedAt),
  })

  if (options.lockOnly) {
    console.log("client.js: untouched (--lock-only)")
  } else {
    rewriteClient(js.toString("utf8"), stripped.css)
  }
  writeLock(lock)
  console.log("ok  vendor/katex.lock.json: written for KaTeX " + PACKAGE.version)
}

function printHelp() {
  console.log(
    [
      "Usage:",
      "  node scripts/vendor-katex.mjs [--tgz <file-or-dir>] [--lock-only]",
      "  node scripts/vendor-katex.mjs --check",
      "",
      "Default mode downloads KaTeX " + PACKAGE.version + " from the npm registry unless --tgz is given,",
      "verifies every fingerprint, strips @font-face from the CSS and rewrites the two",
      "anchor lines in client.js, then writes vendor/katex.lock.json.",
      "",
      "  --tgz <path>   Read the npm tarball from a file or a directory that contains",
      "                 " + PACKAGE.tarballFile + " (works offline).",
      "  --lock-only    Verify the tarball and rewrite vendor/katex.lock.json only.",
      "  --check        Offline, read-only verification of client.js against the lock file.",
      "  -h, --help     Show this help.",
    ].join("\n"),
  )
}

async function main() {
  const options = { tgzPath: null, lockOnly: false, check: false }
  const argv = process.argv.slice(2)
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === "--check") {
      options.check = true
    } else if (argument === "--lock-only") {
      options.lockOnly = true
    } else if (argument === "--tgz") {
      index += 1
      options.tgzPath = argv[index]
      if (!options.tgzPath) fail("--tgz requires a path")
    } else if (argument.startsWith("--tgz=")) {
      options.tgzPath = argument.slice("--tgz=".length)
    } else if (argument === "--help" || argument === "-h") {
      printHelp()
      return
    } else {
      fail("unknown argument: " + argument + " (run with --help for usage)")
    }
  }
  if (options.check) {
    if (options.tgzPath || options.lockOnly) fail("--check cannot be combined with --tgz or --lock-only")
    runCheck()
    return
  }
  await runWrite(options)
}

main().catch((error) => {
  console.error("vendor-katex: " + error.message)
  process.exitCode = 1
})
