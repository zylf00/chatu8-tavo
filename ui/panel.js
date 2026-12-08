"use strict";
(() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __commonJS = (cb, mod) => function __require() {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  };

  // src/preset-keys.cjs
  var require_preset_keys = __commonJS({
    "src/preset-keys.cjs"(exports, module) {
      "use strict";
      var PRESET_EXCLUDED = /* @__PURE__ */ new Set([
        "enabled",
        "autoGenerate",
        "autoIllustrate",
        "autoIllustrateMode",
        "autoInstruction",
        "autoIllustrateStyle",
        "promptSource",
        "startTag",
        "endTag",
        "maxImages",
        "worldbookName",
        "worldbookContent",
        "worldbookDepth",
        "worldbookAutoLink",
        "plannerMode",
        "plannerUrl",
        "plannerKey",
        "plannerModel",
        "plannerTimeout",
        "floatEnabled",
        "floatHeight",
        "floatTop",
        "floatFit",
        "floatReserve",
        "presets",
        "activePreset"
      ]);
      var SECRET_KEY_RE = /key|token|auth|password|secret|presets/i;
      function isPresetKey(key) {
        return typeof key === "string" && !PRESET_EXCLUDED.has(key) && !SECRET_KEY_RE.test(key);
      }
      module.exports = { PRESET_EXCLUDED, SECRET_KEY_RE, isPresetKey };
    }
  });

  // src/ui.cjs
  var require_ui = __commonJS({
    "src/ui.cjs"(exports, module) {
      var TABS = ["editor", "artist", "gallery", "presets", "settings"];
      var POSITION_KEY = "ui.launcher";
      var REFS_KEY = "ui.refs";
      var ACTIVE_REFS_KEY = "chatu8.refsActive";
      var REFS_DEBOUNCE_MS = 300;
      var REFS_DEFAULT_STRENGTH = 1;
      var REFS_DEFAULT_INFO = 1;
      var { isPresetKey } = require_preset_keys();
      var DRAG_THRESHOLD = 6;
      var LONG_PRESS_MS = 700;
      var CLICK_SUPPRESS_MS = 350;
      function mountUI(tavo2) {
        if (!tavo2 || !tavo2.plugin || !tavo2.plugin.i18n) throw new Error("chatu8_ui_tavo_missing");
        const doc = document;
        const root = doc.getElementById("chatu8-tavo-root");
        if (!root) throw new Error("chatu8_ui_missing");
        if (root.__chatu8Handle && typeof root.__chatu8Handle.destroy === "function") {
          try {
            root.__chatu8Handle.destroy();
          } catch (err) {
          }
        }
        const panel = root.querySelector("#chatu8-tavo-panel");
        if (!panel) throw new Error("chatu8_ui_missing_panel");
        const plugin = tavo2.plugin;
        const i18n = plugin.i18n;
        const uiApi = tavo2.ui || null;
        const utilsApi = tavo2.utils || null;
        const off = [];
        const timers = /* @__PURE__ */ new Set();
        const pending = /* @__PURE__ */ new Map();
        let destroyed = false;
        let serial = 0;
        let inflight = 0;
        let externalBusy = false;
        let activeRequestId = null;
        let activeAction = null;
        let suppressClickUntil = 0;
        let referencePath = "";
        let notice = { key: "ui.ready", values: void 0, text: "" };
        let refsTimer = null;
        let refsBusy = false;
        let pollTimer = null;
        let pollSeen = null;
        let pollStarted = false;
        let floatTimer = null;
        let floatCleanup = null;
        const state = {
          tab: "editor",
          gallery: null,
          gallerySeq: 0,
          galleryStats: null,
          presets: null,
          presetsSeq: 0,
          activePreset: null,
          artist: null,
          refs: null,
          worldbook: null,
          worldbookSeq: 0,
          refsSeq: 0,
          refsSelected: /* @__PURE__ */ new Set(),
          refsStrength: REFS_DEFAULT_STRENGTH,
          refsInfo: REFS_DEFAULT_INFO
        };
        const q = (selector) => root.querySelector(selector);
        const all = (selector) => Array.prototype.slice.call(root.querySelectorAll(selector));
        function tr(key, values) {
          try {
            const text = i18n.t(key, values);
            return typeof text === "string" ? text : String(key);
          } catch (err) {
            return String(key);
          }
        }
        function setTimer(fn, ms) {
          const id = setTimeout(() => {
            timers.delete(id);
            if (!destroyed) fn();
          }, ms);
          timers.add(id);
          return id;
        }
        function clearTimer(id) {
          if (id === null || id === void 0) return;
          clearTimeout(id);
          timers.delete(id);
        }
        function renderNotice() {
          const el = q('[data-role="notice"]');
          if (!el) return;
          el.textContent = notice.text ? notice.text : tr(notice.key, notice.values);
        }
        function notify(key, values) {
          notice = { key, values, text: "" };
          renderNotice();
        }
        function notifyError(err) {
          const code = String(err && err.code || "");
          if (code === "cancelled" || code === "CANCELLED") {
            notify("ui.cancelled");
            return;
          }
          if (code === "timeout" || code === "TIMEOUT") {
            notify("ui.error.timeout");
            return;
          }
          const message = err && typeof err.message === "string" ? err.message : "";
          if (message) {
            notice = { key: "ui.error.generic", values: void 0, text: message };
            renderNotice();
            return;
          }
          notify("ui.error.generic");
        }
        function localize() {
          if (destroyed) return;
          for (const node of all("[data-i18n]")) node.textContent = tr(node.getAttribute("data-i18n"));
          for (const node of all("[data-i18n-placeholder]")) {
            node.setAttribute("placeholder", tr(node.getAttribute("data-i18n-placeholder")));
          }
          for (const node of all("[data-i18n-label]")) {
            node.setAttribute("aria-label", tr(node.getAttribute("data-i18n-label")));
          }
          for (const node of all("[data-i18n-title]")) {
            node.setAttribute("title", tr(node.getAttribute("data-i18n-title")));
          }
          renderNotice();
          renderReference();
          renderRefs();
          syncRefsControls();
          renderRefsSummary();
          renderGallery();
          renderGalleryStats();
          renderPresets();
          renderConfig();
        }
        function nextRequestId() {
          serial += 1;
          return "chatu8-ui-" + Date.now().toString(36) + "-" + serial.toString(36);
        }
        function request(action, payload, timeoutMs, forcedId) {
          const requestId = forcedId || nextRequestId();
          return new Promise((resolve, reject) => {
            const entry = { resolve, reject, timer: null, action };
            pending.set(requestId, entry);
            if (timeoutMs) {
              entry.timer = setTimer(() => {
                if (!pending.has(requestId)) return;
                pending.delete(requestId);
                reject({ code: "timeout" });
              }, timeoutMs);
            }
            try {
              const maybe = plugin.emit("chatu8-command", { requestId, action, payload: payload || {} });
              if (maybe && typeof maybe.then === "function") {
                maybe.catch((err) => {
                  const current = pending.get(requestId);
                  if (!current) return;
                  pending.delete(requestId);
                  if (current.timer) clearTimer(current.timer);
                  reject(err || { code: "emit_failed" });
                });
              }
            } catch (err) {
              pending.delete(requestId);
              if (entry.timer) clearTimer(entry.timer);
              reject(err || { code: "emit_failed" });
            }
          });
        }
        function send(action, payload) {
          return request(action, payload, 3e4).catch(() => {
          });
        }
        function onResult(data) {
          if (destroyed || !data) return;
          const entry = pending.get(data.requestId);
          if (!entry) return;
          pending.delete(data.requestId);
          if (entry.timer) clearTimer(entry.timer);
          if (data.ok) entry.resolve(data.result === void 0 ? {} : data.result);
          else entry.reject(data.error && typeof data.error === "object" ? data.error : { code: "unknown" });
        }
        function onStatus(data) {
          if (destroyed || !data) return;
          externalBusy = !!data.busy;
          syncLock();
          const phase = typeof data.phase === "string" ? data.phase : "";
          if (externalBusy) {
            if (phase === "plan" || phase === "planning") notify("ui.planning");
            else notify("ui.generating");
          } else if (notice.key === "ui.planning" || notice.key === "ui.generating") {
            notify("ui.ready");
          }
        }
        function locked() {
          return inflight > 0 || externalBusy;
        }
        function syncLock() {
          const isLocked = locked();
          panel.setAttribute("aria-busy", String(isLocked));
          for (const node of all("[data-lock]")) node.disabled = isLocked;
        }
        async function operate(action, payload) {
          if (destroyed || locked()) return;
          inflight += 1;
          syncLock();
          notify(action === "plan" ? "ui.planning" : "ui.generating");
          const requestId = nextRequestId();
          activeRequestId = requestId;
          activeAction = action;
          try {
            const result = await request(action, payload, 35 * 60 * 1e3, requestId);
            if (destroyed) return;
            if (action === "plan") {
              if (result && typeof result.prompt === "string") {
                const promptEl = q("#chatu8-tavo-prompt");
                if (promptEl) promptEl.value = result.prompt;
                const negativeEl = q("#chatu8-tavo-negative");
                if (negativeEl && !negativeEl.value && typeof result.negativePrompt === "string") {
                  negativeEl.value = result.negativePrompt;
                }
              }
              notify("ui.planReady");
            } else {
              notify("ui.completed");
              if (result && (result.id || result.path)) refreshGallery(true);
            }
          } catch (err) {
            if (!destroyed) notifyError(err);
          } finally {
            inflight = Math.max(0, inflight - 1);
            if (activeRequestId === requestId) {
              activeRequestId = null;
              activeAction = null;
            }
            if (!destroyed) syncLock();
          }
        }
        function planAction() {
          if (destroyed || locked()) return;
          const contextEl = q("#chatu8-tavo-context");
          operate("plan", { text: contextEl ? contextEl.value : "" });
        }
        function generateAction() {
          if (destroyed || locked()) return;
          const promptEl = q("#chatu8-tavo-prompt");
          const prompt = promptEl ? promptEl.value.trim() : "";
          if (!prompt) {
            notify("ui.error.prompt");
            if (promptEl && typeof promptEl.focus === "function") {
              try {
                promptEl.focus();
              } catch (err) {
              }
            }
            return;
          }
          const negativeEl = q("#chatu8-tavo-negative");
          const payload = {
            prompt,
            negativePrompt: negativeEl ? negativeEl.value : "",
            kind: "image"
          };
          if (referencePath) payload.referencePath = referencePath;
          operate("generate", payload);
        }
        function referenceLabel() {
          if (!referencePath) return tr("ui.reference.none");
          const parts = referencePath.split("/");
          return parts[parts.length - 1] || referencePath;
        }
        function renderReference() {
          const label = q('[data-role="reference"]');
          if (label) {
            label.textContent = referenceLabel();
            label.setAttribute("title", referencePath || "");
          }
          const clear = q('[data-action="reference-clear"]');
          if (clear) clear.hidden = !referencePath;
          const pick = q('[data-action="reference-import"]');
          if (pick) pick.setAttribute("aria-pressed", referencePath ? "true" : "false");
        }
        async function importReference() {
          if (destroyed) return;
          if (!tavo2.file || typeof tavo2.file.import !== "function") {
            notify("ui.reference.unavailable");
            return;
          }
          try {
            const picked = await tavo2.file.import({ extensions: ["png", "jpg", "jpeg", "webp"] });
            if (destroyed) return;
            const file = Array.isArray(picked) ? picked[0] : picked;
            const path = file && (file.path || file.name);
            if (!path) return;
            referencePath = String(path);
            renderReference();
          } catch (err) {
            if (!destroyed) notifyError(err);
          }
        }
        function clearReference() {
          referencePath = "";
          renderReference();
        }
        function cancelActive() {
          if (destroyed) return;
          const requestId = activeRequestId;
          if (!requestId) return;
          const action = activeAction;
          const entry = pending.get(requestId);
          pending.delete(requestId);
          if (entry) {
            if (entry.timer) clearTimer(entry.timer);
            try {
              entry.reject({ code: "cancelled" });
            } catch (err) {
            }
          }
          activeRequestId = null;
          activeAction = null;
          if (action !== "plan") send("cancel", { requestId });
          notify("ui.cancelled");
        }
        function refItemId(item) {
          if (!item || item.id === void 0 || item.id === null) return "";
          return String(item.id);
        }
        function clamp01(value) {
          const num = Number(value);
          if (!isFinite(num)) return 0;
          if (num <= 0) return 0;
          if (num >= 1) return 1;
          return Math.round(num * 100) / 100;
        }
        function formatSlider(value) {
          return String(Math.round(value * 100) / 100);
        }
        function selectedRefIds() {
          const ids = [];
          if (Array.isArray(state.refs)) {
            for (const item of state.refs) {
              const id = refItemId(item);
              if (id && state.refsSelected.has(id)) ids.push(id);
            }
            return ids;
          }
          for (const id of state.refsSelected) ids.push(id);
          return ids;
        }
        function syncRefsControls() {
          const strengthEl = q('[data-role="refs-strength"]');
          if (strengthEl) strengthEl.value = formatSlider(state.refsStrength);
          const strengthOut = q('[data-role="refs-strength-value"]');
          if (strengthOut) strengthOut.textContent = formatSlider(state.refsStrength);
          const infoEl = q('[data-role="refs-info"]');
          if (infoEl) infoEl.value = formatSlider(state.refsInfo);
          const infoOut = q('[data-role="refs-info-value"]');
          if (infoOut) infoOut.textContent = formatSlider(state.refsInfo);
        }
        function renderRefsSummary() {
          const el = q('[data-role="refs-summary"]');
          if (!el) return;
          const count = selectedRefIds().length;
          el.textContent = count > 0 ? tr("ui.refs.summary", { count }) : tr("ui.refs.summary.none");
          el.setAttribute("data-count", String(count));
        }
        function refCard(item) {
          const card = doc.createElement("figure");
          card.className = "chatu8-tavo-card chatu8-tavo-ref-card";
          const id = refItemId(item);
          if (id) card.setAttribute("data-id", id);
          const thumb = doc.createElement("div");
          thumb.className = "chatu8-tavo-thumb";
          const img = doc.createElement("img");
          img.setAttribute("src", item && typeof item.path === "string" ? item.path : "");
          img.setAttribute("alt", item && typeof item.name === "string" && item.name ? item.name : tr("ui.refs.title"));
          img.setAttribute("loading", "lazy");
          img.setAttribute("decoding", "async");
          thumb.appendChild(img);
          card.appendChild(thumb);
          const body = doc.createElement("div");
          body.className = "chatu8-tavo-ref-body";
          const toggle = doc.createElement("label");
          toggle.className = "chatu8-tavo-ref-toggle";
          const box = doc.createElement("input");
          box.type = "checkbox";
          box.setAttribute("data-role", "ref-toggle");
          if (id) box.setAttribute("data-id", id);
          box.checked = !!id && state.refsSelected.has(id);
          toggle.appendChild(box);
          const toggleText = doc.createElement("span");
          toggleText.textContent = tr("ui.refs.toggle");
          toggle.appendChild(toggleText);
          body.appendChild(toggle);
          const name = doc.createElement("div");
          name.className = "chatu8-tavo-ref-name";
          const label = item && typeof item.name === "string" && item.name ? item.name : item && typeof item.path === "string" ? item.path : "";
          name.textContent = label || tr("ui.gallery.untitled");
          name.setAttribute("title", label || "");
          body.appendChild(name);
          const kindWrap = doc.createElement("label");
          kindWrap.className = "chatu8-tavo-ref-kind";
          const kindLabel = doc.createElement("span");
          kindLabel.textContent = tr("ui.refs.kind");
          kindWrap.appendChild(kindLabel);
          const kindSelect = doc.createElement("select");
          kindSelect.setAttribute("data-role", "ref-kind");
          if (id) kindSelect.setAttribute("data-id", id);
          for (const value of ["vibe", "character", "character_style", "style", "costume"]) {
            const option = doc.createElement("option");
            option.value = value;
            option.textContent = tr("ui.refs.kind." + value);
            if ((item.kind || "vibe") === value) option.selected = true;
            kindSelect.appendChild(option);
          }
          kindWrap.appendChild(kindSelect);
          body.appendChild(kindWrap);
          const del = doc.createElement("button");
          del.type = "button";
          del.className = "chatu8-tavo-danger";
          del.setAttribute("data-action", "ref-delete");
          if (id) del.setAttribute("data-id", id);
          del.textContent = tr("ui.refs.delete");
          body.appendChild(del);
          card.appendChild(body);
          return card;
        }
        function renderRefs() {
          const host = q('[data-role="refs"]');
          if (!host) return;
          host.textContent = "";
          if (state.refs === null) {
            host.appendChild(hintNode(tr("ui.refs.loading")));
            renderRefsSummary();
            return;
          }
          if (!state.refs.length) {
            host.appendChild(hintNode(tr("ui.refs.empty")));
            renderRefsSummary();
            return;
          }
          const grid = doc.createElement("div");
          grid.className = "chatu8-tavo-grid chatu8-tavo-ref-grid";
          for (const item of state.refs) grid.appendChild(refCard(item));
          host.appendChild(grid);
          renderRefsSummary();
        }
        function saveRefsState(value) {
          if (!tavo2.variable || typeof tavo2.variable.set !== "function") return;
          try {
            const maybe = tavo2.variable.set(REFS_KEY, value);
            if (maybe && typeof maybe.catch === "function") maybe.catch(() => {
            });
          } catch (err) {
          }
        }
        function syncRefs() {
          if (destroyed) return;
          const payload = { ids: selectedRefIds(), strength: state.refsStrength, info: state.refsInfo };
          saveRefsState(payload);
          send("setRefs", payload);
        }
        function scheduleRefsSync() {
          renderRefsSummary();
          if (refsTimer) {
            clearTimer(refsTimer);
            refsTimer = null;
          }
          refsTimer = setTimer(() => {
            refsTimer = null;
            syncRefs();
          }, REFS_DEBOUNCE_MS);
        }
        function applyRefItems(items) {
          state.refs = Array.isArray(items) ? items : [];
          const available = /* @__PURE__ */ new Set();
          for (const item of state.refs) {
            const id = refItemId(item);
            if (id) available.add(id);
          }
          let changed = false;
          for (const id of Array.from(state.refsSelected)) {
            if (!available.has(id)) {
              state.refsSelected.delete(id);
              changed = true;
            }
          }
          renderRefs();
          if (changed) scheduleRefsSync();
        }
        function refreshRefs() {
          if (destroyed) return;
          state.refsSeq += 1;
          const seq = state.refsSeq;
          if (state.refs === null) renderRefs();
          request("refs", {}, 3e4).then((result) => {
            if (destroyed || seq !== state.refsSeq) return;
            applyRefItems(result && result.items);
          }).catch((err) => {
            if (destroyed || seq !== state.refsSeq) return;
            if (state.refs === null) {
              state.refs = [];
              renderRefs();
            }
            notifyError(err);
          });
        }
        function syncRefsBusy() {
          const button = q('[data-action="refs-import"]');
          if (button) button.disabled = refsBusy;
          const refresh = q('[data-action="refs-refresh"]');
          if (refresh) refresh.disabled = refsBusy;
        }
        function importRefs() {
          if (destroyed || refsBusy) return;
          refsBusy = true;
          syncRefsBusy();
          notify("ui.refs.importing");
          request("importRef", {}, 12e4).then((result) => {
            if (destroyed) return;
            refsBusy = false;
            syncRefsBusy();
            applyRefItems(result && result.items);
            notify("ui.refs.imported");
          }).catch((err) => {
            if (destroyed) return;
            refsBusy = false;
            syncRefsBusy();
            notifyError(err);
          });
        }
        function deleteRef(id) {
          if (destroyed || !id) return;
          confirmAction(tr("ui.refs.confirmDelete")).then((ok) => {
            if (!ok || destroyed) return;
            return request("deleteRef", { id }, 6e4).then((result) => {
              if (destroyed) return;
              applyRefItems(result && result.items);
              notify("ui.refs.deleted");
            });
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function applyRefsState(value) {
          let stored = value;
          if (typeof stored === "string") {
            try {
              stored = JSON.parse(stored);
            } catch (err) {
              return;
            }
          }
          if (!stored || typeof stored !== "object") return;
          let touched = false;
          if (Array.isArray(stored.ids)) {
            const next = /* @__PURE__ */ new Set();
            for (const id of stored.ids) {
              if (id === void 0 || id === null) continue;
              const text = String(id);
              if (text) next.add(text);
            }
            state.refsSelected = next;
            touched = true;
          }
          if (stored.strength !== void 0 && stored.strength !== null && isFinite(Number(stored.strength))) {
            state.refsStrength = clamp01(stored.strength);
            touched = true;
          }
          if (stored.info !== void 0 && stored.info !== null && isFinite(Number(stored.info))) {
            state.refsInfo = clamp01(stored.info);
            touched = true;
          }
          syncRefsControls();
          renderRefs();
          if (touched) scheduleRefsSync();
        }
        function restoreRefs() {
          if (!tavo2.variable || typeof tavo2.variable.get !== "function") return;
          try {
            const maybe = tavo2.variable.get(REFS_KEY);
            if (maybe && typeof maybe.then === "function") {
              maybe.then((value) => {
                if (destroyed) return;
                if (value === null || value === void 0) restoreActiveRefs();
                else applyRefsState(value);
              }).catch(() => {
                if (!destroyed) restoreActiveRefs();
              });
            } else if (maybe === null || maybe === void 0) {
              restoreActiveRefs();
            } else {
              applyRefsState(maybe);
            }
          } catch (err) {
          }
        }
        function restoreActiveRefs() {
          try {
            const maybe = tavo2.variable.get(ACTIVE_REFS_KEY);
            if (maybe && typeof maybe.then === "function") {
              maybe.then((value) => {
                if (!destroyed) applyRefsState(value);
              }).catch(() => {
              });
            } else {
              applyRefsState(maybe);
            }
          } catch (err) {
          }
        }
        function isVideoItem(item) {
          if (!item) return false;
          if (typeof item.mimeType === "string" && /^video\//i.test(item.mimeType)) return true;
          if (typeof item.path === "string" && /\.(mp4|webm)([?#]|$)/i.test(item.path)) return true;
          return false;
        }
        function hintNode(text) {
          const el = doc.createElement("p");
          el.className = "chatu8-tavo-empty";
          el.textContent = text;
          return el;
        }
        function refreshGallery(silent) {
          if (destroyed) return;
          state.gallerySeq += 1;
          const seq = state.gallerySeq;
          if (state.gallery === null) renderGallery();
          refreshGalleryStats(seq);
          request("gallery", {}, 3e4).then((result) => {
            if (destroyed || seq !== state.gallerySeq) return;
            state.gallery = Array.isArray(result && result.items) ? result.items : [];
            renderGallery();
          }).catch((err) => {
            if (destroyed || seq !== state.gallerySeq) return;
            if (state.gallery === null) state.gallery = [];
            renderGallery();
            if (!silent) notifyError(err);
          });
        }
        function refreshGalleryStats(seq) {
          if (destroyed) return;
          request("galleryStats", {}, 3e4).then((result) => {
            if (destroyed) return;
            if (seq !== void 0 && seq !== state.gallerySeq) return;
            const count = result && typeof result.count === "number" ? result.count : void 0;
            const bytes = result && typeof result.bytes === "number" ? result.bytes : void 0;
            state.galleryStats = { count, bytes };
            renderGalleryStats();
          }).catch(() => {
          });
        }
        function renderGalleryStats() {
          const el = q('[data-role="gallery-stats"]');
          if (!el) return;
          const stats = state.galleryStats;
          const items = Array.isArray(state.gallery) ? state.gallery : null;
          const count = stats && typeof stats.count === "number" ? stats.count : items ? items.length : null;
          if (count === null || count === 0) {
            el.textContent = "";
            return;
          }
          if (stats && typeof stats.bytes === "number") {
            const size = (stats.bytes / 1048576).toFixed(1);
            el.textContent = tr("ui.gallery.stats", { count, size });
          } else {
            el.textContent = tr("ui.gallery.statsCount", { count });
          }
        }
        function syncGalleryControls() {
          const button = q('[data-action="gallery-clear"]');
          if (!button) return;
          const empty = state.gallery === null ? true : state.gallery.length === 0;
          button.hidden = empty;
          button.disabled = empty;
        }
        function clearGallery() {
          if (destroyed) return;
          confirmAction(tr("ui.gallery.confirmClear")).then((ok) => {
            if (!ok || destroyed) return;
            return request("clearGallery", {}, 12e4).then(() => {
              if (destroyed) return;
              notify("ui.gallery.cleared");
              refreshGallery(true);
            });
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function renderGallery() {
          const host = q('[data-role="gallery"]');
          if (!host) return;
          syncGalleryControls();
          host.textContent = "";
          if (state.gallery === null) {
            host.appendChild(hintNode(tr("ui.gallery.loading")));
            return;
          }
          if (!state.gallery.length) {
            host.appendChild(hintNode(tr("ui.gallery.empty")));
            return;
          }
          const grid = doc.createElement("div");
          grid.className = "chatu8-tavo-grid";
          for (const item of state.gallery) grid.appendChild(galleryCard(item));
          host.appendChild(grid);
        }
        function galleryCard(item) {
          const card = doc.createElement("figure");
          card.className = "chatu8-tavo-card";
          const id = item && item.id !== void 0 && item.id !== null ? String(item.id) : "";
          const thumb = doc.createElement("button");
          thumb.type = "button";
          thumb.className = "chatu8-tavo-thumb";
          thumb.setAttribute("data-action", "gallery-preview");
          if (id) thumb.setAttribute("data-id", id);
          thumb.setAttribute("aria-label", tr("ui.gallery.preview"));
          const media = doc.createElement(isVideoItem(item) ? "video" : "img");
          media.setAttribute("src", item && typeof item.path === "string" ? item.path : "");
          if (media.tagName === "VIDEO") {
            media.setAttribute("muted", "");
            media.setAttribute("playsinline", "");
            media.setAttribute("preload", "metadata");
          } else {
            media.setAttribute("loading", "lazy");
            media.setAttribute("decoding", "async");
            media.setAttribute("alt", item && item.prompt ? String(item.prompt).slice(0, 120) : tr("ui.gallery.preview"));
          }
          thumb.appendChild(media);
          card.appendChild(thumb);
          if (media.tagName === "VIDEO") {
            const badge = doc.createElement("span");
            badge.className = "chatu8-tavo-badge";
            badge.textContent = tr("ui.gallery.video");
            card.appendChild(badge);
          }
          const caption = doc.createElement("figcaption");
          const promptText = item && typeof item.prompt === "string" && item.prompt.trim() ? item.prompt.trim() : tr("ui.gallery.untitled");
          caption.textContent = promptText;
          caption.setAttribute("title", promptText);
          card.appendChild(caption);
          const actions = doc.createElement("div");
          actions.className = "chatu8-tavo-card-actions";
          actions.appendChild(cardButton("gallery-redraw", "ui.gallery.redraw", id));
          actions.appendChild(cardButton("gallery-export", "ui.gallery.export", id));
          const del = cardButton("gallery-delete", "ui.gallery.delete", id);
          del.classList.add("chatu8-tavo-danger");
          actions.appendChild(del);
          card.appendChild(actions);
          return card;
        }
        function cardButton(action, labelKey, id) {
          const button = doc.createElement("button");
          button.type = "button";
          button.setAttribute("data-action", action);
          if (id) button.setAttribute("data-id", id);
          button.textContent = tr(labelKey);
          return button;
        }
        function findGalleryItem(id) {
          if (!Array.isArray(state.gallery)) return null;
          for (const item of state.gallery) {
            if (item && item.id !== void 0 && item.id !== null && String(item.id) === String(id)) return item;
          }
          return null;
        }
        function redrawItem(id) {
          const item = findGalleryItem(id);
          if (!item) return;
          const prompt = typeof item.prompt === "string" ? item.prompt.trim() : "";
          if (!prompt) {
            notify("ui.error.prompt");
            return;
          }
          operate("generate", { prompt, negativePrompt: "", kind: isVideoItem(item) ? "video" : "image" });
        }
        function exportItem(id) {
          if (!id) return;
          request("export", { id }, 12e4).then(() => {
            if (!destroyed) notify("ui.gallery.exported");
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function deleteItem(id) {
          if (!id) return;
          confirmAction(tr("ui.gallery.confirmDelete")).then((ok) => {
            if (!ok || destroyed) return;
            return request("delete", { id }, 6e4).then(() => {
              if (destroyed) return;
              notify("ui.gallery.deleted");
              refreshGallery(true);
            });
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function normalizeConfirmation(value) {
          if (value === true) return true;
          if (!value) return false;
          if (typeof value === "object") {
            if (typeof value.confirmed === "boolean") return value.confirmed;
            if (typeof value.ok === "boolean") return value.ok;
            if (typeof value.accepted === "boolean") return value.accepted;
            if (typeof value.status === "string") {
              const status = value.status.toLowerCase();
              if (status === "answered") {
                const answer = typeof value.answer === "string" ? value.answer.trim().toLowerCase() : "";
                if (answer && /^(no|n|cancel|cancelled|false|0)$/.test(answer)) return false;
                return true;
              }
              return ["ok", "confirmed", "confirm", "yes", "accept", "accepted"].indexOf(status) >= 0;
            }
            return false;
          }
          if (typeof value === "string") {
            return ["ok", "confirmed", "confirm", "yes", "accept", "accepted"].indexOf(value.toLowerCase()) >= 0;
          }
          return false;
        }
        function confirmAction(message) {
          if (utilsApi && typeof utilsApi.ask === "function") {
            let result;
            try {
              result = utilsApi.ask({
                question: message,
                options: [
                  { value: "confirm", label: tr("ui.confirm.yes") },
                  { value: "cancel", label: tr("ui.confirm.no") }
                ],
                allowOther: false
              });
            } catch (err) {
              try {
                result = utilsApi.ask(message);
              } catch (inner) {
                return Promise.resolve(false);
              }
            }
            try {
              if (result && typeof result.then === "function") {
                return result.then(normalizeConfirmation, () => false);
              }
              return Promise.resolve(normalizeConfirmation(result));
            } catch (err) {
              return Promise.resolve(false);
            }
          }
          if (typeof window !== "undefined" && window && typeof window.confirm === "function") {
            try {
              return Promise.resolve(!!window.confirm(message));
            } catch (err) {
              return Promise.resolve(false);
            }
          }
          notify("ui.confirm.unavailable");
          return Promise.resolve(false);
        }
        function refreshPresets() {
          if (destroyed) return;
          state.presetsSeq += 1;
          const seq = state.presetsSeq;
          request("presets", {}, 3e4).then((result) => {
            if (destroyed || seq !== state.presetsSeq) return;
            state.presets = Array.isArray(result) ? result : Array.isArray(result && result.items) ? result.items : [];
            state.activePreset = !Array.isArray(result) && result && result.active ? result.active : null;
            renderPresets();
            if (state.tab === "settings") renderConfig();
          }).catch((err) => {
            if (destroyed || seq !== state.presetsSeq) return;
            if (state.presets === null) state.presets = [];
            renderPresets();
            notifyError(err);
          });
        }
        function renderPresets() {
          const host = q('[data-role="presets"]');
          if (!host) return;
          host.textContent = "";
          if (state.presets === null) {
            host.appendChild(hintNode(tr("ui.presets.loading")));
            return;
          }
          if (!state.presets.length) {
            host.appendChild(hintNode(tr("ui.presets.empty")));
            return;
          }
          for (const preset of state.presets) {
            if (!preset) continue;
            const name = typeof preset.name === "string" ? preset.name : String(preset.name || "");
            if (!name) continue;
            host.appendChild(presetRow(name, preset));
          }
        }
        function presetRow(name, preset) {
          const row = doc.createElement("div");
          row.className = "chatu8-tavo-preset";
          const info = doc.createElement("div");
          info.className = "chatu8-tavo-preset-info";
          const title = doc.createElement("div");
          title.className = "chatu8-tavo-preset-name";
          title.textContent = name;
          info.appendChild(title);
          const parts = [];
          if (preset && typeof preset.prefix === "string" && preset.prefix.trim()) parts.push(preset.prefix.trim());
          if (preset && typeof preset.suffix === "string" && preset.suffix.trim()) parts.push(preset.suffix.trim());
          if (preset && typeof preset.negative === "string" && preset.negative.trim()) parts.push(preset.negative.trim());
          if (parts.length) {
            const detail = doc.createElement("div");
            detail.className = "chatu8-tavo-preset-detail";
            detail.textContent = parts.join(" \xB7 ");
            info.appendChild(detail);
          }
          const paramBits = presetParamBits(preset);
          if (paramBits) {
            const params = doc.createElement("div");
            params.className = "chatu8-tavo-preset-params";
            params.textContent = tr("ui.presets.params") + " \xB7 " + paramBits;
            info.appendChild(params);
          }
          row.appendChild(info);
          const actions = doc.createElement("div");
          actions.className = "chatu8-tavo-preset-actions";
          actions.appendChild(namedButton("preset-apply", "ui.presets.apply", name));
          const del = namedButton("preset-delete", "ui.presets.delete", name);
          del.classList.add("chatu8-tavo-danger");
          actions.appendChild(del);
          row.appendChild(actions);
          return row;
        }
        function namedButton(action, labelKey, name) {
          const button = doc.createElement("button");
          button.type = "button";
          button.setAttribute("data-action", action);
          button.setAttribute("data-name", name);
          button.textContent = tr(labelKey);
          return button;
        }
        function presetParamBits(preset) {
          const params = preset && preset.params;
          if (!params || typeof params !== "object" || Array.isArray(params)) return "";
          const bits = [];
          if (params.mode !== void 0 && params.mode !== null && params.mode !== "") bits.push(String(params.mode));
          let size = "";
          if (params.size !== void 0 && params.size !== null && params.size !== "") {
            size = String(params.size);
          } else if (typeof params.width === "number" && typeof params.height === "number") {
            size = params.width + "\xD7" + params.height;
          }
          if (size) bits.push(size);
          return bits.join(" \xB7 ");
        }
        function snapshotParams() {
          const cfg = plugin.config;
          let source = null;
          try {
            if (cfg && typeof cfg.all === "function") {
              const value = cfg.all();
              if (value && typeof value === "object" && !Array.isArray(value)) source = value;
            }
          } catch (err) {
            source = null;
          }
          if (!source) return {};
          const params = {};
          for (const key of Object.keys(source)) {
            if (!isPresetKey(key)) continue;
            params[key] = cloneValue(source[key]);
          }
          return params;
        }
        function cloneValue(value) {
          if (value === null || typeof value !== "object") return value;
          try {
            return JSON.parse(JSON.stringify(value));
          } catch (err) {
            return value;
          }
        }
        function savePreset() {
          if (destroyed) return;
          const nameEl = q("#chatu8-tavo-preset-name");
          const name = nameEl ? nameEl.value.trim() : "";
          if (!name) {
            notify("ui.presets.needName");
            if (nameEl && typeof nameEl.focus === "function") {
              try {
                nameEl.focus();
              } catch (err) {
              }
            }
            return;
          }
          const promptEl = q("#chatu8-tavo-prompt");
          const negativeEl = q("#chatu8-tavo-negative");
          const payload = {
            name,
            prefix: promptEl ? promptEl.value : "",
            suffix: "",
            negative: negativeEl ? negativeEl.value : "",
            params: snapshotParams()
          };
          request("savePreset", payload, 3e4).then(() => {
            if (destroyed) return;
            if (nameEl) nameEl.value = "";
            notify("ui.presets.saved");
            refreshPresets();
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function applyPreset(name) {
          if (destroyed || !name) return;
          request("setPreset", { name }, 3e4).then(() => {
            if (destroyed) return;
            notify("ui.presets.applied");
            refreshPresets();
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function deletePreset(name) {
          if (destroyed || !name) return;
          confirmAction(tr("ui.presets.confirmDelete", { name })).then((ok) => {
            if (!ok || destroyed) return;
            return request("deletePreset", { name }, 3e4).then(() => {
              if (destroyed) return;
              notify("ui.presets.deleted");
              refreshPresets();
            });
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function readConfig() {
          const cfg = plugin.config;
          if (!cfg) return {};
          try {
            if (typeof cfg.all === "function") {
              const value = cfg.all();
              if (value && typeof value === "object" && !Array.isArray(value)) return value;
            }
          } catch (err) {
          }
          const out = {};
          const keys = ["mode", "backend", "provider", "width", "height", "size", "steps", "autoGenerate", "markers", "marker", "triggerMarker", "startTag", "endTag"];
          for (const key of keys) {
            if (typeof cfg.get !== "function") break;
            try {
              const value = cfg.get(key);
              if (value !== void 0 && value !== null) out[key] = value;
            } catch (err) {
            }
          }
          return out;
        }
        function formatConfigValue(value) {
          if (value === void 0 || value === null || value === "") return tr("ui.settings.unknown");
          if (typeof value === "boolean") return value ? tr("ui.settings.on") : tr("ui.settings.off");
          if (Array.isArray(value)) {
            return value.length ? value.map((item) => String(item)).join(", ") : tr("ui.settings.unknown");
          }
          if (typeof value === "object") {
            try {
              const text = JSON.stringify(value);
              return text && text.length > 200 ? text.slice(0, 197) + "\u2026" : text;
            } catch (err) {
              return tr("ui.settings.unknown");
            }
          }
          return String(value);
        }
        function configSize(cfg) {
          if (typeof cfg.size === "string" && cfg.size.trim()) return cfg.size.trim();
          if (typeof cfg.size === "number") return String(cfg.size);
          if (typeof cfg.width === "number" && typeof cfg.height === "number") return cfg.width + "\xD7" + cfg.height;
          return void 0;
        }
        function configMarkers(cfg) {
          if (cfg.markers !== void 0) return cfg.markers;
          if (cfg.marker !== void 0) return cfg.marker;
          if (cfg.triggerMarker !== void 0) return cfg.triggerMarker;
          if (typeof cfg.startTag === "string" && cfg.startTag) {
            return typeof cfg.endTag === "string" && cfg.endTag ? cfg.startTag + " \u2026 " + cfg.endTag : cfg.startTag;
          }
          return void 0;
        }
        function artistSummary(cfg) {
          const source = state.artist || {
            enabled: !!(cfg && cfg.artistEnabled),
            items: cfg && Array.isArray(cfg.artists) ? cfg.artists : []
          };
          if (!source.enabled) return tr("ui.settings.off");
          const list = Array.isArray(source.items) ? source.items : [];
          const names = list.filter((item) => item && item.enabled !== false && String(item.enabled) !== "false").map((item) => String(item.name || item.tags || "").trim()).filter(Boolean);
          return names.join(", ") || "\u2014";
        }
        function renderArtist() {
          const host = q('[data-role="artist-rows"]');
          if (!host) return;
          host.textContent = "";
          const items = state.artist && Array.isArray(state.artist.items) ? state.artist.items : [];
          if (!items.length) {
            const empty = doc.createElement("p");
            empty.className = "chatu8-tavo-hint";
            empty.textContent = tr("ui.artist.empty");
            host.appendChild(empty);
            return;
          }
          items.forEach((item, index) => {
            const row = doc.createElement("div");
            row.className = "chatu8-tavo-artist-row";
            row.setAttribute("data-role", "artist-row");
            const name = doc.createElement("input");
            name.type = "text";
            name.value = item.name || "";
            name.placeholder = tr("ui.artist.name");
            name.setAttribute("data-role", "artist-name");
            const tags = doc.createElement("input");
            tags.type = "text";
            tags.value = item.tags || "";
            tags.placeholder = tr("ui.artist.tags");
            tags.setAttribute("data-role", "artist-tags");
            const del = doc.createElement("button");
            del.type = "button";
            del.textContent = "\xD7";
            del.setAttribute("data-action", "artist-delete");
            del.setAttribute("data-index", String(index));
            del.setAttribute("aria-label", tr("ui.artist.delete"));
            row.appendChild(name);
            row.appendChild(tags);
            row.appendChild(del);
            host.appendChild(row);
          });
        }
        function loadArtist() {
          request("getArtist", {}, 3e4).then((result) => {
            if (destroyed) return;
            state.artist = result || { enabled: false, at: true, items: [] };
            const enabled = q('[data-role="artist-enabled"]');
            const at = q('[data-role="artist-at"]');
            if (enabled) enabled.checked = !!state.artist.enabled;
            if (at) at.checked = state.artist.at !== false;
            renderArtist();
            if (state.tab === "settings") renderConfig();
          }).catch(() => {
          });
        }
        function saveArtist() {
          const items = all('[data-role="artist-row"]').map((row) => {
            const name = row.querySelector('[data-role="artist-name"]');
            const tags = row.querySelector('[data-role="artist-tags"]');
            return { name: name ? name.value : "", tags: tags ? tags.value : "" };
          }).filter((item) => String(item.tags || "").trim());
          const enabled = q('[data-role="artist-enabled"]');
          const at = q('[data-role="artist-at"]');
          request("setArtist", {
            enabled: !!(enabled && enabled.checked),
            at: !(at && !at.checked),
            items
          }, 3e4).then((result) => {
            if (destroyed) return;
            state.artist = result || { enabled: false, at: true, items: [] };
            renderArtist();
            if (state.tab === "settings") renderConfig();
            notify("ui.artist.saved");
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function renderConfig() {
          const host = q('[data-role="config"]');
          if (!host) return;
          const cfg = readConfig();
          const active = state.activePreset;
          if (active && active.params && typeof active.params === "object" && !Array.isArray(active.params)) {
            for (const key of ["mode", "width", "height", "size", "steps"]) {
              if (active.params[key] !== void 0 && active.params[key] !== null) cfg[key] = active.params[key];
            }
          }
          const rows = [
            ["ui.settings.mode", cfg.mode !== void 0 ? cfg.mode : cfg.backend !== void 0 ? cfg.backend : cfg.provider],
            ["ui.settings.size", configSize(cfg)],
            ["ui.settings.steps", cfg.steps],
            ["ui.settings.autoGenerate", cfg.autoGenerate !== void 0 ? cfg.autoGenerate : cfg.auto_generate],
            ["ui.settings.artists", artistSummary(cfg)],
            ["ui.settings.markers", configMarkers(cfg)]
          ];
          host.textContent = "";
          for (const [labelKey, value] of rows) {
            const dt = doc.createElement("dt");
            dt.textContent = tr(labelKey);
            const dd = doc.createElement("dd");
            dd.textContent = formatConfigValue(value);
            host.appendChild(dt);
            host.appendChild(dd);
          }
        }
        function renderWorldbook() {
          const host = q('[data-role="worldbooks"]');
          const status = q('[data-role="worldbook-status"]');
          const data = state.worldbook;
          if (status) {
            if (!data) status.textContent = tr("ui.worldbook.loading");
            else if (!data.name) status.textContent = tr("ui.worldbook.none");
            else if (!data.found) status.textContent = tr("ui.worldbook.missing", { name: data.name });
            else status.textContent = tr(data.linked ? "ui.worldbook.status.linked" : "ui.worldbook.status.unlinked", { name: data.name, entries: data.entries });
          }
          if (!host) return;
          host.textContent = "";
          if (!data || !Array.isArray(data.items) || !data.items.length) {
            const empty = doc.createElement("p");
            empty.className = "chatu8-tavo-hint";
            empty.textContent = tr("ui.worldbook.empty");
            host.appendChild(empty);
            return;
          }
          for (const item of data.items) {
            const row = doc.createElement("div");
            row.className = "chatu8-tavo-worldbook-row";
            const name = doc.createElement("span");
            name.className = "chatu8-tavo-worldbook-name";
            name.textContent = item.name;
            const count = doc.createElement("span");
            count.className = "chatu8-tavo-worldbook-count";
            count.textContent = tr("ui.worldbook.entries", { count: item.entries || 0 });
            const pick = doc.createElement("button");
            pick.type = "button";
            const selected = data.name === item.name;
            pick.textContent = selected ? tr("ui.worldbook.selected") : tr("ui.worldbook.select");
            pick.setAttribute("data-action", "worldbook-select");
            pick.setAttribute("data-name", item.name);
            if (selected) pick.disabled = true;
            row.appendChild(name);
            row.appendChild(count);
            row.appendChild(pick);
            host.appendChild(row);
          }
        }
        function refreshWorldbook(force) {
          if (destroyed) return;
          if (state.worldbook && !force) {
            renderWorldbook();
            return;
          }
          const seq = ++state.worldbookSeq;
          request("worldbookStatus", {}, 2e4).then((result) => {
            if (destroyed || seq !== state.worldbookSeq) return;
            state.worldbook = result || null;
            renderWorldbook();
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function worldbookRun(action, payload) {
          if (destroyed) return;
          notify("ui.worldbook.working");
          const seq = ++state.worldbookSeq;
          request(action, payload || {}, 12e4).then((result) => {
            if (destroyed || seq !== state.worldbookSeq) return;
            if (result === null) {
              notify("ui.cancelled");
              return;
            }
            state.worldbook = result || state.worldbook;
            renderWorldbook();
            notify("ui.worldbook.done");
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function testConnection() {
          if (destroyed) return;
          notify("ui.settings.testing");
          request("connection", {}, 9e4).then((result) => {
            if (destroyed) return;
            const mode = result && (result.mode || result.backend || result.provider);
            const label = mode ? String(mode) : tr("ui.settings.unknown");
            if (result && result.ok === false) {
              notify("ui.settings.connectionFailed", { mode: label });
            } else if (result && result.skipped) {
              notify("ui.settings.connectionSkipped", { mode: label });
            } else {
              notify("ui.settings.connectionOk", { mode: label });
            }
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function importSettings() {
          if (destroyed) return;
          request("importSettings", {}, 12e4).then((result) => {
            if (destroyed) return;
            if (result === null || result && result.cancelled) {
              notify("ui.cancelled");
              return;
            }
            const count = result && Number.isFinite(Number(result.imported)) ? Number(result.imported) : 0;
            if (result && result.configIgnored) notify("ui.settings.importedConfigIgnored", { count });
            else notify("ui.settings.imported", { count });
            refreshPresets();
            if (state.tab === "settings") {
              loadArtist();
              refreshWorldbook(true);
            }
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        function exportSettings() {
          if (destroyed) return;
          request("exportSettings", {}, 12e4).then((result) => {
            if (destroyed) return;
            if (result === null) notify("ui.cancelled");
            else notify("ui.settings.exported");
          }).catch((err) => {
            if (!destroyed) notifyError(err);
          });
        }
        const launcher = q('[data-action="open"]');
        let dragState = null;
        let longPressTimer = null;
        let position = null;
        function viewportSize() {
          const win2 = doc && doc.defaultView || (typeof window !== "undefined" ? window : null);
          const width = win2 && typeof win2.innerWidth === "number" ? win2.innerWidth : 0;
          const height = win2 && typeof win2.innerHeight === "number" ? win2.innerHeight : 0;
          return { width: width || 0, height: height || 0 };
        }
        function toNumber(value) {
          return typeof value === "number" && isFinite(value) ? value : 0;
        }
        function readInsets() {
          const fallback = { top: 0, right: 0, bottom: 0, left: 0 };
          if (!uiApi || typeof uiApi.getInsets !== "function") return fallback;
          try {
            const value = uiApi.getInsets() || {};
            return {
              top: toNumber(
                value.top !== void 0 ? value.top : value.topBar !== void 0 ? value.topBar : value.topSafe !== void 0 ? value.topSafe : value.insetTop
              ),
              right: toNumber(
                value.right !== void 0 ? value.right : value.rightBar !== void 0 ? value.rightBar : value.rightSafe !== void 0 ? value.rightSafe : value.insetRight
              ),
              bottom: toNumber(
                value.bottomInput !== void 0 ? value.bottomInput : value.inputBottom !== void 0 ? value.inputBottom : value.bottomBar !== void 0 ? value.bottomBar : value.bottomSafe !== void 0 ? value.bottomSafe : value.bottom !== void 0 ? value.bottom : value.insetBottom
              ),
              left: toNumber(
                value.left !== void 0 ? value.left : value.leftBar !== void 0 ? value.leftBar : value.leftSafe !== void 0 ? value.leftSafe : value.insetLeft
              )
            };
          } catch (err) {
            return fallback;
          }
        }
        function launcherSize() {
          if (launcher && typeof launcher.getBoundingClientRect === "function") {
            const rect = launcher.getBoundingClientRect();
            if (rect && rect.width > 0 && rect.height > 0) return { width: rect.width, height: rect.height };
          }
          return { width: 48, height: 48 };
        }
        function clampPosition(x, y) {
          const view = viewportSize();
          if (!view.width || !view.height) return { x, y };
          const size = launcherSize();
          const insets = readInsets();
          const minX = insets.left + 4;
          const minY = insets.top + 4;
          const maxX = Math.max(minX, view.width - size.width - insets.right - 4);
          const maxY = Math.max(minY, view.height - size.height - insets.bottom - 4);
          return {
            x: Math.min(Math.max(x, minX), maxX),
            y: Math.min(Math.max(y, minY), maxY)
          };
        }
        function applyPosition(next) {
          if (!launcher) return;
          position = next;
          launcher.style.left = next.x + "px";
          launcher.style.top = next.y + "px";
          launcher.style.right = "auto";
          launcher.style.bottom = "auto";
          launcher.classList.add("is-dragged");
        }
        function clearPosition() {
          position = null;
          if (!launcher) return;
          launcher.style.left = "";
          launcher.style.top = "";
          launcher.style.right = "";
          launcher.style.bottom = "";
          launcher.classList.remove("is-dragged");
        }
        function savePosition(value) {
          if (!tavo2.variable || typeof tavo2.variable.set !== "function") return;
          try {
            const maybe = tavo2.variable.set(POSITION_KEY, value, "global");
            if (maybe && typeof maybe.catch === "function") maybe.catch(() => {
            });
          } catch (err) {
          }
        }
        function resetLauncher(announce) {
          clearPosition();
          savePosition(null);
          if (announce) notify("ui.settings.resetDone");
        }
        function applyStoredPosition(value) {
          let stored = value;
          if (typeof stored === "string") {
            try {
              stored = JSON.parse(stored);
            } catch (err) {
              return;
            }
          }
          if (!stored || typeof stored !== "object") return;
          const x = Number(stored.x);
          const y = Number(stored.y);
          if (!isFinite(x) || !isFinite(y)) return;
          applyPosition(clampPosition(x, y));
        }
        function restorePosition() {
          if (!tavo2.variable || typeof tavo2.variable.get !== "function") return;
          try {
            const maybe = tavo2.variable.get(POSITION_KEY, "global");
            if (maybe && typeof maybe.then === "function") {
              maybe.then((value) => {
                if (!destroyed) applyStoredPosition(value);
              }).catch(() => {
              });
            } else {
              applyStoredPosition(maybe);
            }
          } catch (err) {
          }
        }
        function docTarget() {
          return doc && doc.defaultView || (typeof window !== "undefined" ? window : null);
        }
        function detachPointerListeners() {
          const target = docTarget();
          if (!target || typeof target.removeEventListener !== "function") return;
          target.removeEventListener("pointermove", onPointerMove);
          target.removeEventListener("pointerup", onPointerUp);
          target.removeEventListener("pointercancel", onPointerUp);
        }
        function onPointerDown(event) {
          if (destroyed || !launcher) return;
          if (typeof event.button === "number" && event.button !== 0) return;
          if (longPressTimer) {
            clearTimer(longPressTimer);
            longPressTimer = null;
          }
          const rect = typeof launcher.getBoundingClientRect === "function" ? launcher.getBoundingClientRect() : { left: 0, top: 0 };
          dragState = {
            pointerId: event.pointerId,
            startX: typeof event.clientX === "number" ? event.clientX : 0,
            startY: typeof event.clientY === "number" ? event.clientY : 0,
            baseX: position ? position.x : rect && rect.left ? rect.left : 0,
            baseY: position ? position.y : rect && rect.top ? rect.top : 0,
            moved: false,
            longPressed: false
          };
          if (typeof launcher.setPointerCapture === "function" && event.pointerId !== void 0) {
            try {
              launcher.setPointerCapture(event.pointerId);
            } catch (err) {
            }
          }
          const target = docTarget();
          if (target && typeof target.addEventListener === "function") {
            target.addEventListener("pointermove", onPointerMove, { passive: false });
            target.addEventListener("pointerup", onPointerUp);
            target.addEventListener("pointercancel", onPointerUp);
          }
          longPressTimer = setTimer(() => {
            longPressTimer = null;
            if (!dragState || dragState.moved) return;
            dragState.longPressed = true;
            resetLauncher(true);
          }, LONG_PRESS_MS);
        }
        function onPointerMove(event) {
          if (!dragState || destroyed) return;
          const dx = (typeof event.clientX === "number" ? event.clientX : 0) - dragState.startX;
          const dy = (typeof event.clientY === "number" ? event.clientY : 0) - dragState.startY;
          if (!dragState.moved) {
            if (Math.sqrt(dx * dx + dy * dy) < DRAG_THRESHOLD) return;
            dragState.moved = true;
            if (longPressTimer) {
              clearTimer(longPressTimer);
              longPressTimer = null;
            }
          }
          if (event.cancelable !== false && typeof event.preventDefault === "function") {
            try {
              event.preventDefault();
            } catch (err) {
            }
          }
          applyPosition(clampPosition(dragState.baseX + dx, dragState.baseY + dy));
        }
        function onPointerUp() {
          if (!dragState) return;
          const moved = dragState.moved;
          const longPressed = dragState.longPressed;
          dragState = null;
          if (longPressTimer) {
            clearTimer(longPressTimer);
            longPressTimer = null;
          }
          detachPointerListeners();
          if (moved) {
            suppressClickUntil = Date.now() + CLICK_SUPPRESS_MS;
            if (position) savePosition({ x: Math.round(position.x), y: Math.round(position.y) });
          } else if (longPressed) {
            suppressClickUntil = Date.now() + CLICK_SUPPRESS_MS;
          }
        }
        function onWindowResize() {
          if (destroyed || !position) return;
          applyPosition(clampPosition(position.x, position.y));
        }
        function selectTab(tab, options) {
          const next = TABS.indexOf(tab) >= 0 ? tab : "editor";
          state.tab = next;
          for (const node of all("[data-pane]")) node.hidden = node.getAttribute("data-pane") !== next;
          for (const node of all("[data-tab]")) {
            const active = node.getAttribute("data-tab") === next;
            node.setAttribute("aria-selected", String(active));
            node.tabIndex = active ? 0 : -1;
          }
          if (next === "artist") loadArtist();
          if (next === "refs" && (state.refs === null || options && options.force)) refreshRefs();
          if (next === "gallery" && (state.gallery === null || options && options.force)) refreshGallery();
          if (next === "presets" && (state.presets === null || options && options.force)) refreshPresets();
          if (next === "settings") {
            if (state.presets === null) refreshPresets();
            if (!state.artist) loadArtist();
            renderConfig();
            refreshWorldbook(false);
          }
        }
        function open(tab) {
          if (destroyed) return;
          panel.hidden = false;
          root.classList.add("chatu8-tavo-open");
          selectTab(tab || state.tab || "editor");
          if (state.refs === null) refreshRefs();
          const closeButton = q('[data-action="close"]');
          if (closeButton && typeof closeButton.focus === "function") {
            try {
              closeButton.focus();
            } catch (err) {
            }
          }
        }
        function close() {
          if (destroyed) return;
          panel.hidden = true;
          root.classList.remove("chatu8-tavo-open");
          if (launcher && typeof launcher.focus === "function") {
            try {
              launcher.focus();
            } catch (err) {
            }
          }
        }
        function onClick(event) {
          if (destroyed) return;
          const target = event.target;
          if (!target || typeof target.closest !== "function") return;
          const button = target.closest("[data-action],[data-tab]");
          if (!button || !root.contains(button)) return;
          const action = button.getAttribute("data-action");
          const id = button.getAttribute("data-id") || "";
          const name = button.getAttribute("data-name") || "";
          const tab = button.getAttribute("data-tab");
          if (tab) {
            selectTab(tab);
            return;
          }
          switch (action) {
            case "open":
              if (Date.now() < suppressClickUntil) return;
              open();
              break;
            case "close":
              close();
              break;
            case "plan":
              planAction();
              break;
            case "generate":
              generateAction();
              break;
            case "cancel":
              cancelActive();
              break;
            case "reference-import":
              importReference();
              break;
            case "reference-clear":
              clearReference();
              break;
            case "refs-refresh":
              refreshRefs();
              break;
            case "refs-import":
              importRefs();
              break;
            case "ref-delete":
              deleteRef(id);
              break;
            case "gallery-refresh":
              refreshGallery();
              break;
            case "gallery-clear":
              clearGallery();
              break;
            case "gallery-preview":
              if (id) send("preview", { id });
              break;
            case "gallery-redraw":
              redrawItem(id);
              break;
            case "gallery-export":
              exportItem(id);
              break;
            case "gallery-delete":
              deleteItem(id);
              break;
            case "preset-save":
              savePreset();
              break;
            case "preset-apply":
              applyPreset(name);
              break;
            case "preset-delete":
              deletePreset(name);
              break;
            case "settings-connection":
              testConnection();
              break;
            case "artist-add": {
              if (!state.artist) state.artist = { enabled: true, at: true, items: [] };
              if (!Array.isArray(state.artist.items)) state.artist.items = [];
              state.artist.items.push({ name: "", tags: "" });
              renderArtist();
              break;
            }
            case "artist-delete": {
              const index = Number(button.getAttribute("data-index"));
              if (state.artist && Array.isArray(state.artist.items) && index >= 0) {
                state.artist.items.splice(index, 1);
                renderArtist();
              }
              break;
            }
            case "artist-save":
              saveArtist();
              break;
            case "settings-import":
              importSettings();
              break;
            case "settings-export":
              exportSettings();
              break;
            case "settings-reset":
              resetLauncher(true);
              break;
            case "worldbook-refresh":
              refreshWorldbook(true);
              break;
            case "worldbook-select":
              worldbookRun("selectWorldbook", { name });
              break;
            case "worldbook-create":
              worldbookRun("createWorldbook");
              break;
            case "worldbook-write":
              worldbookRun("writeWorldbook");
              break;
            case "worldbook-link":
              worldbookRun("linkWorldbook");
              break;
            case "worldbook-unlink":
              worldbookRun("unlinkWorldbook");
              break;
            default:
              break;
          }
        }
        function onPanelKeyDown(event) {
          if (destroyed) return;
          if (event.key === "Escape" && !panel.hidden) {
            if (typeof event.stopPropagation === "function") event.stopPropagation();
            close();
          }
        }
        function onInput(event) {
          if (destroyed) return;
          const target = event.target;
          if (!target || typeof target.closest !== "function") return;
          const strength = target.closest('[data-role="refs-strength"]');
          if (strength) {
            state.refsStrength = Math.min(5, Math.max(0, Number(strength.value) || 0));
            syncRefsControls();
            scheduleRefsSync();
            return;
          }
          const info = target.closest('[data-role="refs-info"]');
          if (info) {
            state.refsInfo = clamp01(info.value);
            syncRefsControls();
            scheduleRefsSync();
          }
        }
        function onChange(event) {
          if (destroyed) return;
          const target = event.target;
          if (!target || typeof target.closest !== "function") return;
          const kind = target.closest('[data-role="ref-kind"]');
          if (kind) {
            const refId = kind.getAttribute("data-id") || "";
            if (!refId) return;
            const value = String(kind.value || "vibe");
            request("setRefKind", { id: refId, kind: value }, 3e4).then((result) => {
              if (destroyed) return;
              if (result && Array.isArray(result.items)) {
                state.refs = result.items;
                renderRefs();
              }
            }).catch(() => {
            });
            return;
          }
          const toggle = target.closest('[data-role="ref-toggle"]');
          if (!toggle) return;
          const id = toggle.getAttribute("data-id") || "";
          if (!id) return;
          if (toggle.checked) state.refsSelected.add(id);
          else state.refsSelected.delete(id);
          scheduleRefsSync();
        }
        function setupFloat() {
          let topWin;
          let topDoc;
          const baseWin = doc && doc.defaultView || (typeof window !== "undefined" ? window : null);
          try {
            topWin = baseWin ? baseWin.top || baseWin : null;
            topDoc = topWin ? topWin.document : doc;
          } catch (err) {
            topWin = baseWin;
            topDoc = doc;
          }
          if (!topWin || !topDoc || !topDoc.body) return;
          const STYLE_ID = "chatu8-float-style";
          const BOX_ID = "chatu8-float";
          if (!topDoc.getElementById(STYLE_ID)) {
            const style = topDoc.createElement("style");
            style.id = STYLE_ID;
            style.textContent = [
              "#" + BOX_ID + "{position:fixed;left:0;right:0;z-index:20;display:none;overflow:hidden;pointer-events:none;",
              "-webkit-mask-image:linear-gradient(to bottom,#000 0%,#000 86%,transparent 100%);",
              "mask-image:linear-gradient(to bottom,#000 0%,#000 86%,transparent 100%);}",
              "#" + BOX_ID + " img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;",
              "transition:opacity .45s ease;display:block;pointer-events:none;}",
              "#" + BOX_ID + " img.__on{opacity:1;}",
              "#" + BOX_ID + " .chatu8-float-shade{position:absolute;left:0;right:0;bottom:0;height:30%;",
              "background:linear-gradient(to bottom,rgba(0,0,0,0),rgba(0,0,0,.22));}"
            ].join("");
            topDoc.head.appendChild(style);
          }
          let box = topDoc.getElementById(BOX_ID);
          if (!box) {
            box = topDoc.createElement("div");
            box.id = BOX_ID;
            const first = topDoc.createElement("img");
            const second = topDoc.createElement("img");
            first.alt = "";
            second.alt = "";
            const shade = topDoc.createElement("div");
            shade.className = "chatu8-float-shade";
            box.appendChild(first);
            box.appendChild(second);
            box.appendChild(shade);
            topDoc.body.appendChild(box);
            box.__chatu8 = { first, second };
          }
          const parts = box.__chatu8 || {};
          const imgA = parts.first || box.querySelectorAll("img")[0];
          const imgB = parts.second || box.querySelectorAll("img")[1];
          if (!imgA || !imgB) return;
          let active = imgA;
          let currentSrc = "";
          let visible = true;
          let scroller = null;
          let basePad = null;
          let basePadPx = 0;
          let refreshing = false;
          let lastTopPx = 0;
          let lastHeightPx = 0;
          let scrollTimer = null;
          let boundScroller = null;
          let syncToken = 0;
          let chatSyncTimer = null;
          const failedSrc = /* @__PURE__ */ new Set();
          function number(value, fallback, min, max) {
            const parsed = Number(value);
            if (!isFinite(parsed)) return fallback;
            return Math.min(max, Math.max(min, parsed));
          }
          function findScroller() {
            if (scroller && scroller.isConnected) return scroller;
            try {
              const composer = topDoc.querySelector(".tav-chat-composer") || topDoc.querySelector(".tav-composer");
              const parent = composer && composer.parentElement;
              if (parent) {
                for (const el of Array.prototype.slice.call(parent.children)) {
                  if (el === composer || el.tagName === "SCRIPT") continue;
                  const style = topWin.getComputedStyle(el);
                  if (style && (style.overflowY === "auto" || style.overflowY === "scroll")) return el;
                }
              }
            } catch (err) {
            }
            return null;
          }
          function restoreReserve() {
            if (scroller) {
              try {
                scroller.style.paddingTop = basePad || "";
              } catch (err) {
              }
            }
            scroller = null;
            basePad = null;
            basePadPx = 0;
          }
          function reserve(vh) {
            const el = findScroller();
            if (el !== scroller) {
              restoreReserve();
              scroller = el;
              if (el) {
                basePad = el.style.paddingTop;
                basePadPx = parseFloat(topWin.getComputedStyle(el).paddingTop) || 0;
              }
            }
            if (!scroller) return;
            if (vh > 0) {
              const px = Math.round((topWin.innerHeight || 0) * vh / 100);
              scroller.style.paddingTop = basePadPx + px + "px";
            } else {
              restoreReserve();
            }
          }
          function apply() {
            if (destroyed) return;
            let cfg = {};
            try {
              cfg = plugin.config.all() || {};
            } catch (err) {
              cfg = {};
            }
            const enabled = cfg.floatEnabled !== false;
            const height = number(cfg.floatHeight, 50, 20, 75);
            const top = number(cfg.floatTop, 0, 0, 20);
            const hasImage = Boolean(currentSrc);
            box.style.top = top + "vh";
            box.style.height = height + "vh";
            box.style.display = enabled && visible && hasImage ? "block" : "none";
            const fit = cfg.floatFit === "contain" ? "contain" : "cover";
            imgA.style.objectFit = fit;
            imgB.style.objectFit = fit;
            lastTopPx = (topWin.innerHeight || 0) * top / 100;
            lastHeightPx = (topWin.innerHeight || 0) * height / 100;
            reserve(enabled && visible && hasImage && cfg.floatReserve !== false ? height + top : 0);
            bindScroller();
          }
          function normalizeSrc(src) {
            const match = String(src || "").match(/files\/[^?#"'\s)]+/);
            return match ? match[0] : String(src || "");
          }
          function show(src) {
            if (!src) return;
            if (/\.(mp4|webm)([?#]|$)/i.test(String(src))) return;
            const key = normalizeSrc(src);
            if (failedSrc.has(key)) return;
            if (currentSrc && normalizeSrc(currentSrc) === key) return;
            syncToken += 1;
            currentSrc = src;
            const next = active === imgA ? imgB : imgA;
            next.onload = () => {
              if (destroyed) return;
              next.classList.add("__on");
              active.classList.remove("__on");
              active = next;
              apply();
            };
            next.onerror = () => {
              next.onload = null;
              next.onerror = null;
              failedSrc.add(key);
              if (normalizeSrc(currentSrc) === key) {
                currentSrc = "";
                next.classList.remove("__on");
                apply();
              }
            };
            next.src = src;
            apply();
          }
          function clear() {
            currentSrc = "";
            imgA.classList.remove("__on");
            imgB.classList.remove("__on");
            apply();
          }
          function imageUrl(value) {
            const text = String(value || "");
            if (!text) return "";
            if (/\.(mp4|webm)([?#]|$)/i.test(text)) return "";
            if (/files\//.test(text) || /^blob:/.test(text) || /^data:image\//.test(text)) return text;
            return "";
          }
          function avatarish(node) {
            try {
              return Boolean(node.closest && node.closest(
                '[class*="avatar"],[class*="portrait"],[class*="profile"],[class*="icon"],[data-avatar]'
              ));
            } catch (err) {
              return false;
            }
          }
          function findImageIn(el) {
            if (!el || !el.querySelectorAll) return "";
            let best = "";
            let bestScore = 0;
            try {
              const imgs = el.querySelectorAll("img");
              for (const img of imgs) {
                const src = imageUrl(img.currentSrc || img.getAttribute("src") || img.src);
                if (!src) continue;
                let score = 1;
                if (/files\/global\//.test(src)) score += 4;
                if (/chatu8-/.test(src)) score += 4;
                if (avatarish(img)) score -= 20;
                const width = img.naturalWidth || img.width || 0;
                if (width >= 120) score += 2;
                if (width > 0 && width < 48) score -= 5;
                if (score > bestScore) {
                  bestScore = score;
                  best = src;
                }
              }
              const styled = el.querySelectorAll('[style*="background-image"]');
              for (const node of styled) {
                if (avatarish(node)) continue;
                const match = String(node.style.backgroundImage || "").match(/url\(["']?([^"')]+)["']?\)/);
                if (match && imageUrl(match[1])) {
                  const score = /files\/global\/|chatu8-/.test(match[1]) ? 4 : 1;
                  if (score > bestScore) {
                    bestScore = score;
                    best = match[1];
                  }
                }
              }
            } catch (err) {
            }
            return best;
          }
          function messageHost() {
            let node = null;
            try {
              node = topDoc.querySelector(".tav-items");
            } catch (err) {
              node = null;
            }
            if (!node) return scroller;
            for (let depth = 0; depth < 2; depth += 1) {
              const kids = Array.prototype.slice.call(node.children).filter((el) => el.nodeType === 1);
              if (kids.length !== 1) break;
              const inner = Array.prototype.slice.call(kids[0].children).filter((el) => el.nodeType === 1);
              if (inner.length < 2) break;
              const tag = inner[0].tagName;
              const same = inner.filter((el) => el.tagName === tag).length;
              if (same < inner.length * 0.8) break;
              node = kids[0];
            }
            return node;
          }
          function messageElements() {
            const host = messageHost();
            if (!host) return [];
            return Array.prototype.slice.call(host.children).filter((el) => {
              if (!el || el.nodeType !== 1) return false;
              if (el.tagName === "SCRIPT" || el.tagName === "STYLE") return false;
              if (el.hasAttribute && el.hasAttribute("data-tavo-plugin-html-fragment")) return false;
              if (el.id === "chatu8-tavo-root" || el.id === "chatu8-float") return false;
              return true;
            });
          }
          function isAtBottom() {
            const el = findScroller();
            if (!el) return true;
            const height = Number(el.scrollHeight) || 0;
            const view = Number(el.clientHeight) || 0;
            if (height <= view + 4) return true;
            return height - (Number(el.scrollTop) || 0) - view < 120;
          }
          function nearBottom() {
            const el = findScroller();
            if (!el) return true;
            const height = Number(el.scrollHeight) || 0;
            const view = Number(el.clientHeight) || 0;
            if (height <= view + 4) return true;
            return height - (Number(el.scrollTop) || 0) - view < view * 1.5;
          }
          function messageAt(y) {
            const list = messageHost();
            const els = messageElements();
            if (!els.length) return null;
            let hit = null;
            try {
              hit = topDoc.elementFromPoint(8, y) || topDoc.elementFromPoint((topWin.innerWidth || 0) / 2, y);
            } catch (err) {
              hit = null;
            }
            if (hit && list) {
              let node = hit;
              while (node && node !== list) {
                if (node.parentElement === list) return node;
                node = node.parentElement;
              }
            }
            let best = null;
            let bestDist = Infinity;
            const view = topWin.innerHeight || 0;
            for (const el of els) {
              let rect = null;
              try {
                rect = el.getBoundingClientRect();
              } catch (err) {
                rect = null;
              }
              if (!rect) continue;
              if (rect.bottom < -80 || rect.top > view + 80) continue;
              if (rect.top <= y && rect.bottom >= y) return el;
              const dist = Math.min(Math.abs(rect.top - y), Math.abs(rect.bottom - y));
              if (dist < bestDist) {
                bestDist = dist;
                best = el;
              }
            }
            return best;
          }
          function earlierOf(el) {
            const parent = el && el.parentElement;
            if (!parent) return null;
            let forward = true;
            try {
              forward = parent.firstElementChild.getBoundingClientRect().top <= parent.lastElementChild.getBoundingClientRect().top;
            } catch (err) {
              forward = true;
            }
            return forward ? el.previousElementSibling : el.nextElementSibling;
          }
          function sync() {
            if (destroyed) return;
            try {
              const token = syncToken;
              bindScroller();
              if (isAtBottom()) {
                fallbackLatest(token);
                return;
              }
              let cursor = messageAt(lastTopPx + lastHeightPx + 6);
              for (let i = 0; cursor && i < 60; i += 1) {
                const src = findImageIn(cursor);
                if (src) {
                  show(src);
                  return;
                }
                cursor = earlierOf(cursor);
              }
              if (!currentSrc) fallbackLatest(token);
              else if (nearBottom()) fallbackLatest(token);
            } catch (err) {
            }
          }
          async function fallbackLatest(token) {
            if (destroyed || refreshing) return;
            refreshing = true;
            try {
              const result = await request("latestImage", {}, 8e3);
              if (token !== syncToken) return;
              const item = result && result.item;
              if (item && item.path) show(item.path);
              else if (!item) clear();
            } catch (err) {
            } finally {
              refreshing = false;
            }
          }
          function onScroll() {
            if (scrollTimer) clearTimeout(scrollTimer);
            scrollTimer = setTimeout(sync, 120);
          }
          function bindScroller() {
            const el = findScroller();
            if (el === boundScroller) return;
            if (boundScroller) {
              try {
                boundScroller.removeEventListener("scroll", onScroll);
              } catch (err) {
              }
            }
            boundScroller = el;
            if (el) {
              try {
                el.addEventListener("scroll", onScroll, { passive: true });
              } catch (err) {
                try {
                  el.addEventListener("scroll", onScroll, false);
                } catch (err2) {
                }
              }
            }
          }
          function toggle() {
            visible = !visible;
            send("setFloat", { visible });
            apply();
            if (visible) sync();
          }
          off.push(plugin.on("chatu8-float-toggle", toggle));
          off.push(plugin.on("chatu8-gallery-changed", (data) => {
            if (destroyed) return;
            const item = data && data.item;
            const path = item && item.path;
            const video = item && (/^video\//i.test(String(item.mimeType || "")) || /\.(mp4|webm)([?#]|$)/i.test(String(path || "")));
            if (path && !video && isAtBottom()) show(path);
            else sync();
          }));
          off.push(plugin.on("chatu8-chat-changed", () => {
            if (destroyed) return;
            syncToken += 1;
            failedSrc.clear();
            clear();
            if (chatSyncTimer) clearTimeout(chatSyncTimer);
            chatSyncTimer = setTimeout(sync, 500);
          }));
          request("floatState", {}, 8e3).then((result) => {
            if (destroyed) return;
            if (result && result.visible === false) visible = false;
            apply();
          }).catch(() => {
          });
          apply();
          sync();
          floatTimer = setInterval(() => {
            if (destroyed) return;
            if (typeof topDoc.visibilityState === "string" && topDoc.visibilityState === "hidden") return;
            apply();
            sync();
          }, 2e3);
          floatCleanup = () => {
            if (floatTimer) {
              clearInterval(floatTimer);
              floatTimer = null;
            }
            if (scrollTimer) {
              clearTimeout(scrollTimer);
              scrollTimer = null;
            }
            if (chatSyncTimer) {
              clearTimeout(chatSyncTimer);
              chatSyncTimer = null;
            }
            if (boundScroller) {
              try {
                boundScroller.removeEventListener("scroll", onScroll);
              } catch (err) {
              }
              boundScroller = null;
            }
            restoreReserve();
            if (box && box.parentNode) box.parentNode.removeChild(box);
            if (box) box.__chatu8 = null;
          };
        }
        root.addEventListener("click", onClick);
        off.push(() => root.removeEventListener("click", onClick));
        root.addEventListener("input", onInput);
        off.push(() => root.removeEventListener("input", onInput));
        root.addEventListener("change", onChange);
        off.push(() => root.removeEventListener("change", onChange));
        panel.addEventListener("keydown", onPanelKeyDown);
        off.push(() => panel.removeEventListener("keydown", onPanelKeyDown));
        if (launcher) {
          launcher.addEventListener("pointerdown", onPointerDown);
          off.push(() => launcher.removeEventListener("pointerdown", onPointerDown));
        }
        const win = docTarget();
        if (win && typeof win.addEventListener === "function") {
          win.addEventListener("resize", onWindowResize);
          off.push(() => win.removeEventListener("resize", onWindowResize));
        }
        if (uiApi && typeof uiApi.onInsetsChanged === "function") {
          try {
            const unsubscribe = uiApi.onInsetsChanged(onWindowResize);
            if (typeof unsubscribe === "function") off.push(unsubscribe);
          } catch (err) {
          }
        }
        off.push(plugin.on("chatu8-result", onResult));
        off.push(plugin.on("chatu8-status", onStatus));
        off.push(plugin.on("chatu8-open-panel", (data) => {
          if (!destroyed) open(data && data.tab);
        }));
        off.push(plugin.on("chatu8-gallery-changed", () => {
          if (!destroyed) refreshGallery(true);
        }));
        off.push(plugin.on("chatu8-chat-changed", () => {
          if (destroyed) return;
          primePoll();
          state.worldbook = null;
          state.worldbookSeq += 1;
          if (state.tab === "settings") refreshWorldbook(true);
          restoreActiveRefs();
        }));
        off.push(i18n.onChange(() => {
          if (!destroyed) localize();
        }));
        localize();
        selectTab("editor");
        syncLock();
        restorePosition();
        restoreRefs();
        try {
          setupFloat();
        } catch (err) {
        }
        async function pollTick() {
          if (destroyed) return;
          try {
            const last = (await tavo2.message.find([-1]))[0];
            if (last && last.role === "assistant" && last.id != null) {
              const len = String(last.content || "").length;
              if (pollSeen && pollSeen.id === last.id && pollSeen.len === len) {
                if (!pollSeen.fired && len >= 20) {
                  pollSeen.fired = true;
                  request("autoCheck", { messageId: last.id }, 12e4).catch(() => {
                  });
                }
              } else {
                pollSeen = { id: last.id, len, fired: false };
              }
            } else {
              pollSeen = null;
            }
          } catch (_) {
          }
          if (!destroyed) pollTimer = setTimer(pollTick, 3e3);
        }
        function startMessagePoll() {
          if (pollStarted || !tavo2.message || typeof tavo2.message.find !== "function") return;
          pollStarted = true;
          (async () => {
            await primePoll();
            if (!destroyed) pollTimer = setTimer(pollTick, 3e3);
          })();
        }
        async function primePoll() {
          try {
            const last = (await tavo2.message.find([-1]))[0];
            pollSeen = last && last.id != null ? { id: last.id, len: String(last.content || "").length, fired: true } : null;
          } catch (_) {
            pollSeen = null;
          }
        }
        const handle = {
          el: root,
          open,
          close,
          selectTab,
          refreshGallery,
          refreshPresets,
          refreshRefs,
          destroy() {
            if (destroyed) return;
            destroyed = true;
            for (const fn of off) {
              try {
                if (typeof fn === "function") fn();
              } catch (err) {
              }
            }
            off.length = 0;
            for (const id of timers) clearTimeout(id);
            timers.clear();
            if (floatTimer) {
              clearInterval(floatTimer);
              floatTimer = null;
            }
            if (floatCleanup) {
              try {
                floatCleanup();
              } catch (err) {
              }
              floatCleanup = null;
            }
            longPressTimer = null;
            refsTimer = null;
            refsBusy = false;
            dragState = null;
            detachPointerListeners();
            for (const [requestId, entry] of pending) {
              pending.delete(requestId);
              try {
                entry.reject({ code: "destroyed" });
              } catch (err) {
              }
            }
            panel.hidden = true;
            root.classList.remove("chatu8-tavo-open");
            if (root.__chatu8Handle === handle) root.__chatu8Handle = null;
          }
        };
        root.__chatu8Handle = handle;
        startMessagePoll();
        return handle;
      }
      function autoMount() {
        if (typeof document === "undefined") return null;
        if (typeof tavo === "undefined" || !tavo || !tavo.plugin) return null;
        const boot = () => {
          try {
            return mountUI(tavo);
          } catch (err) {
            if (typeof console !== "undefined" && console.error) console.error("chatu8 panel mount failed", err);
            return null;
          }
        };
        if (document.readyState === "loading") {
          document.addEventListener("DOMContentLoaded", boot, { once: true });
          return null;
        }
        return boot();
      }
      var exported = { mountUI };
      if (typeof module !== "undefined" && module.exports) module.exports = exported;
      autoMount();
    }
  });
  require_ui();
})();
