// Browser-half smoke tests: evaluate client.js with a stub module loader and
// exercise the pure helpers it exports under __internals.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))

/** Load the module in a VM and return the contribution it registers. */
async function loadClient(globals = {}, ReactImpl = null) {
  const source = await readFile(join(here, '..', 'client.js'), 'utf8')
  let captured = null
  const { window: windowGlobals, ...globalsWithoutWindow } = globals
  const sandbox = {
    window: {
      __ModuleLoader__: { load: (definition) => { captured = definition } },
      ...(windowGlobals ?? {}),
    },
    console,
    ...globalsWithoutWindow,
  }
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.ok(captured !== null, 'client.js did not call window.__ModuleLoader__.load')
  const React = ReactImpl ?? {
    Fragment: Symbol('Fragment'),
    createElement: () => null,
    useState: () => [null, () => {}],
    useEffect: () => {},
    useMemo: (factory) => factory(),
    useRef: () => ({ current: null }),
    useCallback: (callback) => callback,
    useSyncExternalStore: () => null,
  }
  const plugin = captured.factory((name) => {
    assert.equal(name, 'react')
    return React
  })
  return { captured, plugin }
}

/** Minimal hook runtime for exercising one stateful action component directly. */
function hookReact() {
  const states = []
  let cursor = 0
  const refs = []
  let refCursor = 0
  const effects = []
  let effectCursor = 0
  const depsChanged = (left, right) => left === undefined || right === undefined
    || left.length !== right.length || left.some((value, index) => !Object.is(value, right[index]))
  return {
    reset() {
      cursor = 0
      refCursor = 0
      effectCursor = 0
    },
    unmount() {
      for (const effect of effects) {
        if (typeof effect?.cleanup === 'function') effect.cleanup()
      }
      effects.length = 0
    },
    React: {
      Fragment: Symbol('Fragment'),
      createElement(type, props, ...children) {
        return { type, props: { ...(props ?? {}), children: children.length === 1 ? children[0] : children } }
      },
      useState(initial) {
        const index = cursor++
        if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial
        return [states[index], (next) => {
          states[index] = typeof next === 'function' ? next(states[index]) : next
        }]
      },
      useRef(initial) {
        const index = refCursor++
        if (!(index in refs)) refs[index] = { current: initial }
        return refs[index]
      },
      useEffect(effect, deps) {
        const index = effectCursor++
        const previous = effects[index]
        if (previous !== undefined && !depsChanged(previous.deps, deps)) return
        if (typeof previous?.cleanup === 'function') previous.cleanup()
        const cleanup = effect()
        effects[index] = { deps, cleanup: typeof cleanup === 'function' ? cleanup : null }
      },
      useMemo: (factory) => factory(),
      useCallback: (callback) => callback,
      useSyncExternalStore: () => null,
    },
  }
}

/** Minimal DOM node for the DOM→Markdown converter tests. */
function textNode(value) {
  return { nodeType: 3, nodeValue: value }
}

/** Minimal element node; children get a parentElement so ancestor context works. */
function element(tag, attributes = {}, ...children) {
  const node = {
    nodeType: 1,
    nodeName: tag.toUpperCase(),
    childNodes: children,
    children: children.filter((child) => child.nodeType === 1),
    getAttribute: (name) => (attributes[name] === undefined || attributes[name] === false ? null : String(attributes[name])),
  }
  if (attributes.checked !== undefined) node.checked = attributes.checked
  for (const child of children) child.parentElement = node
  return node
}

/** Clipper that accepts every node; text is taken verbatim. */
const FULL_CLIP = {
  contains: () => true,
  textOf: (node) => (node.nodeType === 3 ? String(node.nodeValue ?? '') : ''),
}

/** Run the converter against a fake DOM tree. */
function markdownOf(plugin, root, clipper = FULL_CLIP) {
  return plugin.__internals.domToMarkdown(root, clipper)
}

test('client contribution exposes its seats and debug internals', async () => {
  const { captured, plugin } = await loadClient()
  assert.equal(captured.id, 'dsh-jingjing-sticky-notes')
  assert.equal(typeof plugin.apply, 'function')
  // The array comes from another VM realm, so compare its contents, not identity.
  assert.deepEqual(Array.from(plugin.inject), ['slots', 'remote', 'locale', 'sessions', 'sidebarRightTabs', 'sidebarRight', 'uiSession'])
  assert.equal(typeof plugin.__internals.renderMarkdown, 'function')
  assert.equal(typeof plugin.__internals.selectionToMarkdown, 'function')
  assert.equal(typeof plugin.__internals.yieldToNativeSelection, 'function')
  assert.equal(typeof plugin.__internals.isDismissedByNative, 'function')
  assert.equal(typeof plugin.__internals.hasMountedNativeCapture, 'function')
  assert.equal(typeof plugin.__internals.domToMarkdown, 'function')
  assert.equal(typeof plugin.__internals.titleOfText, 'function')
  assert.equal(typeof plugin.__internals.insertIntoComposer, 'function')
  assert.equal(typeof plugin.__internals.noteAddressOf, 'function')
  assert.equal(typeof plugin.__internals.noteIdOfAddress, 'function')
  assert.equal(typeof plugin.__internals.floatingNoteTabIds, 'function')
})

test('floating capture yields only inside chat flow while the native action is actually mounted', async () => {
  const { plugin } = await loadClient()
  const { yieldToNativeSelection, hasMountedNativeCapture } = plugin.__internals
  const insideChat = { closest: (selector) => (selector === '[data-chat-flow]' ? {} : null) }
  const outsideChat = { closest: () => null }

  assert.equal(yieldToNativeSelection(insideChat, true), true)
  // Slot registration alone does not count: streaming and cross-source
  // selections never mount the pill, so they keep the floating fallback.
  assert.equal(yieldToNativeSelection(insideChat, false), false)
  // Non-chat surfaces never have the native quote pill, so they keep their floating button.
  assert.equal(yieldToNativeSelection(outsideChat, true), false)
  assert.equal(yieldToNativeSelection(null, true), false)
  assert.equal(hasMountedNativeCapture({ querySelector: () => ({}) }), true)
  assert.equal(hasMountedNativeCapture({ querySelector: () => null }), false)
  assert.equal(hasMountedNativeCapture({}), false)
})

test('note tab addresses round-trip and reject foreign or malformed addresses', async () => {
  const { plugin } = await loadClient()
  const { noteAddressOf, noteIdOfAddress, floatingNoteTabIds } = plugin.__internals

  assert.equal(noteAddressOf('7f3a9c1d2e4b'), 'dsh-resource://sticky-note/7f3a9c1d2e4b')
  assert.equal(noteIdOfAddress(noteAddressOf('7f3a9c1d2e4b')), '7f3a9c1d2e4b')
  assert.equal(noteIdOfAddress('dsh-resource://sticky-note/'), null)
  assert.equal(noteIdOfAddress('dsh-resource://sticky-note/a/b'), null)
  assert.equal(noteIdOfAddress('dsh-resource://sticky-note/a%20b'), null)
  assert.equal(noteIdOfAddress('dsh-resource://file/a.md'), null)
  assert.equal(noteIdOfAddress('sidebar://sticky-notes'), null)
  assert.equal(noteIdOfAddress(null), null)

  // No DOM in this VM: the float enumeration must degrade to an empty list.
  assert.deepEqual(Array.from(floatingNoteTabIds()), [])
})

test('floating note enumeration only returns note viewers inside float hosts', async () => {
  const element = (attributes, floating) => ({
    closest: (selector) => {
      if (selector === '[data-dockkit-float], [data-dockkit-host="float"]') return floating ? {} : null
      if (selector === '[data-sidebar-right-session]') return { getAttribute: () => attributes.session }
      if (selector === '[data-dockkit-content]') return { getAttribute: () => attributes.tab }
      return null
    },
  })
  const views = [
    element({ session: 's1', tab: 'tab-float' }, true),
    element({ session: 's1', tab: 'tab-docked' }, false),
    element({ session: 's2', tab: 'tab-other-session' }, true),
  ]
  const documentStub = { querySelectorAll: (selector) => (selector === '[data-dsn-note-view]' ? views : []) }
  const { plugin } = await loadClient({ document: documentStub })

  assert.deepEqual(Array.from(plugin.__internals.floatingNoteTabIds('s1')), ['tab-float'])
  assert.deepEqual(Array.from(plugin.__internals.floatingNoteTabIds()), ['tab-float', 'tab-other-session'])
  assert.deepEqual(Array.from(plugin.__internals.floatingNoteTabIds('s3')), [])
})

test('openNoteTab targets the note address and asks for a float', async () => {
  const { plugin } = await loadClient()
  const calls = []
  const ctx = {
    get: (name) =>
      name === 'sidebarRight'
        ? { openResource: (address, options) => calls.push({ address, options }) }
        : undefined,
  }
  plugin.__internals.openNoteTab(ctx, 'abc123', true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].address, 'dsh-resource://sticky-note/abc123')
  assert.equal(calls[0].options.kind, 'sticky-note')
  assert.equal(calls[0].options.params.float, true)

  plugin.__internals.openNoteTab(ctx, 'abc123', false)
  assert.equal(calls[1].options.params, undefined)
})

test('closeAllNoteFloats closes only the floating note tabs of the given session', async () => {
  const element = (attributes, floating) => ({
    closest: (selector) => {
      if (selector === '[data-dockkit-float], [data-dockkit-host="float"]') return floating ? {} : null
      if (selector === '[data-sidebar-right-session]') return { getAttribute: () => attributes.session }
      if (selector === '[data-dockkit-content]') return { getAttribute: () => attributes.tab }
      return null
    },
  })
  const views = [
    element({ session: 's1', tab: 'tab-float' }, true),
    element({ session: 's1', tab: 'tab-docked' }, false),
    element({ session: 's2', tab: 'tab-other-session' }, true),
  ]
  const { plugin } = await loadClient({ document: { querySelectorAll: () => views } })
  const closed = []
  const ctx = {
    get: (name) => (name === 'sidebarRight' ? { close: (tabId) => closed.push(tabId) } : undefined),
  }

  assert.equal(plugin.__internals.closeAllNoteFloats(ctx, 's1'), 1)
  assert.deepEqual(closed, ['tab-float'])
  assert.equal(plugin.__internals.closeAllNoteFloats(ctx, null), 2)
  assert.deepEqual(closed, ['tab-float', 'tab-float', 'tab-other-session'])
})



test('apply registers the note resource tab, its body, and its live title', async () => {
  const styles = []
  const documentStub = {
    createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
    head: { appendChild: (tag) => styles.push(tag) },
  }
  const { plugin } = await loadClient({ document: documentStub })
  const definitions = []
  const bodies = []
  const titles = []
  const selectionActions = []
  const ctx = {
    effect: (register) => register(),
    locale: { register: () => {}, bind: () => (key) => key },
    slots: {
      inject: (_name, factory) => factory(),
      register: (config, component) => {
        if (config.name === 'sidebar.right.pane.tab') bodies.push({ config, component })
        else if (config.name === 'sidebar.right.pane.tab.title') titles.push({ config, component })
        else if (config.name === 'conversation.chat.selection-actions') selectionActions.push({ config, component })
        return () => {}
      },
    },
    remote: { $mount: async () => {} },
    get: (name) => (name === 'remote.stickyNotes' ? {} : undefined),
    sidebarRightTabs: { register: (definition) => { definitions.push(definition); return () => {} } },
  }

  await plugin.apply(ctx)

  const noteType = definitions.find((definition) => definition.kind === 'sticky-note')
  assert.ok(noteType, 'note tab type was not registered')
  assert.equal(noteType.id, 'dsh-jingjing-sticky-notes/note')
  assert.equal(noteType.canOpen('dsh-resource://sticky-note/abc123'), true)
  assert.equal(noteType.canOpen('dsh-resource://file/abc123'), false)
  assert.equal(noteType.title('dsh-resource://sticky-note/abc123'), 'default.title')
  assert.ok(bodies.some((entry) => entry.config.key === 'dsh-jingjing-sticky-notes/note'))
  assert.ok(titles.some((entry) => entry.config.key === 'dsh-jingjing-sticky-notes/note'))
  assert.equal(selectionActions.length, 1)
  assert.equal(selectionActions[0].config.id, 'sticky-notes-capture-selection')
  assert.equal(typeof selectionActions[0].component, 'function')
  assert.equal(styles.length, 1)
})

/** Exercise the registered native action component with a tiny hook runtime. */
async function mountNativeAction(create = async () => ({ ok: true, value: { ok: true, value: { note: { id: 'n1' } } } })) {
  const hooks = hookReact()
  const remoteCalls = []
  const cleared = []
  const dismissed = []
  const remote = {
    async create(payload) {
      remoteCalls.push(payload)
      return create(payload, remoteCalls.length)
    },
  }
  const nodeA = { id: 'selection-a' }
  const nodeB = { id: 'selection-b' }
  const makeRange = (node, length) => {
    const cloned = () => ({
      startContainer: node,
      startOffset: 0,
      endContainer: node,
      endOffset: length,
      cloneRange: cloned,
    })
    return cloned()
  }
  const browser = { text: '选取的文字', range: makeRange(nodeA, 5), readable: true }
  const messages = {
    'default.title': '便签',
    'capture.selection': '存为便签',
    'status.saving': '保存中…',
    'capture.needSession': '请先打开一个会话',
    'error.generic': '操作失败',
    'error.code.limit': '便签数量已达上限，请先删除一些',
  }
  const t = (key) => messages[key] ?? key
  const documentStub = {
    createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
    head: { appendChild() {} },
  }
  const { plugin } = await loadClient({
    document: documentStub,
    window: {
      getSelection: () => ({
        get rangeCount() { return browser.range === null ? 0 : 1 },
        getRangeAt: () => browser.range,
        toString: () => browser.text,
      }),
    },
  }, hooks.React)
  let action = null
  const ctx = {
    effect: (register) => register(),
    locale: { register: () => {}, bind: () => (key) => key },
    slots: {
      inject: (_name, factory) => factory(),
      register: (config, component) => {
        if (config.name === 'conversation.chat.selection-actions') action = { config, component }
        return () => {}
      },
    },
    remote: { $mount: async () => {} },
    get: (name) => (name === 'remote.stickyNotes' ? remote : undefined),
    sidebarRightTabs: { register: () => () => {} },
  }
  await plugin.apply(ctx)
  assert.ok(action !== null, 'native selection action was not registered')
  const props = {
    sessionId: 'session-1',
    readText: () => (browser.readable ? browser.text : null),
    clearSelection: () => { cleared.push(browser.range) },
    dismiss: () => { dismissed.push(browser.range) },
    t,
  }
  return {
    hooks,
    plugin,
    browser,
    nodeA,
    nodeB,
    makeRange,
    remoteCalls,
    cleared,
    dismissed,
    nativeState: () => action.component(props).props.nativeSelectionState,
    render() {
      let tree = null
      // A second pass reflects state updates performed by effects (for example
      // resetting the old error/saving state when the selection text changes).
      for (let pass = 0; pass < 2; pass++) {
        hooks.reset()
        const wrapper = action.component(props)
        tree = wrapper.type(wrapper.props)
      }
      return tree
    },
  }
}

test('native selection action saves a note and clears the selection it captured', async () => {
  const harness = await mountNativeAction()
  const tree = harness.render()
  assert.equal(tree.type, 'button')
  assert.equal(tree.props['data-dsn-native-capture'], '')
  assert.equal(tree.props.disabled, false)

  tree.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(harness.remoteCalls.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(harness.remoteCalls[0])), {
    title: '选取的文字',
    body: '选取的文字',
    scope: 'session',
    sessionId: 'session-1',
  })
  assert.equal(harness.cleared.length, 1)
  assert.equal(harness.dismissed.length, 1)
})

test('native selection action tombstones its served Range when dismissed', async () => {
  const harness = await mountNativeAction()
  harness.render()
  const state = harness.nativeState()
  const served = state.activeRange
  assert.equal(typeof served, 'string')
  assert.notEqual(served, '')
  assert.equal(state.dismissedRange, '')
  assert.equal(harness.plugin.__internals.isDismissedByNative(state, harness.makeRange(harness.nodeA, 5)), false)

  harness.hooks.unmount()
  assert.equal(state.activeRange, '')
  assert.equal(state.dismissedRange, served)
  assert.equal(harness.plugin.__internals.isDismissedByNative(state, harness.makeRange(harness.nodeA, 5)), true)
  // The same text at another Range is a new selection and may use fallback again.
  assert.equal(harness.plugin.__internals.isDismissedByNative(state, harness.makeRange(harness.nodeB, 5)), false)
})

test('native selection action reports failure inline and clears it for a new selection', async () => {
  const harness = await mountNativeAction(async () => ({
    ok: true,
    value: { ok: false, error: { code: 'limit', message: 'host fallback' } },
  }))
  let tree = harness.render()
  tree.props.onClick()
  await new Promise((resolve) => setTimeout(resolve, 0))
  tree = harness.render()
  assert.equal(tree.type, harness.hooks.React.Fragment)
  const [alert, button] = tree.props.children
  assert.equal(alert.props.role, 'alert')
  assert.equal(alert.props.children, '便签数量已达上限，请先删除一些')
  assert.equal(button.props.disabled, false)
  assert.equal(harness.cleared.length, 0)
  assert.equal(harness.dismissed.length, 0)

  // Same visible text at a different Range must still count as a new selection.
  harness.browser.range = harness.makeRange(harness.nodeB, 5)
  tree = harness.render()
  assert.equal(tree.type, 'button')
  assert.equal(tree.props['aria-label'], '存为便签')
})

test('a late save neither clears a newer selection nor writes an old error into it', async () => {
  let resolveCreate
  const pending = new Promise((resolve) => { resolveCreate = resolve })
  const harness = await mountNativeAction(() => pending)
  let tree = harness.render()
  tree.props.onClick()
  tree = harness.render()
  assert.equal(tree.props.disabled, true)
  assert.equal(tree.props['aria-label'], '保存中…')

  harness.browser.text = '新的选区'
  harness.browser.range = harness.makeRange(harness.nodeB, 4)
  tree = harness.render()
  assert.equal(tree.props.disabled, false)

  resolveCreate({ ok: true, value: { ok: true, value: { note: { id: 'old' } } } })
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(harness.cleared.length, 0, 'late success cleared the newer selection')
  assert.equal(harness.dismissed.length, 0, 'late success dismissed the newer pill')
  tree = harness.render()
  assert.equal(tree.type, 'button')
  assert.equal(tree.props.disabled, false)
})

test('a failure from an older selection never appears on the newer selection', async () => {
  let resolveCreate
  const pending = new Promise((resolve) => { resolveCreate = resolve })
  const harness = await mountNativeAction(() => pending)
  let tree = harness.render()
  tree.props.onClick()

  harness.browser.text = '新的选区'
  harness.browser.range = harness.makeRange(harness.nodeB, 4)
  tree = harness.render()
  assert.equal(tree.type, 'button')

  resolveCreate({ ok: true, value: { ok: false, error: { code: 'limit', message: 'old failure' } } })
  await new Promise((resolve) => setTimeout(resolve, 0))
  tree = harness.render()
  assert.equal(tree.type, 'button', 'old failure replaced the new selection action')
  assert.equal(tree.props.disabled, false)
  assert.equal(harness.cleared.length, 0)
  assert.equal(harness.dismissed.length, 0)
})


test('renderMarkdown covers the shapes the panel relies on', async () => {
  const { plugin } = await loadClient()
  const render = plugin.__internals.renderMarkdown

  const html = render('# 标题\n\n**粗体** 和 `code`\n\n- [x] 完成\n- 待办\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n```js\nconst a = 1\n```\n')
  assert.match(html, /<h1>标题<\/h1>/)
  assert.match(html, /<strong>粗体<\/strong>/)
  assert.match(html, /<code>code<\/code>/)
  assert.match(html, /<span class="dsn-task">☑<\/span>/)
  assert.match(html, /<table>/)
  assert.match(html, /<pre><code data-lang="js">const a = 1<\/code><\/pre>/)

  // Raw HTML in note bodies stays escaped, and unsafe links stay inert.
  assert.match(render('<script>alert(1)</script>'), /&lt;script&gt;/)
  assert.doesNotMatch(render('<script>alert(1)</script>'), /<script>/)
  assert.match(render('[bad](javascript:alert(1))'), /\[bad\]\(javascript:alert\(1\)\)/)
  assert.match(render('[ok](https://example.com)'), /<a href="https:\/\/example\.com"/)
})

test('domToMarkdown rebuilds headings, emphasis, code and links from rendered HTML', async () => {
  const { plugin } = await loadClient()
  const doc = element(
    'div',
    {},
    element('h2', {}, textNode('问题列表')),
    element(
      'p',
      {},
      textNode('结论是 '),
      element('strong', {}, textNode('先重启')),
      textNode('，然后执行 '),
      element('code', {}, textNode('pnpm test')),
      textNode('。'),
    ),
    element('p', {}, element('a', { href: 'https://example.com/doc' }, textNode('文档'))),
  )
  assert.equal(markdownOf(plugin, doc), '## 问题列表\n\n结论是 **先重启**，然后执行 `pnpm test`。\n\n[文档](https://example.com/doc)')
})

test('domToMarkdown keeps task lists and ordered numbering', async () => {
  const { plugin } = await loadClient()
  const doc = element(
    'div',
    {},
    element(
      'ul',
      {},
      element('li', {}, element('input', { type: 'checkbox', checked: true }), textNode('完成项')),
      element('li', {}, element('input', { type: 'checkbox', checked: false }), textNode('待办项')),
    ),
    element('ol', { start: 3 }, element('li', {}, textNode('第三')), element('li', {}, textNode('第四'))),
  )
  assert.equal(markdownOf(plugin, doc), '- [x] 完成项\n- [ ] 待办项\n\n3. 第三\n4. 第四')
})

test('domToMarkdown keeps tables and code fences', async () => {
  const { plugin } = await loadClient()
  const table = element(
    'div',
    { class: 'md-table-wide' },
    element(
      'table',
      {},
      element('thead', {}, element('tr', {}, element('th', {}, textNode('名称')), element('th', {}, textNode('数量')))),
      element('tbody', {}, element('tr', {}, element('td', {}, textNode('苹果')), element('td', {}, textNode('2')))),
    ),
  )
  assert.equal(markdownOf(plugin, table), '| 名称 | 数量 |\n| --- | --- |\n| 苹果 | 2 |')

  const code = element(
    'div',
    { class: 'md-code-block' },
    element(
      'div',
      { 'data-code-block-banner': '' },
      element('div', { class: '_infostring_abc_1' }, textNode('js')),
      element('button', {}, textNode('复制')),
    ),
    element('div', { 'data-code-block-content': '' }, element('pre', { class: 'shiki' }, element('code', {}, textNode('const a = 1\n')))),
  )
  assert.equal(markdownOf(plugin, code), '```js\nconst a = 1\n```')
})

test('domToMarkdown keeps block quote bodies and drops message chrome', async () => {
  const { plugin } = await loadClient()
  const quote = element('blockquote', {}, element('p', {}, textNode('引用')), element('p', {}, textNode('第二段')))
  assert.equal(markdownOf(plugin, quote), '> 引用\n>\n> 第二段')

  const chrome = element(
    'div',
    {},
    element('p', {}, textNode('正文')),
    element('div', { 'data-turn-tail': 4 }, textNode('14:20')),
    element('button', {}, textNode('复制')),
  )
  assert.equal(markdownOf(plugin, chrome), '正文')
})

test('domToMarkdown clips a partial selection and keeps ancestor context', async () => {
  const { plugin } = await loadClient()
  const paragraph = element('p', {}, textNode('你好世界'))
  const clipped = {
    contains: () => true,
    textOf: (node) => (node.nodeType === 3 ? String(node.nodeValue).slice(2, 4) : ''),
  }
  assert.equal(markdownOf(plugin, paragraph, clipped), '世界')

  const quoted = element('p', {}, textNode('引用段落'))
  element('blockquote', {}, quoted)
  assert.equal(markdownOf(plugin, quoted), '> 引用段落')

  const second = element('li', {}, textNode('第二项'))
  element('ol', { start: 2 }, element('li', {}, textNode('第一项')), second)
  assert.equal(markdownOf(plugin, second), '3. 第二项')
})

test('domToMarkdown clips code blocks to the selected lines', async () => {
  const { plugin } = await loadClient()
  const dropped = textNode('a = 1\n')
  const kept = textNode('b = 2\n')
  const pre = element('pre', {}, element('code', {}, dropped, kept))
  const clipper = {
    contains: (node) => node !== dropped,
    textOf: (node) => (node.nodeType === 3 ? String(node.nodeValue) : ''),
  }
  assert.equal(markdownOf(plugin, pre, clipper), '```\nb = 2\n```')
})

test('selectionToMarkdown only rebuilds selections inside the chat transcript', async () => {
  const { plugin } = await loadClient()
  const root = element('div', {}, element('p', {}, textNode('正文')))
  const range = {
    commonAncestorContainer: root,
    startContainer: root,
    startOffset: 0,
    endContainer: root,
    endOffset: 0,
    intersectsNode: () => true,
  }
  root.closest = () => null
  assert.equal(plugin.__internals.selectionToMarkdown(range), '')
  root.closest = () => ({})
  assert.equal(plugin.__internals.selectionToMarkdown(range), '正文')
})

test('titleOfText strips markdown markers and bounds the title', async () => {
  const { plugin } = await loadClient()
  const titleOf = plugin.__internals.titleOfText
  assert.equal(titleOf('## 一、问题列表\n正文'), '一、问题列表')
  assert.equal(titleOf('- 只有列表项'), '只有列表项')
  assert.equal(titleOf(''), '便签')
  assert.equal(titleOf('', 'Note'), 'Note')
  assert.equal(titleOf(`${'x'.repeat(200)}`).length, 80)
})

test('failureText prefers the localized code over the Host message', async () => {
  const { plugin } = await loadClient()
  const failureText = plugin.__internals.failureText
  const t = (key) => (key === 'error.code.not-found' ? 'This note no longer exists' : key)
  assert.equal(failureText({ ok: false, error: { code: 'not-found', message: '便签已不存在' } }, t), 'This note no longer exists')
  // Unknown codes fall back to the Host message, then to the generic key.
  assert.equal(failureText({ ok: false, error: { code: 'future-code', message: 'raw detail' } }, t), 'raw detail')
  assert.equal(failureText({ ok: false }, t), 'error.generic')
})

test('client dictionaries stay balanced across zh and en', async () => {
  const source = await readFile(join(here, '..', 'client.js'), 'utf8')
  const keys = (name) => {
    const start = source.indexOf(`const ${name} = {`)
    assert.ok(start >= 0, `${name} dictionary not found`)
    const end = source.indexOf('\n    }', start)
    return [...source.slice(start, end).matchAll(/^\s{6}'([^']+)':/gm)].map((match) => match[1])
  }
  const zh = keys('zh')
  const en = keys('en')
  assert.ok(zh.length > 50, 'unexpectedly small dictionary')
  assert.deepEqual(
    zh.filter((key) => !en.includes(key)),
    [],
    'keys missing in en',
  )
  assert.deepEqual(
    en.filter((key) => !zh.includes(key)),
    [],
    'keys missing in zh',
  )
})

test('groupWorkspaceNotes groups by source chat and sinks archived groups last', async () => {
  const { plugin } = await loadClient()
  const group = plugin.__internals.groupWorkspaceNotes
  const notes = [
    { id: 'a', sessionId: 's1', updatedAt: 10, scope: 'session' },
    { id: 'b', sessionId: 's2', updatedAt: 30, scope: 'session' },
    { id: 'c', sessionId: 's1', updatedAt: 20, scope: 'session' },
    { id: 'd', sessionId: 's2', updatedAt: 40, scope: 'session' },
    { id: 'e', sessionId: null, updatedAt: 5, scope: 'session' },
  ]
  const groups = group(notes, ['s2'])
  // Active groups by newest note, then the archived one, then the unfiled one.
  assert.deepEqual(Array.from(groups, (entry) => entry.sessionId), ['s1', null, 's2'])
  assert.deepEqual(Array.from(groups[0].notes, (note) => note.id), ['a', 'c'])
  assert.deepEqual(Array.from(groups[2].notes, (note) => note.id), ['b', 'd'])
  assert.equal(groups[2].archived, true)
  assert.equal(groups[0].archived, false)

  // Without archive data every group stays active and sorts by newest note.
  const plain = group(notes, null)
  assert.deepEqual(Array.from(plain, (entry) => entry.sessionId), ['s2', 's1', null])
})

test('archivedNoteCount only counts workspace notes from archived chats', async () => {
  const { plugin } = await loadClient()
  const count = plugin.__internals.archivedNoteCount
  const notes = [
    { id: 'a', scope: 'session', sessionId: 's1' },
    { id: 'b', scope: 'session', sessionId: 's2' },
    { id: 'c', scope: 'global', sessionId: 's2' },
    { id: 'd', scope: 'session', sessionId: null },
  ]
  assert.equal(count(notes, ['s2']), 1)
  assert.equal(count(notes, []), 0)
  assert.equal(count(notes, null), 0)
})

test('sessionDisplayTitle reads the catalog display title', async () => {
  const { plugin } = await loadClient()
  const title = plugin.__internals.sessionDisplayTitle
  const catalog = { byId: { s1: { displayTitle: '会话标题' }, s2: { displayTitle: '' } } }
  assert.equal(title(catalog, 's1'), '会话标题')
  assert.equal(title(catalog, 's2'), null)
  assert.equal(title(catalog, 'missing'), null)
  assert.equal(title(null, 's1'), null)
  assert.equal(title(catalog, null), null)
})

test('renderMarkdown typesets standard LaTeX and reads both delimiter sets', async () => {
  const { plugin } = await loadClient()
  const { renderMarkdown, katexVersion } = plugin.__internals
  assert.equal(katexVersion, '0.18.7')

  const inline = renderMarkdown('质能方程 $E=mc^2$，以及 \\( \\pi r^2 \\)。')
  assert.match(inline, /class="katex"/)
  assert.doesNotMatch(inline, /\$E=mc\^2\$/)
  assert.equal((inline.match(/class="katex"/g) ?? []).length, 2)

  const display = renderMarkdown('推导：\n\n$$\n\\int_{0}^{1} x^{2}\\,dx = \\frac{1}{3}\n$$')
  assert.match(display, /dsn-math-block/)
  assert.match(display, /katex-display/)
  assert.match(display, /<p>推导：<\/p>/)
  assert.doesNotMatch(display, /\$\$/)

  // An opener glued to the paragraph above still owns the formula block.
  const hugging = renderMarkdown('公式：\n$$\nx=1\n$$')
  assert.match(hugging, /dsn-math-block/)
  assert.match(hugging, /<p>公式：<\/p>/)
  assert.doesNotMatch(hugging, /\$\$/)

  // The bracket spelling is the second display form.
  assert.match(renderMarkdown('\\[\nx^2\n\\]'), /dsn-math-block/)
  // A one-line $$ pair inside a sentence is display math too.
  assert.match(renderMarkdown('中间 $$x^2$$ 结束'), /katex-display/)
  // Headings, tables and list items go through the same inline renderer.
  assert.match(renderMarkdown('## $x^2$ 标题'), /<h2><span class="katex"/)
  assert.match(renderMarkdown('| a | b |\n| --- | --- |\n| $x$ | 1 |'), /<td><span class="katex"/)
  assert.match(renderMarkdown('- $x$\n- 普通'), /<li><span class="katex"/)
})

test('renderMarkdown keeps prices, shell variables and code spans out of KaTeX', async () => {
  const { plugin } = await loadClient()
  const render = plugin.__internals.renderMarkdown

  for (const input of ['价格 $5 和 $6 不算公式。', '$5-$10', '$HOME/$PATH', '$a=$b']) {
    assert.doesNotMatch(render(input), /class="katex"/, input)
  }

  const code = render('用 `$x$` 表示变量。')
  assert.doesNotMatch(code, /class="katex"/)
  assert.match(code, /<code>\$x\$<\/code>/)

  const fenced = render('```\n$x$\n```')
  assert.doesNotMatch(fenced, /class="katex"/)
  assert.match(fenced, /<pre><code>\$x\$<\/code><\/pre>/)

  // An escaped dollar stays text and loses its backslash.
  const escaped = render('价格 \\$5')
  assert.match(escaped, /<p>价格 \$5<\/p>/)
  assert.doesNotMatch(escaped, /class="katex"/)
})

test('renderMarkdown survives broken, oversized and unterminated formulas', async () => {
  const { plugin } = await loadClient()
  const render = plugin.__internals.renderMarkdown

  // An unterminated $$ used to swallow every following block.
  const unclosed = render('$$\n未闭合\n\n## 标题\n\n- 列表\n\n```js\ncode\n```')
  assert.match(unclosed, /<h2>标题<\/h2>/)
  assert.match(unclosed, /<li>列表<\/li>/)
  assert.match(unclosed, /<pre><code data-lang="js">code<\/code><\/pre>/)
  assert.doesNotMatch(unclosed, /dsn-math-block/)

  // The bracket opener stays the bracket opener when nothing closes it.
  const bracket = render('\\[\nx=1\n\n# 后面')
  assert.match(bracket, /<h1>后面<\/h1>/)
  assert.match(bracket, /\\\[/)
  assert.doesNotMatch(bracket, /dsn-math-block/)

  // Invalid TeX degrades to the KaTeX error span, never to a broken renderer.
  const invalid = render('$\\frac{1$')
  assert.match(invalid, /katex-error/)
  assert.doesNotMatch(invalid, /class="katex"/)

  // Over the source cap the formula becomes a code span instead of a stall.
  const oversized = render('$' + 'x'.repeat(5000) + '$')
  assert.match(oversized, /<code class="dsn-math-error">/)
  assert.doesNotMatch(oversized, /class="katex"/)

  // Control characters cannot break the placeholder tokens.
  assert.equal(render('a\u0001b\u0002c'), '<p>abc</p>')
})

test('formulas and code never leak into a link target', async () => {
  const { plugin } = await loadClient()
  const render = plugin.__internals.renderMarkdown

  const urlMath = render('[x](https://a/$b$)')
  assert.match(urlMath, /<a href="https:\/\/a\/\$b\$"/)
  assert.doesNotMatch(urlMath, /href="[^"]*class="katex/)

  const urlCode = render('[x](https://a/`b`)')
  assert.match(urlCode, /<a href="https:\/\/a\/`b`"/)

  // A code span holding a link stays one code span, tokens and all.
  const codeLink = render('`[a](https://x)`')
  assert.match(codeLink, /<code>\[a\]\(https:\/\/x\)<\/code>/)
  assert.doesNotMatch(codeLink, /[\u0003]/)
})

test('fileAddressForNote builds session file addresses for every path shape', async () => {
  const { plugin } = await loadClient()
  const address = plugin.__internals.fileAddressForNote

  assert.equal(
    address({ path: 'D:\\项目\\a b\\n#1.md', sessionId: 's-1' }),
    'dsh-resource://file/session/s-1/D:/%E9%A1%B9%E7%9B%AE/a%20b/n%231.md',
  )
  assert.equal(
    address({ path: '/tmp/中文/问?.md', sessionId: 's-1' }),
    'dsh-resource://file/session/s-1//tmp/%E4%B8%AD%E6%96%87/%E9%97%AE%3F.md',
  )
  assert.equal(address({ path: './.dsh-notes/x.md', sessionId: 'a b' }), 'dsh-resource://file/session/a%20b/.dsh-notes/x.md')
  assert.equal(address({ path: 'C:/x/y.md', sessionId: 's' }), 'dsh-resource://file/session/s/C:/x/y.md')

  // Missing pieces produce no address rather than a broken one.
  assert.equal(address({ path: '', sessionId: 's' }), null)
  assert.equal(address({ sessionId: 's' }), null)
  assert.equal(address({ path: 'x.md', sessionId: null }), null)

  // The current chat stands in for a note without a source chat.
  assert.equal(address({ path: 'x.md', sessionId: null }, 'now'), 'dsh-resource://file/session/now/x.md')
  assert.equal(address({ path: 'x.md', sessionId: 'kept' }, 'now'), 'dsh-resource://file/session/kept/x.md')
})

test('openNativePreview reports what the Sidebar can do', async () => {
  const { plugin } = await loadClient()
  const open = plugin.__internals.openNativePreview
  const opened = []
  const wired = { get: (name) => (name === 'sidebarRight' ? { openResource: (address) => opened.push(address) } : undefined) }

  assert.equal(open(wired, { path: 'x.md', sessionId: 's1' }), 'ok')
  assert.deepEqual(opened, ['dsh-resource://file/session/s1/x.md'])
  assert.equal(open({ get: () => undefined }, { path: 'x.md', sessionId: 's1' }), 'unsupported')
  assert.equal(open(wired, { path: '', sessionId: 's1' }), 'no-address')

  const broken = { get: () => ({ openResource: () => { throw new Error('unclaimed address') } }) }
  const errors = []
  const original = console.error
  console.error = (...args) => errors.push(args.join(' '))
  try {
    assert.equal(open(broken, { path: 'x.md', sessionId: 's1' }), 'failed')
  } finally {
    console.error = original
  }
  assert.equal(errors.length, 1)
  assert.match(errors[0], /native preview failed/)
})

test('domToMarkdown reads the TeX source back out of rendered formulas', async () => {
  const { plugin } = await loadClient()
  const annotation = (tex) => element('annotation', { encoding: 'application/x-tex' }, textNode(tex))
  const formula = (className, tex) =>
    element(
      'span',
      { class: className },
      element(
        'span',
        { class: 'katex-mathml' },
        element('math', {}, element('semantics', {}, element('mrow', {}, textNode('rendered')), annotation(tex))),
      ),
    )

  const paragraph = element('p', {}, textNode('质能 '), formula('katex', 'E=mc^2'), textNode(' 结束'))
  assert.equal(markdownOf(plugin, paragraph), '质能 $E=mc^2$ 结束')

  // Display math keeps its TeX and re-renders from the captured Markdown.
  const display = element('div', {}, formula('katex-display katex', '\\int_0^1 x'))
  assert.equal(markdownOf(plugin, display), '$$\\int_0^1 x$$')
  assert.match(plugin.__internals.renderMarkdown('$$\\int_0^1 x$$'), /katex-display/)
})


test('the inlined KaTeX sheet ships no font data', async () => {
  const source = await readFile(join(here, '..', 'client.js'), 'utf8')
  assert.match(source, /const KATEX_CSS = "/)
  assert.doesNotMatch(source, /@font-face/)
  assert.doesNotMatch(source, /data:font/)
  const umdLines = source.split('\n').filter((line) => line.startsWith('!function(e,t){"object"==typeof exports'))
  assert.equal(umdLines.length, 1)
})


test('renderMarkdown accepts both display spellings at line start', async () => {
  const { plugin } = await loadClient()
  const render = plugin.__internals.renderMarkdown

  // A one-line display formula owns its line in either spelling.
  assert.match(render('\\[x^2\\]'), /dsn-math-block/)
  assert.match(render('$$x$$'), /dsn-math-block/)
  // Text after the closing delimiter becomes the next paragraph.
  const trailing = render('$$x$$ 后面')
  assert.match(trailing, /dsn-math-block/)
  assert.match(trailing, /<p>后面<\/p>/)
  // A real block keeps its line structure, so aligned environments work.
  assert.match(render('$$\n\\begin{aligned}a&=1\\\\b&=2\\end{aligned}\n$$'), /katex-display/)
})

test('an unclosed display opener never reaches inside a code fence', async () => {
  const { plugin } = await loadClient()
  const render = plugin.__internals.renderMarkdown

  // The fence body holds a look-alike closer; it must not terminate the block
  // that was left open above it.
  const html = render('\\[\n未闭合\n```js\n\\]\n```\n# 标题')
  assert.match(html, /<h1>标题<\/h1>/)
  assert.match(html, /<pre><code data-lang="js">/)
  assert.doesNotMatch(html, /dsn-math-block/)
})
