# Third-Party Notices

This plugin vendors the following third-party software into `client.js`.

## KaTeX 0.18.7

- Project: <https://katex.org/>
- Source package: <https://www.npmjs.com/package/katex/v/0.18.7>
- License: MIT, reproduced in full below.

### Bundled assets

- Pinned tarball `katex-0.18.7.tgz`: 1,498,417 bytes, sha256 `9a80a3fba2367e99bf67b52bfff52e9534c8c7f198e4eaa12699e4f1df9a0bda`.
- `dist/katex.min.js`: 272,715 bytes, sha256 `10a91b479cd927446ceb60409fb0d72b5d0d05eaf446c9e52fafd64058c84540`; inlined verbatim as one line.
- `dist/katex.min.css`: 24,788 bytes, sha256 `50d9c78e03da144a021001b7de679133355179bcb06fd11e9e309223056a03dd`; this is the official stylesheet with all 20 `@font-face` rules removed, which leaves 19,705 bytes with sha256 `ec65f1dcb3e741f9339281b63e45494b4779cff1d2db4a11e711574b90cac43f`, inlined as a JSON string literal.
- The 20 KaTeX web fonts are not distributed with this plugin. The bundled CSS only references the KaTeX font families and the DSH host page loads fonts that match them. If a host page does not provide these fonts, formulas fall back to serif glyphs and remain readable. Because this plugin does not redistribute the font files, no SIL Open Font License 1.1 notice is required for this distribution.
- Upstream `LICENSE`: 1,107 bytes, sha256 `766ccc1f306c885aa45542a9846bbd0a505b27a0374f146778171c2254ce18e3`; the text is reproduced verbatim below.

All fingerprints above are recorded in [`vendor/katex.lock.json`](vendor/katex.lock.json) in the project repository. From a repository checkout, run `node scripts/vendor-katex.mjs` to upgrade KaTeX and `node scripts/vendor-katex.mjs --check` to verify the vendored copy without network access.

### Bundled size

At this release `client.js` is 450,752 bytes; `gzip -9 -c client.js | wc -c` reports 113,886 bytes.

### MIT license

```text
The MIT License (MIT)

Copyright (c) 2013-2020 Khan Academy and other contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
