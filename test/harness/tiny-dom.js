export function makeTinyDom() {
  const tracked = [];
  let activeElement = null;

  class Node {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = "";
      this.textContent = "";
      this.value = "";
      this.hidden = false;
      this.disabled = false;
      this.children = [];
      this.parentNode = null;
      this.dataset = {};
      this.attrs = {};
      this.style = {
        props: {},
        setProperty(k, v) { this.props[k] = String(v); },
      };
      this._listeners = new Map();
      this.classList = {
        add: (...names) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const n of names) cur.add(n);
          this.className = [...cur].join(" ");
        },
        remove: (...names) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const n of names) cur.delete(n);
          this.className = [...cur].join(" ");
        },
        toggle: (name, force) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          const has = cur.has(name);
          const next = force === undefined ? !has : Boolean(force);
          if (next) cur.add(name);
          else cur.delete(name);
          this.className = [...cur].join(" ");
          return next;
        },
        contains: (name) => this.className.split(/\s+/).filter(Boolean).includes(name),
      };
    }
    get isConnected() {
      let cursor = this;
      while (cursor) {
        if (cursor === body) return true;
        cursor = cursor.parentNode;
      }
      return false;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        n.parentNode = this;
        this.children.push(n);
      }
    }
    replaceChildren(...nodes) {
      for (const child of this.children) child.parentNode = null;
      this.children = [];
      this.append(...nodes);
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
    contains(other) {
      if (other === this) return true;
      return this.children.some((child) => child.contains(other));
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    getBoundingClientRect() { return { left: 100, top: 100, right: 300, bottom: 130, width: 200, height: 30 }; }
    focus() { activeElement = this; }
    select() {}
    scrollIntoView() {}
    matches(sel) {
      if (sel.startsWith(".")) return this.classList.contains(sel.slice(1));
      if (sel.includes(".")) {
        const [tag, cls] = sel.split(".");
        return (!tag || this.tagName === tag.toUpperCase()) && this.classList.contains(cls);
      }
      return this.tagName === sel.toUpperCase();
    }
    closest(sel) {
      let cursor = this;
      while (cursor) {
        if (cursor.matches(sel)) return cursor;
        cursor = cursor.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.matches(sel)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
    addEventListener(type, fn, opts) {
      tracked.push({ op: "add", target: this, type, fn, opts });
      const list = this._listeners.get(type) ?? [];
      list.push({ fn, opts });
      this._listeners.set(type, list);
    }
    removeEventListener(type, fn, opts) {
      tracked.push({ op: "remove", target: this, type, fn, opts });
      const list = this._listeners.get(type) ?? [];
      this._listeners.set(type, list.filter((entry) => entry.fn !== fn));
    }
    dispatchEvent(event) {
      const ev = {
        target: this,
        preventDefault() {},
        stopPropagation() {},
        ...event,
      };
      let cursor = this;
      while (cursor) {
        for (const entry of [...(cursor._listeners.get(ev.type) ?? [])]) {
          entry.fn(ev);
        }
        if (ev.bubbles === false) break;
        cursor = cursor.parentNode;
      }
      if (ev.bubbles !== false) {
        for (const entry of [...(doc._listeners.get(ev.type) ?? [])]) {
          entry.fn(ev);
        }
      }
    }
  }

  const body = new Node("body");
  const doc = {
    body,
    documentElement: new Node("html"),
    _listeners: new Map(),
    get activeElement() { return activeElement; },
    createElement: (tag) => new Node(tag),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(type, fn, opts) {
      tracked.push({ op: "add", target: doc, type, fn, opts });
      const list = this._listeners.get(type) ?? [];
      list.push({ fn, opts });
      this._listeners.set(type, list);
    },
    removeEventListener(type, fn, opts) {
      tracked.push({ op: "remove", target: doc, type, fn, opts });
      const list = this._listeners.get(type) ?? [];
      this._listeners.set(type, list.filter((entry) => entry.fn !== fn));
    },
  };

  function liveListenerCount(targetFilter = null) {
    let count = 0;
    const countNode = (node) => {
      if (!targetFilter || targetFilter === node) {
        for (const list of node._listeners.values()) count += list.length;
      }
      for (const child of node.children ?? []) countNode(child);
    };
    if (!targetFilter || targetFilter === doc) {
      for (const list of doc._listeners.values()) count += list.length;
    }
    countNode(body);
    return count;
  }

  return { doc, body, tracked, liveListenerCount };
}
