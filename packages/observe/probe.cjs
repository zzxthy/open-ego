'use strict';

// Fixed at build time. All caller arguments are plain data; no script strings,
// page-provided callback functions, or CDP relay.
// When executed via Camoucat, an init script captures clean native prototypes
// under a private Symbol before page scripts run to resist prototype tampering.
function probe(q) {
  const bad = (code) => {
    throw new Error(code);
  };
  const REF_SYM = Symbol.for('openEgo.privateRefs.v1');
  const NATIVES_SYM = Symbol.for('openEgo.frozenNatives.v1');
  const natives = globalThis[NATIVES_SYM] || null;
  const call = (fn, target, ...args) => Function.prototype.call.apply(fn, [target, ...args]);

  const queryAll = (root, sel) => {
    if (natives?.docQsa && root === document) return Array.from(call(natives.docQsa, root, sel));
    if (natives?.fragQsa && root instanceof ShadowRoot) return Array.from(call(natives.fragQsa, root, sel));
    return Array.from(root.querySelectorAll(sel));
  };
  const matchesSel = (el, sel) => (natives?.matches ? call(natives.matches, el, sel) : el.matches(sel));
  const closestSel = (el, sel) => (natives?.closest ? call(natives.closest, el, sel) : el.closest(sel));
  const rectOf = (el) => (natives?.rect ? call(natives.rect, el) : el.getBoundingClientRect());
  const styleOf = (el) => (natives?.getComputedStyle ? natives.getComputedStyle(el) : getComputedStyle(el));
  const nowMs = () => (natives?.now ? natives.now() : Date.now());

  // Strict CSS selector validator shared by find() and evaluate('count', {css}).
  // Blocks CSS hex escapes, blind attribute prefix/substring oracles, and probing pseudo-classes.
  const validateSelector = (css) => {
    if (typeof css !== 'string' || !css.trim() || css.length > 350) bad('INVALID_SELECTOR');
    if (/\\/.test(css)) bad('INVALID_SELECTOR');
    if (/:(?:visited|has|host|host-context|nth-child|nth-last-child)\s*(?:\(|$)/i.test(css)) {
      bad('INVALID_SELECTOR');
    }
    // Block all substring/prefix/suffix/word attribute match operators (blind exfiltration oracles)
    if (/\[\s*[^\]]*[*^$~|]=/.test(css)) bad('INVALID_SELECTOR');
    // Block any attribute value matching against sensitive or URL-bearing attributes
    if (
      /\[\s*(?:[^\]|]*\|)?\s*(?:value|href|src|srcdoc|action|formaction|nonce|token|secret|password|cookie|integrity|data-(?:token|secret|key|auth|csrf|session|nonce)[\w-]*)\s*=/i.test(
        css
      )
    ) {
      bad('INVALID_SELECTOR');
    }
  };

  const clean = (value, n = 256) =>
    String(value || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n)
      .replace(
        /(?:token|access[_-]?key|password|cookie|secret|authorization|验证码|密码)\s*[:=]\s*\S+/gi,
        '[restricted]'
      )
      .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, '[email]')
      .replace(/\b(?:\d[- ]*){10,19}\b/g, '[number]')
      .replace(/\b[A-Za-z0-9_+/-]{32,}={0,2}\b/g, '[token]');

  const roots = [document];
  let truncated = false;
  for (let r = 0; r < roots.length && r < 100; r++) {
    const children = queryAll(roots[r], '*');
    let count = 0;
    for (const node of children) {
      if (++count > 15000) {
        truncated = true;
        break;
      }
      if (node.shadowRoot) roots.push(node.shadowRoot);
    }
  }

  const all = (selector) => {
    try {
      return roots.slice(0, 100).flatMap((root) => queryAll(root, selector));
    } catch {
      bad('INVALID_SELECTOR');
    }
  };

  const active = () => {
    let e = document.activeElement;
    while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
    return e;
  };

  const visible = (e) => {
    if (!e?.isConnected || closestSel(e, '[hidden],[inert],[aria-hidden=true]')) return false;
    if (
      typeof e.checkVisibility === 'function' &&
      !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    ) {
      return false;
    }
    const b = rectOf(e);
    const css = styleOf(e);
    return (
      b.width > 0 && b.height > 0 && css.display !== 'none' && css.visibility !== 'hidden' && Number(css.opacity) > 0
    );
  };

  const onScreen = (e) => {
    const b = rectOf(e);
    return b.bottom > 0 && b.right > 0 && b.top < innerHeight && b.left < innerWidth;
  };

  const sensitiveSelector =
    'input[type=password], input[autocomplete="one-time-code"], input[autocomplete*="password"], input[autocomplete^="cc-"], [data-oe-challenge], [data-sensitive], [data-private], [name*="captcha" i], iframe[title*="captcha" i], iframe[src*="captcha" i]';

  const protectedMedia =
    all('video,audio').some((e) => e.mediaKeys || e.hasAttribute('data-protected')) ||
    !!document.querySelector('meta[name="open-ego-protected"]') ||
    all('[data-private],[data-sensitive],input[autocomplete^="cc-"]').some(visible);

  // Visible verification/credential controls are always detected so capture/preview
  // can refuse sensitive pages even when explicitHandoff is enabled.
  const sensitiveInputsVisible = all(
    'input[type=password],input[autocomplete="one-time-code"],input[autocomplete*="password"],[data-oe-challenge],[name*="captcha" i],iframe[title*="captcha" i],iframe[src*="captcha" i]'
  ).some(visible);

  const challengeHeadingVisible = all('h1,h2,[role=alert],[role=dialog],legend,label').some(
    (e) =>
      visible(e) &&
      /^(?:请(?:先)?(?:完成|输入|进行)?(?:登录|身份验证|安全验证|验证码|二次验证)|扫码登录|安全验证|身份验证|两步验证|登录验证|验证码|captcha|verify (?:your )?identity|enter (?:the )?verification code|sign in to continue|two.factor authentication|login required)[：:！!。. ]*$/i.test(
        e.textContent.trim().slice(0, 140)
      )
  );

  const sensitiveDetected = sensitiveInputsVisible || challengeHeadingVisible;
  const identity = clean(document.querySelector('meta[name="open-ego-identity"]')?.content, 100);
  const meta = { sensitive: sensitiveDetected, protected: protectedMedia, identity };

  // In explicitHandoff mode, ordinary non-capture reads can inspect a page to decide
  // whether to call handOff, while verify/capture and protectedMedia always gate strictly.
  if (q.op === 'verify' || protectedMedia || (!q.explicitHandoff && sensitiveDetected)) {
    return { ok: true, value: meta };
  }

  let saved = globalThis[REF_SYM];
  if (!saved) {
    const MapCtor = natives?.Map || Map;
    const WeakMapCtor = natives?.WeakMap || WeakMap;
    saved = {
      map: new MapCtor(),
      rev: new WeakMapCtor(),
      serial: 0,
      nonce: Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2),
    };
    Object.defineProperty(globalThis, REF_SYM, {
      value: saved,
      writable: false,
      enumerable: false,
      configurable: false,
    });
  }

  const ref = (e) => {
    let v = saved.rev.get(e);
    if (v && saved.map.has(v)) return v;
    v = saved.nonce + '-' + ++saved.serial;
    saved.map.set(v, e);
    saved.rev.set(e, v);
    if (saved.map.size > 6000) saved.map.delete(saved.map.keys().next().value);
    return v;
  };

  const roles = {
    A: 'link',
    BUTTON: 'button',
    SELECT: 'combobox',
    OPTION: 'option',
    TEXTAREA: 'textbox',
    H1: 'heading',
    H2: 'heading',
    H3: 'heading',
    H4: 'heading',
    H5: 'heading',
    H6: 'heading',
    TABLE: 'table',
    TH: 'columnheader',
    TD: 'cell',
    TR: 'row',
    IMG: 'img',
    P: 'paragraph',
    SUMMARY: 'button',
    NAV: 'navigation',
    FORM: 'form',
    ARTICLE: 'article',
    DIALOG: 'dialog',
    CANVAS: 'canvas',
    MAIN: 'main',
    LI: 'listitem',
    UL: 'list',
    OL: 'list',
    IFRAME: 'frame',
    LABEL: 'label',
  };
  const inputs = {
    button: 'button',
    checkbox: 'checkbox',
    email: 'textbox',
    file: 'file',
    password: 'protected',
    radio: 'radio',
    range: 'slider',
    reset: 'button',
    search: 'searchbox',
    submit: 'button',
    number: 'spinbutton',
  };
  const role = (e) =>
    e.getAttribute('role')?.split(' ')[0] ||
    (e.tagName === 'INPUT'
      ? inputs[e.type] || 'textbox'
      : roles[e.tagName] || (e.isContentEditable ? 'textbox' : 'generic'));

  const label = (e) => {
    const labelled = e
      .getAttribute('aria-labelledby')
      ?.split(/\s+/)
      .map((k) => e.getRootNode().getElementById?.(k)?.textContent || '')
      .join(' ');
    const implicit = e.labels?.length
      ? Array.from(e.labels)
          .map((x) => x.innerText)
          .join(' ')
      : '';
    const name =
      e.getAttribute('aria-label') ||
      labelled ||
      implicit ||
      e.alt ||
      e.placeholder ||
      e.title ||
      (e.tagName === 'INPUT' && ['button', 'submit'].includes(e.type) ? e.value : '') ||
      (!['INPUT', 'TEXTAREA', 'SELECT', 'IFRAME', 'FORM', 'MAIN', 'NAV', 'ARTICLE', 'TABLE', 'UL', 'OL', 'TR'].includes(
        e.tagName
      ) && !e.isContentEditable
        ? e.innerText
        : '');
    return clean(name, 200);
  };

  const semantic =
    'button,a[href],select,input:not([type=hidden]),textarea,[role],[contenteditable=true],summary,table,th,td,tr,h1,h2,h3,h4,h5,h6,p,li,iframe,img[alt],canvas,form,article,main,nav,dialog,[tabindex]';

  const normalizeText = (value, n = 512) =>
    String(value || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, n);

  const find = (target, optional = false, many = false) => {
    if (!target) return active() || document.body;
    let t = target;
    let parsedNth;
    if (typeof t === 'string') {
      if (t.startsWith('@')) {
        t = { rid: t.slice(1) };
      } else {
        let expr = t.trim();
        const nthMatch = /\s*>>\s*nth=(-?\d+)\s*$/.exec(expr);
        if (nthMatch) {
          parsedNth = Number(nthMatch[1]);
          if (!Number.isInteger(parsedNth) || parsedNth < -1 || parsedNth > 15000) bad('INVALID_SELECTOR');
          expr = expr.slice(0, nthMatch.index).trim();
        }
        if (expr.startsWith('css=')) {
          t = { css: expr.slice(4).trim() };
        } else if (expr.startsWith('text=')) {
          const raw = expr.slice(5).trim();
          const quote = raw[0];
          const isQuoted = raw.length >= 2 && (quote === '"' || quote === "'") && raw[raw.length - 1] === quote;
          t = isQuoted ? { text: raw.slice(1, -1) } : { textContains: raw };
        } else if (expr.startsWith('loc=role:')) {
          const rest = expr.slice('loc=role:'.length);
          const bracket = rest.indexOf('[');
          const roleName = (bracket === -1 ? rest : rest.slice(0, bracket)).toLowerCase();
          if (!/^[a-z][a-z0-9-]*$/.test(roleName)) bad('INVALID_SELECTOR');
          t = { role: roleName };
          if (bracket !== -1) {
            if (!rest.endsWith(']')) bad('INVALID_SELECTOR');
            const cond = rest.slice(bracket + 1, -1);
            const eq = cond.indexOf('=');
            if (eq <= 0) bad('INVALID_SELECTOR');
            const keyPart = cond.slice(0, eq).trim();
            const rawVal = cond.slice(eq + 1).trim();
            const qCh = rawVal[0];
            if (
              (keyPart !== 'name' && keyPart !== 'name*') ||
              rawVal.length < 2 ||
              (qCh !== '"' && qCh !== "'") ||
              rawVal[rawVal.length - 1] !== qCh
            ) {
              bad('INVALID_SELECTOR');
            }
            const attrVal = rawVal.slice(1, -1);
            if (keyPart === 'name*') t.nameContains = attrVal;
            else t.name = attrVal;
          }
        } else {
          t = { css: expr };
        }
        if (parsedNth !== undefined) t.nth = parsedNth;
      }
    }
    let options;
    if (t.rid) {
      const original = saved.map.get(t.rid);
      if (!original?.isConnected) bad('STALE_REFERENCE');
      return many ? (visible(original) ? [original] : []) : original;
    }
    if (t.css) {
      validateSelector(t.css);
      options = all(t.css);
    } else if (
      t.role ||
      t.text !== undefined ||
      t.textContains !== undefined ||
      t.name !== undefined ||
      t.nameContains !== undefined ||
      t.label !== undefined ||
      t.labelContains !== undefined
    ) {
      options = all(semantic).filter((el) => !t.role || role(el) === t.role);
      if (t.name !== undefined) options = options.filter((el) => label(el) === t.name);
      if (t.nameContains !== undefined) {
        const needle = normalizeText(t.nameContains).toLowerCase();
        if (!needle) bad('INVALID_SELECTOR');
        options = options.filter((el) => label(el).toLowerCase().includes(needle));
      }
      if (t.label !== undefined) options = options.filter((el) => label(el) === t.label);
      if (t.labelContains !== undefined) {
        const needle = normalizeText(t.labelContains).toLowerCase();
        if (!needle) bad('INVALID_SELECTOR');
        options = options.filter((el) => label(el).toLowerCase().includes(needle));
      }
      if (t.text !== undefined) options = options.filter((el) => clean(el.innerText, 512) === t.text);
      if (t.textContains !== undefined) {
        const needle = normalizeText(t.textContains).toLowerCase();
        if (!needle) bad('INVALID_SELECTOR');
        options = options.filter((el) => clean(el.innerText, 512).toLowerCase().includes(needle));
      }
    } else {
      bad('INVALID_SELECTOR');
    }
    options = options.filter(visible);
    if (many) {
      if (t.nth === undefined) return options;
      if (!Number.isInteger(t.nth) || t.nth < -1 || t.nth > 15000) bad('INVALID_SELECTOR');
      const idx = t.nth === -1 ? options.length - 1 : t.nth;
      return idx >= 0 && options[idx] ? [options[idx]] : [];
    }
    if (!options.length) {
      if (optional) return null;
      bad('NO_MATCH');
    }
    if (t.nth !== undefined) {
      if (!Number.isInteger(t.nth) || t.nth < -1) bad('INVALID_SELECTOR');
      const idx = t.nth === -1 ? options.length - 1 : t.nth;
      if (idx < 0 || idx >= options.length) bad('NO_MATCH');
      return options[idx];
    }
    if (options.length !== 1) bad('AMBIGUOUS');
    return options[0];
  };

  const hit = (x, y) => {
    let e = document.elementFromPoint(x, y);
    while (e?.shadowRoot) {
      const inner = e.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === e) break;
      e = inner;
    }
    return e;
  };

  const bounds = (e) => {
    const b = rectOf(e);
    return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) };
  };

  const confirm = (e) => {
    if (!visible(e)) bad('NOT_VISIBLE');
    if (closestSel(e, ':disabled,[aria-disabled=true],[inert]')) bad('DISABLED');
    let x;
    let y;
    if (q.point) {
      ({ x, y } = q.point);
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) {
        bad('BAD_ARGUMENT');
      }
    } else {
      const clipped = () => {
        const r = rectOf(e);
        let left = Math.max(0, r.left);
        let top = Math.max(0, r.top);
        let right = Math.min(innerWidth, r.right);
        let bottom = Math.min(innerHeight, r.bottom);
        for (
          let node = e.parentElement || e.getRootNode()?.host;
          node && node !== document.body;
          node = node.parentElement || node.getRootNode()?.host
        ) {
          const style = styleOf(node);
          if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
          const box = rectOf(node);
          if (style.overflowX !== 'visible') {
            left = Math.max(left, box.left);
            right = Math.min(right, box.right);
          }
          if (style.overflowY !== 'visible') {
            top = Math.max(top, box.top);
            bottom = Math.min(bottom, box.bottom);
          }
        }
        return right > left && bottom > top ? [(left + right) / 2, (top + bottom) / 2] : null;
      };
      let target = clipped();
      if (!target) {
        e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        target = clipped();
      }
      if (!target) bad('NOT_VISIBLE');
      [x, y] = target;
    }
    const top = hit(x, y);
    if (!top || !(top === e || e.contains(top) || closestSel(top, 'label')?.control === e)) bad('OCCLUDED');
    if (closestSel(e, sensitiveSelector)) bad('UNSAFE_TARGET');
    return { x, y };
  };

  function submission(form, el) {
    if (
      !form ||
      form.method.toUpperCase() !== 'POST' ||
      form.enctype !== 'application/x-www-form-urlencoded' ||
      (form.target && form.target !== '_self') ||
      form.elements.length > 60
    ) {
      return;
    }
    if (
      el.hasAttribute('formaction') ||
      el.hasAttribute('formmethod') ||
      el.hasAttribute('formtarget') ||
      el.hasAttribute('formenctype')
    ) {
      return;
    }
    const fields = [];
    for (const f of form.elements) {
      if (!f.name || matchesSel(f, ':disabled') || (f !== el && ['button', 'submit', 'reset'].includes(f.type)))
        continue;
      if (
        !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(f.tagName) ||
        matchesSel(f, sensitiveSelector) ||
        closestSel(f, '[data-private],[data-sensitive]') ||
        /password|code|secret|token|card|auth|key|cookie|pin|otp|credential/i.test(f.name) ||
        ['hidden', 'file', 'image', 'password'].includes(f.type)
      ) {
        return;
      }
      if (['radio', 'checkbox'].includes(f.type) && !f.checked) continue;
      if (f.multiple || f.value.length > 4096 || f.name.length > 80) return;
      fields.push([f.name, f.value.replace(/\r?\n/g, '\r\n')]);
    }
    return { method: 'POST', url: form.action, fields };
  }

  const info = (e) => {
    const el = closestSel(e, 'button,a,input,select,textarea,[role=button]') || e;
    const form = el.form || closestSel(el, 'form');
    const data = form
      ? [...form.elements]
          .filter(
            (x) =>
              !matchesSel(x, 'input[type=hidden],input[type=password],input[type=file]') &&
              !closestSel(x, '[data-private],[data-sensitive]')
          )
          .slice(0, 100)
          .map((x) => [x.name, x.value?.slice(0, 4096), x.checked])
      : [];
    const submitter = form && [...form.elements].find((x) => x.type === 'submit' && !x.disabled);
    const link = closestSel(el, 'a[href]');
    const linkTarget = link?.getAttribute('target') || document.querySelector('base[target]')?.target || '';
    return {
      ...meta,
      rid: ref(el),
      label: label(el),
      role: role(el),
      bounds: bounds(el),
      submit: !q.explicitHandoff && !!form && (el.type === 'submit' || q.key === 'Enter'),
      sensitive: !!closestSel(el, sensitiveSelector),
      multiple: !!el.multiple,
      plan: q.explicitHandoff ? undefined : submission(form, el),
      formHash: JSON.stringify([
        form?.action || '',
        form?.method,
        form?.enctype,
        form?.target,
        data,
        submitter?.formAction,
        submitter?.formMethod,
        submitter?.formTarget,
        link?.href || '',
        linkTarget,
        el.getAttribute('formaction') || '',
      ]),
    };
  };

  const act = (e, action) => {
    const point = confirm(e);
    if (q.nativeLinks && (action === 'click' || (action === 'key' && q.key === 'Enter' && q.phase === 'press'))) {
      const field = closestSel(e, 'input,button');
      if (field?.form && (field.type === 'submit' || (action === 'key' && field.tagName === 'INPUT'))) {
        const submitter =
          field.type === 'submit' ? field : [...field.form.elements].find((x) => x.type === 'submit' && !x.disabled);
        const target =
          submitter?.getAttribute('formtarget') ??
          field.form.getAttribute('target') ??
          document.querySelector('base[target]')?.target;
        if (target && !/^_(self|parent|top)$/i.test(target)) {
          const href = submitter?.hasAttribute('formaction') ? submitter.formAction : field.form.action;
          return { nativeLink: { href, rid: ref(field), form: true, enter: action === 'key' } };
        }
      }
    }
    const fire = (name, extra = {}) =>
      e.dispatchEvent(
        new MouseEvent(name, {
          bubbles: true,
          cancelable: true,
          composed: true,
          clientX: point.x,
          clientY: point.y,
          ...extra,
        })
      );
    if (action === 'assignFiles') {
      // Legacy fallback only; Camoucat uses Playwright native ElementHandle.setInputFiles()
      if (
        !matchesSel(e, 'input[type=file]') ||
        !Array.isArray(q.files) ||
        !q.files.length ||
        (!e.multiple && q.files.length !== 1)
      ) {
        bad('FILE_COUNT');
      }
      const transfer = new DataTransfer();
      for (const f of q.files) {
        const data = f.base64 === undefined ? f.data : Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
        transfer.items.add(new File([data], f.name, { type: f.mime || 'application/octet-stream' }));
      }
      e.files = transfer.files;
      e.dispatchEvent(new Event('input', { bubbles: true }));
      e.dispatchEvent(new Event('change', { bubbles: true }));
      return { count: e.files.length };
    }
    if (action === 'click' || action === 'dblclick') {
      if (matchesSel(e, 'input[type=file]')) return { fileChooser: true, rid: ref(e), multiple: !!e.multiple };
      const link = closestSel(e, 'a[href]');
      if (q.nativeLinks && action === 'click' && link && !link.hasAttribute('download')) {
        const target = link.getAttribute('target') || document.querySelector('base[target]')?.target || '';
        if (target && !/^_(self|parent|top)$/i.test(target)) {
          return { nativeLink: { href: link.href, rid: ref(link), point } };
        }
      }
      const count = action === 'dblclick' ? 2 : 1;
      for (let i = 1; i <= count; i++) {
        if (!e.isConnected) break;
        fire('mousedown', { buttons: 1, detail: i });
        e.focus({ preventScroll: true });
        fire('mouseup', { detail: i });
        if (q.point) fire('click', { detail: i });
        else e.click();
      }
      if (count === 2) fire('dblclick', { detail: 2 });
      return { clicked: count };
    }
    if (action === 'focus') {
      e.focus({ preventScroll: true });
      return { focused: active() === e };
    }
    if (action === 'hover') {
      for (const k of ['mouseover', 'mouseenter', 'mousemove']) fire(k);
      return { hovered: true };
    }
    if (action === 'fill' || action === 'insert') {
      const isRich = action === 'insert' && q.value && typeof q.value === 'object' && !Array.isArray(q.value);
      const text = isRich ? q.value.text : q.value;
      const html = isRich && typeof q.value.html === 'string' ? q.value.html : '';
      if (typeof text !== 'string' || text.length > 32768 || html.length > 65536) bad('BAD_ARGUMENT');
      if (
        e.readOnly ||
        (!e.isContentEditable &&
          !matchesSel(
            e,
            'textarea,input:not([type=password]):not([type=hidden]):not([type=file]):not([type=submit]):not([type=checkbox]):not([type=radio])'
          ))
      ) {
        bad('UNSAFE_TARGET');
      }
      e.focus({ preventScroll: true });
      let usedHtml = false;
      if (e.isContentEditable && html && typeof DOMParser === 'function') {
        const ALLOWED_TAGS = new Set([
          'P',
          'BR',
          'B',
          'STRONG',
          'I',
          'EM',
          'U',
          'S',
          'CODE',
          'PRE',
          'BLOCKQUOTE',
          'UL',
          'OL',
          'LI',
          'H1',
          'H2',
          'H3',
          'H4',
          'H5',
          'H6',
          'A',
          'SPAN',
          'DIV',
          'TABLE',
          'THEAD',
          'TBODY',
          'TR',
          'TH',
          'TD',
        ]);
        const parsedDoc = new DOMParser().parseFromString(html, 'text/html');
        const sanitizeNode = (node) => {
          if (node.nodeType === 3) return document.createTextNode(node.nodeValue || '');
          if (node.nodeType !== 1) return null;
          const tag = node.tagName.toUpperCase();
          if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH'].includes(tag)) return null;
          if (!ALLOWED_TAGS.has(tag)) {
            const frag = document.createDocumentFragment();
            for (const child of node.childNodes) {
              const cleanChild = sanitizeNode(child);
              if (cleanChild) frag.appendChild(cleanChild);
            }
            return frag;
          }
          const out = document.createElement(tag);
          if (tag === 'A') {
            const rawHref = node.getAttribute('href') || '';
            try {
              const u = new URL(rawHref);
              if (['http:', 'https:'].includes(u.protocol)) out.setAttribute('href', u.href);
            } catch {}
          }
          for (const child of node.childNodes) {
            const cleanChild = sanitizeNode(child);
            if (cleanChild) out.appendChild(cleanChild);
          }
          return out;
        };
        const frag = document.createDocumentFragment();
        for (const child of parsedDoc.body.childNodes) {
          const cleanChild = sanitizeNode(child);
          if (cleanChild) frag.appendChild(cleanChild);
        }
        const sel = typeof getSelection === 'function' ? getSelection() : null;
        if (sel && sel.rangeCount > 0 && e.contains(sel.anchorNode)) {
          const range = sel.getRangeAt(0);
          range.deleteContents();
          range.insertNode(frag);
          range.collapse(false);
        } else {
          e.appendChild(frag);
        }
        usedHtml = true;
      } else if (e.isContentEditable) {
        e.textContent = (action === 'insert' ? e.textContent : '') + text;
      } else {
        const newVal =
          action === 'fill'
            ? text
            : e.value.slice(0, e.selectionStart ?? e.value.length) +
              text +
              e.value.slice(e.selectionEnd ?? e.value.length);
        const setter = Object.getOwnPropertyDescriptor(
          e.tagName === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype,
          'value'
        ).set;
        setter.call(e, newVal);
      }
      e.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          inputType: action === 'fill' ? 'insertReplacementText' : usedHtml ? 'insertFromPaste' : 'insertText',
          data: text,
        })
      );
      e.dispatchEvent(new Event('change', { bubbles: true }));
      return usedHtml ? { length: text.length, html: true } : { length: text.length };
    }
    if (action === 'selectOption') {
      if (e.tagName !== 'SELECT') bad('NOT_SELECTABLE');
      const rawOptions = Array.from(e.options);
      const list = q.value === null ? [] : Array.isArray(q.value) ? q.value : [q.value];
      if (!e.multiple && list.length !== 1) bad('NOT_SELECTABLE');
      const found = list.map((v) => {
        if (typeof v === 'string') return rawOptions.find((x) => !x.disabled && (x.value === v || x.label === v));
        if (v && typeof v === 'object' && Number.isInteger(v.index)) {
          const candidate = rawOptions[v.index];
          return candidate && !candidate.disabled ? candidate : null;
        }
        if (v && typeof v === 'object' && typeof v.label === 'string') {
          return rawOptions.find((x) => !x.disabled && x.label === v.label);
        }
        return null;
      });
      if (found.some((x) => !x)) bad('NOT_SELECTABLE');
      for (const option of rawOptions) option.selected = found.includes(option);
      for (const name of ['input', 'change']) e.dispatchEvent(new Event(name, { bubbles: true }));
      return { selected: found.length };
    }
    if (action === 'dragAndDrop') {
      const dest = find(q.to);
      confirm(dest);
      const dt = new DataTransfer();
      const drag = (el, name) =>
        el.dispatchEvent(new DragEvent(name, { bubbles: true, cancelable: true, composed: true, dataTransfer: dt }));
      drag(e, 'dragstart');
      drag(dest, 'dragenter');
      drag(dest, 'dragover');
      drag(dest, 'drop');
      drag(e, 'dragend');
      return { dropped: true };
    }
    if (action === 'wheel') {
      const accepted = e.dispatchEvent(
        new WheelEvent('wheel', { deltaX: q.dx, deltaY: q.dy, bubbles: true, cancelable: true, composed: true })
      );
      let scroller = null;
      let contained = false;
      if (accepted) {
        for (let node = e; node && node !== document.body; node = node.parentElement || node.getRootNode()?.host) {
          const css = styleOf(node);
          const x =
            q.dx &&
            /(auto|scroll|overlay)/.test(css.overflowX) &&
            node.scrollWidth > node.clientWidth &&
            (q.dx < 0 ? node.scrollLeft > 0 : node.scrollLeft + node.clientWidth < node.scrollWidth);
          const y =
            q.dy &&
            /(auto|scroll|overlay)/.test(css.overflowY) &&
            node.scrollHeight > node.clientHeight &&
            (q.dy < 0 ? node.scrollTop > 0 : node.scrollTop + node.clientHeight < node.scrollHeight);
          if (x || y) {
            scroller = node;
            break;
          }
          if (
            (q.dy && node.scrollHeight > node.clientHeight && ['contain', 'none'].includes(css.overscrollBehaviorY)) ||
            (q.dx && node.scrollWidth > node.clientWidth && ['contain', 'none'].includes(css.overscrollBehaviorX))
          ) {
            contained = true;
            break;
          }
        }
        if (!contained) (scroller || window).scrollBy({ left: q.dx, top: q.dy, behavior: 'instant' });
      }
      return {
        x: scrollX,
        y: scrollY,
        prevented: !accepted,
        contained,
        container: scroller ? { x: scroller.scrollLeft, y: scroller.scrollTop } : null,
      };
    }
    if (['mousedown', 'mouseup', 'mousemove'].includes(action)) {
      if (action === 'mousedown') saved.heldPointer = { element: e, point };
      if (action === 'mouseup') saved.heldPointer = null;
      fire(action, { buttons: saved.heldPointer ? 1 : 0 });
      return true;
    }
    if (action === 'key') {
      e.focus({ preventScroll: true });
      const { key, phase } = q;
      saved.heldKeys ??= new Map();
      if (phase === 'down') saved.heldKeys.set(key, e);
      if (phase === 'up') saved.heldKeys.delete(key);
      const modifiers = [
        ...(q.modifiers || []),
        ...[...saved.heldKeys.keys()].filter((k) => ['Shift', 'Control', 'Meta', 'Alt'].includes(k)),
      ];
      const dispatch = (type) =>
        e.dispatchEvent(
          new KeyboardEvent(type, {
            key,
            code: key.length === 1 ? 'Key' + key.toUpperCase() : key,
            bubbles: true,
            cancelable: true,
            composed: true,
            ctrlKey: modifiers.includes('Control'),
            metaKey: modifiers.includes('Meta'),
            altKey: modifiers.includes('Alt'),
            shiftKey: modifiers.includes('Shift'),
          })
        );
      try {
        if (phase !== 'up' && dispatch('keydown') && phase === 'press') {
          if (key === 'Enter' && matchesSel(e, 'button,a[href],summary')) e.click();
          else if (key === 'Enter' && e.form && e.tagName === 'INPUT') {
            const button = [...e.form.elements].find((x) => x.type === 'submit' && !x.disabled);
            if (q.explicitHandoff && button) e.form.requestSubmit(button);
            else e.form.requestSubmit();
          } else if (key === ' ' && matchesSel(e, 'button,input[type=checkbox],input[type=radio]')) e.click();
          else if (key.length === 1 && !modifiers.length && matchesSel(e, 'input,textarea,[contenteditable=true]')) {
            return act(e, 'insert');
          }
        }
      } finally {
        if (phase !== 'down') dispatch('keyup');
      }
      return true;
    }
    bad('UNSUPPORTED_OPERATION');
  };

  const run = () => {
    if (q.op === 'snapshot') {
      const parent = q.target ? find(q.target) : null;
      const items = [];
      const max = Math.min(1000, Math.max(1, q.limit || 300));
      let skipped = 0;
      let beyondViewport = 0;
      for (const e of all(semantic)) {
        if (parent && e !== parent && !parent.contains(e) && e.getRootNode()?.host !== parent) continue;
        if (!visible(e)) {
          skipped++;
          continue;
        }
        if (q.mode === 'viewport' && !onScreen(e)) {
          skipped++;
          beyondViewport++;
          continue;
        }
        if (items.length >= max) {
          truncated = true;
          break;
        }
        const r = role(e);
        const item = {
          rid: ref(e),
          role: r,
          name: label(e),
          bounds: bounds(e),
          disabled: matchesSel(e, ':disabled') || !!closestSel(e, '[aria-disabled=true]'),
        };
        if ('checked' in e && ['checkbox', 'radio'].includes(r)) item.checked = !!e.checked;
        if (e.indeterminate) item.indeterminate = true;
        if (r === 'option' && 'selected' in e) item.selected = !!e.selected;
        if (e.required) item.required = true;
        if (e.readOnly) item.readOnly = true;
        if (e.hasAttributes()) {
          for (const [field, attribute] of [
            ['expanded', 'aria-expanded'],
            ['checked', 'aria-checked'],
            ['pressed', 'aria-pressed'],
            ['selected', 'aria-selected'],
            ['required', 'aria-required'],
            ['readOnly', 'aria-readonly'],
          ]) {
            const value = e.getAttribute(attribute);
            if (value === 'true' || value === 'false') item[field] = value === 'true';
            if (value === 'mixed' && ['checked', 'pressed'].includes(field)) item.indeterminate = true;
          }
        }
        if (r === 'heading') {
          const level = Number(e.getAttribute('aria-level') || e.tagName.slice(1));
          if (Number.isInteger(level) && level > 0 && level < 100) item.level = level;
        }
        if (e.tagName === 'CANVAS') item.evidence = 'visual-only';
        items.push(item);
      }
      return {
        items,
        mode: q.mode || 'viewport',
        skipped,
        beyondViewport,
        moreBelow: innerHeight + scrollY < document.documentElement.scrollHeight - 1,
        truncated,
        reason: truncated ? 'node-budget' : null,
        shadowRoots: roots.length - 1,
        height: document.documentElement.scrollHeight,
      };
    }
    if (q.op === 'extract') {
      if (q.extractor === 'tables') {
        const grids = 'table,[role=table],[role=grid],[role=treegrid]';
        const tables = all(grids).filter(visible);
        let textBudget = 250000;
        return tables.slice(0, 20).map((t) => {
          const native = t.tagName === 'TABLE';
          const positive = (v) => (Number.isSafeInteger(+v) && +v > 0 ? +v : null);
          const declared = positive(t.getAttribute('aria-rowcount'));
          const rowEls = (native ? Array.from(t.rows) : Array.from(t.querySelectorAll('[role=row]'))).filter(
            (r) => closestSel(r, grids) === t && visible(r)
          );
          const rows = [];
          const rowIndexes = [];
          const headers = [];
          let headerRows = 0;
          let clipped = false;
          for (const r of rowEls) {
            if (rows.length >= 500 || textBudget <= 0) {
              clipped = true;
              break;
            }
            const cells = (
              native
                ? Array.from(r.cells)
                : Array.from(r.querySelectorAll('[role=cell],[role=columnheader],[role=rowheader],[role=gridcell]'))
            ).filter((c) => closestSel(c, grids) === t && visible(c));
            if (!cells.length) continue;
            if (cells.length > 40) clipped = true;
            const row = cells.slice(0, 40).map((c) => {
              const raw = c.innerText || '';
              if (raw.length > 256 || !textBudget) clipped = true;
              const value = clean(raw, Math.min(textBudget, 256));
              textBudget = Math.max(0, textBudget - value.length);
              return value;
            });
            const header =
              !!closestSel(r, 'thead') ||
              (!rows.length && cells.every((c) => c.tagName === 'TH' || c.getAttribute('role') === 'columnheader'));
            if (header) {
              headerRows++;
              headers.splice(0, headers.length, ...row);
              continue;
            }
            rows.push(row);
            rowIndexes.push(positive(r.getAttribute('aria-rowindex')));
          }
          const keys = rows.map((row) => row[0]);
          const keyIssues =
            keys.length - new Set(keys.filter((k) => k && !/\[(?:email|token|number|restricted)\]/.test(k))).size;
          return {
            headers,
            rows,
            keys,
            keyIssues,
            loadedOnly: true,
            kind: native ? 'table' : 'aria-grid',
            declaredRows: declared,
            headerRows,
            rowIndexes,
            renderedDataRows: rows.length,
            missingRowCount: declared ? Math.max(0, declared - headerRows - rows.length) : null,
            busy: t.getAttribute('aria-busy') === 'true',
            truncated: clipped,
            moreTables: tables.length > 20,
            sourceCompleteness: 'unknown',
          };
        });
      }
      if (q.extractor === 'links') {
        return all('a[href]')
          .filter(visible)
          .slice(0, 200)
          .map((e) => {
            let value = '';
            try {
              const u = new URL(e.href);
              if (/^https?:$/.test(u.protocol) && !u.username && !u.password) {
                value = u.origin + u.pathname.replace(/\/(?:[0-9a-zA-Z+_%=-]{24,}|[0-9]{6,})(?=\/|$)/g, '/[redacted]');
              }
            } catch {}
            return { name: label(e), url: value };
          });
      }
      if (q.extractor === 'text') return clean((q.target ? find(q.target) : document.body)?.innerText, 8000);
      if (q.extractor === 'selection') return clean(getSelection()?.toString(), 2000);
      if (q.extractor === 'ready') return document.readyState;
      if (q.extractor === 'count') {
        const selector = q.css === undefined || q.css === '' ? 'table tr' : q.css;
        validateSelector(selector);
        return all(selector).filter(visible).length;
      }
      bad('UNSUPPORTED_EXTRACTOR');
    }
    if (q.op === 'wait') {
      const matches = find(q.target, true, true);
      if (q.condition === 'hidden') return matches.length === 0;
      if (q.condition === 'text') return matches.some((e) => clean(e.innerText, 512).includes(String(q.value)));
      if (q.condition === 'enabled') return matches.some((e) => !matchesSel(e, ':disabled,[aria-disabled=true]'));
      return matches.length >= (q.minimum || 1);
    }
    const e = q.point ? hit(q.point.x, q.point.y) : find(q.target);
    if (!e) bad('NO_MATCH');
    if (q.op === 'describe') {
      if (q.requireHit) confirm(e);
      return info(e);
    }
    if (q.op === 'act') {
      const age = nowMs() - q.issuedAt;
      if (!Number.isSafeInteger(q.issuedAt) || age < 0 || age > 3500) bad('STALE_ACTION');
      if (q.expected && ref(closestSel(e, 'button,a,input,select,textarea,[role=button]') || e) !== q.expected) {
        bad('STALE_REFERENCE');
      }
      if (q.formHash && info(e).formHash !== q.formHash) bad('STALE_REFERENCE');
      return act(e, q.action);
    }
    bad('UNSUPPORTED_OPERATION');
  };
  try {
    return { ok: true, value: run() };
  } catch (e) {
    return { ok: false, error: /^[A-Z_]{2,40}$/.test(e.message || '') ? e.message : 'UNOBSERVABLE' };
  }
}

// Init script executed before any page JavaScript to freeze critical DOM/JS primitives
// behind a non-enumerable Symbol slot.
function captureCleanNatives() {
  const NATIVES_SYM = Symbol.for('openEgo.frozenNatives.v1');
  if (globalThis[NATIVES_SYM]) return;
  const frozen = Object.freeze({
    Map,
    WeakMap,
    now: Date.now.bind(Date),
    docQsa: Document.prototype.querySelectorAll,
    fragQsa: DocumentFragment.prototype.querySelectorAll,
    matches: Element.prototype.matches,
    closest: Element.prototype.closest,
    rect: Element.prototype.getBoundingClientRect,
    getComputedStyle: window.getComputedStyle.bind(window),
  });
  Object.defineProperty(globalThis, NATIVES_SYM, {
    value: frozen,
    writable: false,
    enumerable: false,
    configurable: false,
  });
}

function releaseInputs() {
  const REF_SYM = Symbol.for('openEgo.privateRefs.v1');
  const state = globalThis[REF_SYM];
  if (!state) return;
  const keys = state.heldKeys;
  const ptr = state.heldPointer;
  state.heldKeys = new Map();
  state.heldPointer = null;
  const target = (e) => (e?.isConnected && e.ownerDocument === document ? e : document);
  for (const [key, e] of keys || []) {
    target(e).dispatchEvent(
      new KeyboardEvent('keyup', {
        key,
        code: key.length === 1 ? 'Key' + key.toUpperCase() : key,
        bubbles: true,
        cancelable: true,
        composed: true,
      })
    );
  }
  if (ptr) {
    target(ptr.element).dispatchEvent(
      new MouseEvent('mouseup', {
        button: 0,
        buttons: 0,
        clientX: ptr.point.x,
        clientY: ptr.point.y,
        bubbles: true,
        cancelable: true,
        composed: true,
      })
    );
  }
}

module.exports = { probe, releaseInputs, captureCleanNatives };
