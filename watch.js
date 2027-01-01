if (!globalThis.tabycatWatch) {
  const watch = (globalThis.tabycatWatch = {
    touched: null,
    hiddenSince: document.hidden ? Date.now() : null
  });

  const mark = reason => {
    watch.touched ??= reason;
  };

  const on = (type, fn) =>
    addEventListener(type, e => {
      if (e.isTrusted) fn(e);
    }, true);

  on("input", () => mark("input changed"));
  on("drop", () => mark("drop event"));
  on("pointerdown", e => {
    if (
      e.target.closest?.(
        "button, [role='button'], input, select, summary, label, canvas, [draggable='true']"
      )
    ) {
      mark("control click");
    }
  });
  on("keydown", e => {
    const scrolling = /^(Arrow|Page|Home|End|Tab|Shift|Control|Alt|Meta|Escape| )/.test(e.key);
    if (!scrolling && !e.ctrlKey && !e.metaKey && !e.altKey) {
      mark("key press");
    }
  });

  addEventListener("visibilitychange", () => {
    watch.hiddenSince = document.hidden ? Date.now() : null;
  });

  if (document.readyState !== "loading") {
    const changed = [...document.querySelectorAll("input, textarea, select")].some(el => {
      if (el.type === "hidden") return false;
      if (el.localName === "select") {
        const start = Math.max([...el.options].findIndex(o => o.defaultSelected), 0);
        return !el.multiple && el.selectedIndex !== start;
      }
      if (["checkbox", "radio"].includes(el.type)) {
        return el.checked !== el.defaultChecked;
      }
      return el.value !== el.defaultValue;
    });

    const workArea = [...document.querySelectorAll("canvas, [contenteditable='true']")].some(
      el => el.localName === "canvas" || el.textContent.trim()
    );

    if (changed || workArea) {
      mark("pre-existing form or canvas state");
    }
  }
}