(() => {
  const MAX_CANVAS = 2_000_000;

  function pathOf(el) {
    if (el.id && document.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1) {
      return `#${CSS.escape(el.id)}`;
    }
    const parts = [];
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const same = [...e.parentElement.children].filter(c => c.localName === e.localName);
      parts.unshift(`${CSS.escape(e.localName)}:nth-of-type(${same.indexOf(e) + 1})`);
    }
    return [":root", ...parts].join(" > ");
  }

  const find = path => {
    try {
      return document.querySelector(path);
    } catch {
      return null;
    }
  };
  const all = selector => [...document.querySelectorAll(selector)];
  const shown = el =>
    el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

  function isSecret(el) {
    const hint = `${el.name} ${el.id} ${el.getAttribute("autocomplete")}`;
    return (
      ["password", "hidden", "file"].includes(el.type) ||
      /cc-|card|cvv|cvc|ssn|one-time|otp|token|secret|passw/i.test(hint)
    );
  }

  function lookOfPage() {
    const look = {};
    for (const el of all("body *")) {
      if (el.closest("script,style,[contenteditable='true'],textarea,select") || !shown(el)) {
        continue;
      }
      const text = [...el.childNodes]
        .filter(n => n.nodeType === 3)
        .map(n => n.textContent)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (text || /^(img|canvas|video|audio|iframe)$/.test(el.localName)) {
        look[pathOf(el)] = text.slice(0, 80);
      }
    }
    return look;
  }

  const draggableKey = el =>
    el.id || el.getAttribute("data-id") || `${el.localName}:${el.textContent.trim()}`;

  function findDraggable(key) {
    const hits = all("[draggable='true']").filter(el => draggableKey(el) === key);
    return hits.length === 1 ? hits[0] : null;
  }

  function capture() {
    const snap = { url: location.href, scroll: { x: scrollX, y: scrollY }, skipped: [] };

    snap.forms = [];
    for (const el of all("input, textarea, select")) {
      if (el.type === "hidden") continue;
      if (isSecret(el)) {
        if (el.value) snap.skipped.push(`skipped field ${pathOf(el)}`);
        continue;
      }
      snap.forms.push({
        path: pathOf(el),
        value: el.value,
        checked: ["checkbox", "radio"].includes(el.type) ? el.checked : null,
        selected: el.multiple ? [...el.options].map(o => o.selected) : null
      });
    }

    snap.editable = all("[contenteditable='true']").map(el => ({
      path: pathOf(el),
      html: el.innerHTML
    }));

    snap.scrollers = all("body *")
      .filter(el => el.scrollTop || el.scrollLeft)
      .map(el => ({ path: pathOf(el), x: el.scrollLeft, y: el.scrollTop }));

    snap.media = all("video, audio").map(el => ({
      path: pathOf(el),
      time: el.currentTime,
      paused: el.paused,
      muted: el.muted,
      volume: el.volume,
      rate: el.playbackRate
    }));

    snap.canvases = [];
    for (const el of all("canvas")) {
      let data = null;
      try {
        data = el.toDataURL();
      } catch {}
      if (!data || data.length > MAX_CANVAS) {
        snap.skipped.push(
          `skipped canvas ${pathOf(el)} (${data ? "size" : "tainted"})`
        );
        continue;
      }
      snap.canvases.push({ path: pathOf(el), width: el.width, height: el.height, data });
    }

    snap.details = all("details, dialog").map(el => ({ path: pathOf(el), open: el.open }));

    snap.toggles = all("body [id]").map(el => ({
      path: pathOf(el),
      cls: el.getAttribute("class"),
      shown: shown(el)
    }));

    snap.draggables = all("[draggable='true']").map(el => ({
      key: draggableKey(el),
      parent: pathOf(el.parentElement),
      index: [...el.parentElement.children].indexOf(el),
      style: el.getAttribute("style")
    }));

    const active = document.activeElement;
    snap.focus =
      active && active !== document.body
        ? {
            path: pathOf(active),
            start: isSecret(active) ? null : active.selectionStart ?? null,
            end: active.selectionEnd ?? null
          }
        : null;

    const sel = getSelection();
    snap.selection = null;
    if (sel.rangeCount && sel.toString()) {
      const r = sel.getRangeAt(0);
      const point = (node, offset) =>
        node.nodeType === 1
          ? { path: pathOf(node), child: null, offset }
          : { path: pathOf(node.parentElement), child: [...node.parentElement.childNodes].indexOf(node), offset };
      snap.selection = {
        text: sel.toString(),
        start: point(r.startContainer, r.startOffset),
        end: point(r.endContainer, r.endOffset)
      };
    }

    snap.look = lookOfPage();
    return snap;
  }

  function fire(el) {
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  const attempt = fn => {
    try {
      fn();
    } catch (e) {
      console.debug("tabycat:", e);
    }
  };

  async function restore(snap) {
    for (const s of snap.details) attempt(() => (find(s.path).open = s.open));
    for (const s of snap.toggles) {
      attempt(() => {
        const el = find(s.path);
        if (shown(el) === s.shown || el.getAttribute("class") === (s.cls ?? null)) return;
        if (s.cls == null) el.removeAttribute("class");
        else el.setAttribute("class", s.cls);
      });
    }
    for (const s of [...snap.draggables].sort((a, b) => a.index - b.index)) {
      attempt(() => {
        const el = findDraggable(s.key),
          parent = find(s.parent);
        if (el.parentElement !== parent || parent.children[s.index] !== el) {
          el.remove();
          parent.insertBefore(el, parent.children[s.index] || null);
        }
        if (s.style != null) el.setAttribute("style", s.style);
      });
    }
    for (const s of snap.forms) {
      attempt(() => {
        const el = find(s.path);
        if (s.selected) [...el.options].forEach((o, i) => (o.selected = s.selected[i]));
        else if (el.value !== s.value) el.value = s.value;
        if (s.checked != null) el.checked = s.checked;
        fire(el);
      });
    }
    for (const s of snap.editable) {
      attempt(() => {
        const el = find(s.path);
        el.innerHTML = s.html;
        fire(el);
      });
    }
    for (const s of snap.media) {
      attempt(() => {
        const el = find(s.path);
        Object.assign(el, {
          currentTime: s.time,
          muted: s.muted,
          volume: s.volume,
          playbackRate: s.rate
        });
      });
    }
    for (const s of snap.canvases) {
      const el = find(s.path);
      if (!el) continue;
      const image = new Image();
      image.src = s.data;
      try {
        await image.decode();
        el.width = s.width;
        el.height = s.height;
        el.getContext("2d").drawImage(image, 0, 0);
      } catch (e) {
        console.debug("tabycat:", e);
      }
    }
    if (snap.focus) {
      attempt(() => {
        const el = find(snap.focus.path);
        el.focus({ preventScroll: true });
        if (snap.focus.start != null) el.setSelectionRange(snap.focus.start, snap.focus.end);
      });
    }
    if (snap.selection) {
      attempt(() => {
        const at = p => [
          p.child == null ? find(p.path) : find(p.path).childNodes[p.child],
          p.offset
        ];
        const range = document.createRange();
        range.setStart(...at(snap.selection.start));
        range.setEnd(...at(snap.selection.end));
        getSelection().removeAllRanges();
        getSelection().addRange(range);
      });
    }
    for (const s of snap.scrollers) {
      attempt(() => find(s.path).scrollTo({ left: s.x, top: s.y, behavior: "instant" }));
    }
    scrollTo({ left: snap.scroll.x, top: snap.scroll.y, behavior: "instant" });

    const holdsInput =
      snap.editable.length ||
      all("input, textarea").some(
        el =>
          el.type !== "hidden" &&
          (el.value !== el.defaultValue || el.checked !== el.defaultChecked)
      );
    if (holdsInput && globalThis.tabycatWatch) {
      tabycatWatch.touched ??= "restored input";
    }
  }

  function check(snap) {
    const good = [],
      bad = [...snap.skipped],
      added = [];
    const test = (label, fn) => {
      let ok = false;
      try {
        ok = fn();
      } catch {}
      (ok ? good : bad).push(label);
    };
    const close = (a, b, by = 1) => Math.abs(a - b) <= by;

    test("url", () => location.href === snap.url);
    test("scroll", () => close(scrollX, snap.scroll.x) && close(scrollY, snap.scroll.y));

    snap.forms.forEach(s =>
      test(`form ${s.path}`, () => {
        const el = find(s.path);
        return (
          el.value === s.value &&
          (s.checked == null || el.checked === s.checked) &&
          (!s.selected || [...el.options].every((o, i) => o.selected === s.selected[i]))
        );
      })
    );
    snap.editable.forEach(s =>
      test(`editable ${s.path}`, () => find(s.path).innerHTML === s.html)
    );
    snap.scrollers.forEach(s =>
      test(`scroller ${s.path}`, () => {
        const el = find(s.path);
        return close(el.scrollLeft, s.x) && close(el.scrollTop, s.y);
      })
    );
    snap.media.forEach(s =>
      test(`media ${s.path}${s.paused ? "" : " (playing)"}`, () => {
        const el = find(s.path);
        return (
          el.paused === s.paused &&
          close(el.currentTime, s.time, 0.75) &&
          el.muted === s.muted &&
          close(el.volume, s.volume, 0.01) &&
          close(el.playbackRate, s.rate, 0.01)
        );
      })
    );
    snap.canvases.forEach(s =>
      test(`canvas ${s.path}`, () => find(s.path).toDataURL() === s.data)
    );
    snap.details.forEach(s => test(`open ${s.path}`, () => find(s.path).open === s.open));
    snap.draggables.forEach(s =>
      test(`drag ${s.key}`, () => {
        const el = findDraggable(s.key);
        return (
          el.parentElement === find(s.parent) &&
          [...el.parentElement.children].indexOf(el) === s.index
        );
      })
    );
    if (snap.focus) {
      test("focus", () => document.activeElement === find(snap.focus.path));
    }
    if (snap.selection) {
      test("selection", () => getSelection().toString() === snap.selection.text);
    }

    const now = lookOfPage();
    for (const path of new Set([...Object.keys(snap.look), ...Object.keys(now)])) {
      const before = snap.look[path],
        after = now[path];
      if (before === after) continue;
      if (before === undefined) added.push(after || path);
      else if (after === undefined) bad.push(`removed: "${before || path}"`);
      else bad.push(`changed: "${before}" -> "${after}"`);
    }

    const blind = [];
    if (all("iframe").length) blind.push("iframes");
    if (all("*").some(el => el.shadowRoot)) blind.push("shadow dom");
    blind.push("in-memory state");
    return { good, bad, added, blind };
  }

  async function reasonToKeep(idleMs) {
    const watch = globalThis.tabycatWatch;
    if (!watch) return "unwatched";
    if (!watch.hiddenSince || Date.now() - watch.hiddenSince < idleMs) return "not idle";
    if (watch.touched) return watch.touched;
    if (all("video, audio").some(el => !el.paused)) return "playing";
    const before = JSON.stringify(lookOfPage());
    await new Promise(resolve => setTimeout(resolve, 2500));
    return JSON.stringify(lookOfPage()) === before ? null : "mutating";
  }

  globalThis.tabycat = { capture, restore, check, reasonToKeep };
})();