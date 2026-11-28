'use strict';
// Drop keeps everything as small JSON files in its own folder (userData). Nothing leaves the Mac or PC, unless the
// person signs in with Google to sync (src/google.js), which copies it to their own Google Drive app folder.
// Writes are batched and atomic (write to a temp file, then rename), so a crash never leaves half a file.
const fs = require('fs');
const path = require('path');

let DIR = null;
const all = new Map();
const listeners = new Set(); // sync (src/google.js) hears about every change
function setDir(d) { DIR = d; try { fs.mkdirSync(d, { recursive: true }); } catch {} }

class Doc {
  constructor(name, init) {
    this.name = name;
    this.file = path.join(DIR, name + '.json');
    this.init = init;
    this.timer = null;
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.data = clone(init); }
    if (Array.isArray(init) !== Array.isArray(this.data) || typeof this.data !== 'object' || this.data === null) this.data = clone(init);
    if (!Array.isArray(init)) this.data = { ...clone(init), ...this.data };
  }
  get() { return this.data; }
  set(v) { this.data = v; this.save(); return v; }
  patch(p) { Object.assign(this.data, p); this.save(); return this.data; }
  save() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 250); for (const fn of listeners) { try { fn(this.name); } catch {} } }
  flush() {
    clearTimeout(this.timer); this.timer = null;
    try { const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(this.data)); fs.renameSync(tmp, this.file); } catch {}
  }
  reset() { this.data = clone(this.init); this.save(); }
}
const clone = (v) => JSON.parse(JSON.stringify(v));
function doc(name, init) { if (!all.has(name)) all.set(name, new Doc(name, init)); return all.get(name); }
function flushAll() { for (const d of all.values()) if (d.timer) d.flush(); }

function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

module.exports = { setDir, doc, flushAll, onChange };
