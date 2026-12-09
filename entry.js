"use strict";
(() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __commonJS = (cb, mod) => function __require() {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  };

  // src/core.cjs
  var require_core = __commonJS({
    "src/core.cjs"(exports, module) {
      "use strict";
      function error(code) {
        const e = new Error(code);
        e.code = code;
        return e;
      }
      function escapeRegExp(value) {
        return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }
      function fenceRanges(text) {
        const ranges = [];
        const re = /^[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]{0,3}\1[^\n]*(?:\n|$)/gm;
        let match;
        while (match = re.exec(text)) ranges.push([match.index, re.lastIndex]);
        return ranges;
      }
      function extractMarkers(text, cfg = {}) {
        if (typeof text !== "string" || !text || text.length > 2e5) return [];
        const start = String(cfg.startTag || "image###");
        const end = String(cfg.endTag || "###");
        if (!start || !end || start === end || start.length > 100 || end.length > 100) {
          throw error("INVALID_MARKERS");
        }
        const limit = Math.max(1, Math.min(5, Number(cfg.maxImages) || 2));
        const fences = fenceRanges(text);
        const result = [];
        let at = 0;
        while (result.length < limit) {
          const a = text.indexOf(start, at);
          if (a < 0) break;
          const b = text.indexOf(end, a + start.length);
          if (b < 0) break;
          at = b + end.length;
          if (fences.some(([x, y]) => a >= x && a < y)) continue;
          const prompt = text.slice(a + start.length, b).trim();
          if (!hasPrompt(prompt) || prompt.length > 4e3) continue;
          if (/(?:https?:\/\/)|(?:data:image)/i.test(prompt)) continue;
          result.push({ start: a, end: at, prompt, raw: text.slice(a, at) });
        }
        return result;
      }
      function normalizeRules(rules) {
        if (!Array.isArray(rules)) return [];
        return rules.map((rule) => ({
          from: String(rule && rule.from != null ? rule.from : ""),
          to: String(rule && rule.to != null ? rule.to : ""),
          regex: Boolean(rule && (rule.regex === true || rule.regex === "true"))
        })).filter((rule) => rule.from);
      }
      function applyReplacements(text, rules) {
        let out = String(text == null ? "" : text);
        for (const rule of normalizeRules(rules)) {
          if (!rule.from) continue;
          if (rule.regex) {
            try {
              out = out.replace(new RegExp(rule.from, "gi"), () => rule.to);
            } catch (_) {
            }
          } else {
            out = out.split(rule.from).join(rule.to);
          }
        }
        return out;
      }
      function artistTags(cfg) {
        if (!cfg || !cfg.artistEnabled) return "";
        const list = Array.isArray(cfg.artists) ? cfg.artists : [];
        const useAt = cfg.artistAt !== false && String(cfg.artistAt) !== "false";
        const out = [];
        for (const item of list) {
          if (!item || item.enabled === false || String(item.enabled) === "false") continue;
          String(item.tags || "").split(",").forEach((part) => {
            let tag = part.trim();
            if (!tag) return;
            if (useAt && !tag.includes("@") && !/^artist:/i.test(tag)) tag = "@" + tag;
            out.push(tag);
          });
        }
        return out.join(", ");
      }
      function hasPrompt(prompt) {
        return typeof prompt === "string" && Boolean(prompt.replace(/[\s\p{Cf}\p{Cc}\u034f\uFE00-\uFE0F\u2800]/gu, "").replace(/["'“”‘’`*_#,，;；()[\]{}<>]/g, ""));
      }
      function requirePrompt(prompt) {
        if (!hasPrompt(prompt)) throw error("EMPTY_PROMPT");
        return prompt.trim();
      }
      function buildPrompt(cfg, prompt, opts = {}) {
        requirePrompt(prompt);
        const replaced = requirePrompt(applyReplacements(prompt, opts.replaceRules || cfg.replaceRules));
        const artist = artistTags(cfg);
        const existing = (String(cfg.positivePrefix || "") + ", " + String(replaced || "")).toLowerCase();
        const artistPart = artist && !existing.includes(artist.toLowerCase()) ? artist : "";
        const pieces = [cfg.positivePrefix, artistPart, replaced, cfg.positiveSuffix].map((item) => String(item == null ? "" : item).trim()).filter(Boolean);
        return pieces.join(", ");
      }
      function stableHash(value) {
        const text = String(value == null ? "" : value);
        let hash = 2166136261;
        for (let i = 0; i < text.length; i += 1) {
          hash ^= text.charCodeAt(i);
          hash = Math.imul(hash, 16777619) >>> 0;
        }
        return hash.toString(16).padStart(8, "0");
      }
      function markerKey(chatId, messageId, prompt) {
        return String(chatId) + ":" + String(messageId) + ":" + stableHash(prompt);
      }
      function truncate(value, max) {
        const text = String(value == null ? "" : value);
        if (text.length <= max) return text;
        return text.slice(0, Math.max(0, max - 1)) + "\u2026";
      }
      function imageAlt(prompt) {
        return truncate(String(prompt || "").replace(/[\[\]<>\n\r]/g, " ").trim(), 60) || "illustration";
      }
      function stripMarkers(text, cfg = {}) {
        const start = String(cfg.startTag || "image###");
        const end = String(cfg.endTag || "###");
        if (!start || !end || start === end) return String(text || "");
        return String(text || "").split(start).join("").split(end).join("");
      }
      var REFUSAL_PATTERNS = [
        /我(?:无法|不能|没办法|不可以)(?:继续|满足|完成|提供|生成|协助|帮助|参与|回应)/,
        /(?:无法|不能)(?:继续)?(?:生成|提供|满足).{0,10}(?:请求|内容|要求)/,
        /根据.{0,8}(?:安全|内容|平台).{0,8}(?:准则|政策|规定|规范)/,
        /(?:拒绝|不予)(?:生成|提供|协助|回应)/,
        /^\s*(?:抱歉|对不起|很抱歉)[，,。!！]?\s*(?:我)?\s*(?:无法|不能|没办法|不可以|必须拒绝)/,
        /\bI(?:'m| am)\s+(?:sorry|afraid|apolog(?:y|ize|ise))[,.!]?\s*(?:but\s+)?(?:I\s+)?(?:can(?:no|')t|can\s+not|cannot|won't|will not|am unable|am not able)\b/i,
        /\bI(?:'m| am)\s+(?:unable|not able)\s+to\s+(?:continue|assist|help|provide|generate|comply|create|write)\b/i,
        /\bI\s+(?:cannot|can't|can\s+not|won't|will not)\s+(?:fulfill|continue|assist|help|provide|generate|comply|create|write)\b/i,
        /\b(?:content|safety)\s+(?:policy|policies|guidelines)\b/i,
        /\bas an AI\b/i
      ];
      function isRefusal(text) {
        const value = String(text || "").trim();
        if (!value) return false;
        return REFUSAL_PATTERNS.some((re) => re.test(value));
      }
      module.exports = {
        error,
        escapeRegExp,
        extractMarkers,
        normalizeRules,
        applyReplacements,
        hasPrompt,
        requirePrompt,
        buildPrompt,
        artistTags,
        stableHash,
        markerKey,
        truncate,
        imageAlt,
        stripMarkers,
        isRefusal
      };
    }
  });

  // src/http.cjs
  var require_http = __commonJS({
    "src/http.cjs"(exports, module) {
      "use strict";
      function error(code, status) {
        const e = new Error(code);
        e.code = code;
        if (status) e.status = status;
        return e;
      }
      var MAX_MEDIA = 64 * 1024 * 1024;
      var MAX_JSON = 4 * 1024 * 1024;
      function normalizeUrl(url) {
        if (typeof url !== "string" || !url.trim()) throw error("MISSING_URL");
        const value = url.trim();
        if (!/^https?:\/\//i.test(value)) throw error("INVALID_URL");
        return value;
      }
      function joinUrl(base, path) {
        const b = normalizeUrl(base).replace(/\/+$/, "");
        const p = String(path || "").startsWith("/") ? String(path) : "/" + String(path || "");
        return b + p;
      }
      async function request(url, init = {}, opts = {}) {
        const fetchImpl = opts.fetchImpl || (typeof fetch === "function" ? fetch : null);
        if (!fetchImpl) throw error("NO_FETCH");
        const controller = new AbortController();
        let timer = null;
        let timedOut = false;
        const abort = () => {
          try {
            controller.abort();
          } catch (_) {
          }
        };
        if (opts.timeout && opts.timeout > 0) timer = setTimeout(() => {
          timedOut = true;
          abort();
        }, opts.timeout);
        if (opts.signal) {
          if (opts.signal.aborted) abort();
          else if (typeof opts.signal.addEventListener === "function") {
            opts.signal.addEventListener("abort", abort, { once: true });
          }
        }
        try {
          return await fetchImpl(url, Object.assign({}, init, { signal: controller.signal }));
        } catch (e) {
          if (opts.signal && opts.signal.aborted) throw error("CANCELLED");
          if (timedOut) throw error("TIMEOUT");
          throw error("NETWORK");
        } finally {
          if (timer) clearTimeout(timer);
          if (opts.signal && typeof opts.signal.removeEventListener === "function") {
            opts.signal.removeEventListener("abort", abort);
          }
        }
      }
      async function readBytes(response, max = MAX_MEDIA) {
        const declared = Number(response.headers && response.headers.get && response.headers.get("content-length"));
        if (declared && declared > max) throw error("RESPONSE_TOO_LARGE");
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength > max) throw error("RESPONSE_TOO_LARGE");
        return new Uint8Array(buffer);
      }
      async function readJSON(response, max = MAX_JSON) {
        const bytes = await readBytes(response, max);
        const text = new TextDecoder().decode(bytes);
        try {
          return JSON.parse(text);
        } catch (_) {
          throw error("INVALID_JSON");
        }
      }
      function mapStatus(status) {
        if (status === 401 || status === 403) return error("AUTH", status);
        if (status === 402) return error("QUOTA", status);
        if (status === 429) return error("BUSY", status);
        if (status === 404) return error("NOT_FOUND", status);
        if (status >= 500) return error("UPSTREAM", status);
        return error("HTTP_" + status, status);
      }
      async function ensureOk(response) {
        if (!response.ok) throw mapStatus(response.status);
        return response;
      }
      function base64ToBytes(value) {
        const raw = String(value || "").replace(/^data:[^;,]+;base64,/, "");
        if (!raw) throw error("EMPTY_IMAGE");
        let binary;
        try {
          binary = atob(raw);
        } catch (_) {
          throw error("INVALID_BASE64");
        }
        const out = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
        return out;
      }
      function bytesToBase64(bytes) {
        let binary = "";
        const chunk = 32768;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
        }
        return btoa(binary);
      }
      function mediaType(bytes) {
        if (!bytes || bytes.length < 4) return "application/octet-stream";
        if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return "image/png";
        if (bytes[0] === 255 && bytes[1] === 216) return "image/jpeg";
        if (bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70 && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80) return "image/webp";
        if (bytes[0] === 71 && bytes[1] === 73 && bytes[2] === 70) return "image/gif";
        if (bytes[0] === 102 && bytes[1] === 116 && bytes[2] === 121 && bytes[3] === 112) return "video/mp4";
        if (bytes[0] === 26 && bytes[1] === 69 && bytes[2] === 223 && bytes[3] === 163) return "video/webm";
        return "application/octet-stream";
      }
      var ALLOWED_MEDIA = /* @__PURE__ */ new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm"]);
      function mediaResult(bytes, metadata) {
        if (!bytes || !bytes.length) throw error("EMPTY_IMAGE");
        const mimeType = mediaType(bytes);
        if (!ALLOWED_MEDIA.has(mimeType)) throw error("UNSUPPORTED_MEDIA");
        return { bytes, mimeType, metadata: metadata || {} };
      }
      async function downloadMedia(url, opts = {}) {
        const response = await request(normalizeUrl(url), { method: "GET", headers: opts.headers || {} }, opts);
        await ensureOk(response);
        return mediaResult(await readBytes(response, opts.maxBytes || MAX_MEDIA), {});
      }
      function parseExtra(value) {
        if (value == null || value === "") return {};
        if (typeof value === "object") return value;
        try {
          const parsed = JSON.parse(String(value));
          return parsed && typeof parsed === "object" ? parsed : {};
        } catch (_) {
          throw error("INVALID_EXTRA");
        }
      }
      function replaceWorkflow(value, map) {
        if (typeof value === "string") {
          const exact = value.match(/^\{\{\s*([a-zA-Z0-9_]+)\s*\}\}$/);
          if (exact && Object.prototype.hasOwnProperty.call(map, exact[1])) {
            return map[exact[1]];
          }
          return value.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (all, key) => Object.prototype.hasOwnProperty.call(map, key) ? String(map[key]) : all);
        }
        if (Array.isArray(value)) return value.map((item) => replaceWorkflow(item, map));
        if (value && typeof value === "object") {
          const out = {};
          for (const key of Object.keys(value)) out[key] = replaceWorkflow(value[key], map);
          return out;
        }
        return value;
      }
      module.exports = {
        error,
        normalizeUrl,
        joinUrl,
        request,
        readBytes,
        readJSON,
        ensureOk,
        mapStatus,
        base64ToBytes,
        bytesToBase64,
        mediaType,
        mediaResult,
        downloadMedia,
        parseExtra,
        replaceWorkflow,
        MAX_MEDIA,
        MAX_JSON,
        ALLOWED_MEDIA
      };
    }
  });

  // node_modules/fflate/lib/browser.cjs
  var require_browser = __commonJS({
    "node_modules/fflate/lib/browser.cjs"(exports) {
      "use strict";
      var ch2 = {};
      var node_worker_1 = {};
      node_worker_1["default"] = (function(c, id, msg, transfer, cb) {
        var w = new Worker(ch2[id] || (ch2[id] = URL.createObjectURL(new Blob([
          c + ';addEventListener("error",function(e){e=e.error;postMessage({$e$:[e.message,e.code,e.stack]})})'
        ], { type: "text/javascript" }))));
        w.onmessage = function(e) {
          var d = e.data, ed = d.$e$;
          if (ed) {
            var err2 = new Error(ed[0]);
            err2["code"] = ed[1];
            err2.stack = ed[2];
            cb(err2, null);
          } else
            cb(null, d);
        };
        w.postMessage(msg, transfer);
        return w;
      });
      var u8 = Uint8Array;
      var u16 = Uint16Array;
      var i32 = Int32Array;
      var fleb = new u8([
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        1,
        1,
        1,
        1,
        2,
        2,
        2,
        2,
        3,
        3,
        3,
        3,
        4,
        4,
        4,
        4,
        5,
        5,
        5,
        5,
        0,
        /* unused */
        0,
        0,
        /* impossible */
        0
      ]);
      var fdeb = new u8([
        0,
        0,
        0,
        0,
        1,
        1,
        2,
        2,
        3,
        3,
        4,
        4,
        5,
        5,
        6,
        6,
        7,
        7,
        8,
        8,
        9,
        9,
        10,
        10,
        11,
        11,
        12,
        12,
        13,
        13,
        /* unused */
        0,
        0
      ]);
      var clim = new u8([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
      var freb = function(eb, start) {
        var b = new u16(31);
        for (var i2 = 0; i2 < 31; ++i2) {
          b[i2] = start += 1 << eb[i2 - 1];
        }
        var r = new i32(b[30]);
        for (var i2 = 1; i2 < 30; ++i2) {
          for (var j = b[i2]; j < b[i2 + 1]; ++j) {
            r[j] = j - b[i2] << 5 | i2;
          }
        }
        return { b, r };
      };
      var _a = freb(fleb, 2);
      var fl = _a.b;
      var revfl = _a.r;
      fl[28] = 258, revfl[258] = 28;
      var _b = freb(fdeb, 0);
      var fd = _b.b;
      var revfd = _b.r;
      var rev = new u16(32768);
      for (i = 0; i < 32768; ++i) {
        x = (i & 43690) >> 1 | (i & 21845) << 1;
        x = (x & 52428) >> 2 | (x & 13107) << 2;
        x = (x & 61680) >> 4 | (x & 3855) << 4;
        rev[i] = ((x & 65280) >> 8 | (x & 255) << 8) >> 1;
      }
      var x;
      var i;
      var hMap = (function(cd, mb, r) {
        var s = cd.length;
        var i2 = 0;
        var l = new u16(mb);
        for (; i2 < s; ++i2) {
          if (cd[i2])
            ++l[cd[i2] - 1];
        }
        var le = new u16(mb);
        for (i2 = 1; i2 < mb; ++i2) {
          le[i2] = le[i2 - 1] + l[i2 - 1] << 1;
        }
        var co;
        if (r) {
          co = new u16(1 << mb);
          var rvb = 15 - mb;
          for (i2 = 0; i2 < s; ++i2) {
            if (cd[i2]) {
              var sv = i2 << 4 | cd[i2];
              var r_1 = mb - cd[i2];
              var v = le[cd[i2] - 1]++ << r_1;
              for (var m = v | (1 << r_1) - 1; v <= m; ++v) {
                co[rev[v] >> rvb] = sv;
              }
            }
          }
        } else {
          co = new u16(s);
          for (i2 = 0; i2 < s; ++i2) {
            if (cd[i2]) {
              co[i2] = rev[le[cd[i2] - 1]++] >> 15 - cd[i2];
            }
          }
        }
        return co;
      });
      var flt = new u8(288);
      for (i = 0; i < 144; ++i)
        flt[i] = 8;
      var i;
      for (i = 144; i < 256; ++i)
        flt[i] = 9;
      var i;
      for (i = 256; i < 280; ++i)
        flt[i] = 7;
      var i;
      for (i = 280; i < 288; ++i)
        flt[i] = 8;
      var i;
      var fdt = new u8(32);
      for (i = 0; i < 32; ++i)
        fdt[i] = 5;
      var i;
      var flm = /* @__PURE__ */ hMap(flt, 9, 0);
      var flrm = /* @__PURE__ */ hMap(flt, 9, 1);
      var fdm = /* @__PURE__ */ hMap(fdt, 5, 0);
      var fdrm = /* @__PURE__ */ hMap(fdt, 5, 1);
      var max = function(a) {
        var m = a[0];
        for (var i2 = 1; i2 < a.length; ++i2) {
          if (a[i2] > m)
            m = a[i2];
        }
        return m;
      };
      var bits = function(d, p, m) {
        var o = p / 8 | 0;
        return (d[o] | d[o + 1] << 8) >> (p & 7) & m;
      };
      var bits16 = function(d, p) {
        var o = p / 8 | 0;
        return (d[o] | d[o + 1] << 8 | d[o + 2] << 16) >> (p & 7);
      };
      var shft = function(p) {
        return (p + 7) / 8 | 0;
      };
      var slc = function(v, s, e) {
        if (s == null || s < 0)
          s = 0;
        if (e == null || e > v.length)
          e = v.length;
        return new u8(v.subarray(s, e));
      };
      exports.FlateErrorCode = {
        UnexpectedEOF: 0,
        InvalidBlockType: 1,
        InvalidLengthLiteral: 2,
        InvalidDistance: 3,
        StreamFinished: 4,
        NoStreamHandler: 5,
        InvalidHeader: 6,
        NoCallback: 7,
        InvalidUTF8: 8,
        ExtraFieldTooLong: 9,
        InvalidDate: 10,
        FilenameTooLong: 11,
        StreamFinishing: 12,
        InvalidZipData: 13,
        UnknownCompressionMethod: 14
      };
      var ec = [
        "unexpected EOF",
        "invalid block type",
        "invalid length/literal",
        "invalid distance",
        "stream finished",
        "no stream handler",
        ,
        "no callback",
        "invalid UTF-8 data",
        "extra field too long",
        "date not in range 1980-2099",
        "filename too long",
        "stream finishing",
        "invalid zip data"
        // determined by unknown compression method
      ];
      var err = function(ind, msg, nt) {
        var e = new Error(msg || ec[ind]);
        e.code = ind;
        if (Error.captureStackTrace)
          Error.captureStackTrace(e, err);
        if (!nt)
          throw e;
        return e;
      };
      var inflt = function(dat, st, buf, dict) {
        var sl = dat.length, dl = dict ? dict.length : 0;
        if (!sl || st.f && !st.l)
          return buf || new u8(0);
        var noBuf = !buf;
        var resize = noBuf || st.i != 2;
        var noSt = st.i;
        if (noBuf)
          buf = new u8(sl * 3);
        var cbuf = function(l2) {
          var bl = buf.length;
          if (l2 > bl) {
            var nbuf = new u8(Math.max(bl * 2, l2));
            nbuf.set(buf);
            buf = nbuf;
          }
        };
        var final = st.f || 0, pos = st.p || 0, bt = st.b || 0, lm = st.l, dm = st.d, lbt = st.m, dbt = st.n;
        var tbts = sl * 8;
        do {
          if (!lm) {
            final = bits(dat, pos, 1);
            var type = bits(dat, pos + 1, 3);
            pos += 3;
            if (!type) {
              var s = shft(pos) + 4, l = dat[s - 4] | dat[s - 3] << 8, t = s + l;
              if (t > sl) {
                if (noSt)
                  err(0);
                break;
              }
              if (resize)
                cbuf(bt + l);
              buf.set(dat.subarray(s, t), bt);
              st.b = bt += l, st.p = pos = t * 8, st.f = final;
              continue;
            } else if (type == 1)
              lm = flrm, dm = fdrm, lbt = 9, dbt = 5;
            else if (type == 2) {
              var hLit = bits(dat, pos, 31) + 257, hcLen = bits(dat, pos + 10, 15) + 4;
              var tl = hLit + bits(dat, pos + 5, 31) + 1;
              pos += 14;
              var ldt = new u8(tl);
              var clt = new u8(19);
              for (var i2 = 0; i2 < hcLen; ++i2) {
                clt[clim[i2]] = bits(dat, pos + i2 * 3, 7);
              }
              pos += hcLen * 3;
              var clb = max(clt), clbmsk = (1 << clb) - 1;
              var clm = hMap(clt, clb, 1);
              for (var i2 = 0; i2 < tl; ) {
                var r = clm[bits(dat, pos, clbmsk)];
                pos += r & 15;
                var s = r >> 4;
                if (s < 16) {
                  ldt[i2++] = s;
                } else {
                  var c = 0, n = 0;
                  if (s == 16)
                    n = 3 + bits(dat, pos, 3), pos += 2, c = ldt[i2 - 1];
                  else if (s == 17)
                    n = 3 + bits(dat, pos, 7), pos += 3;
                  else if (s == 18)
                    n = 11 + bits(dat, pos, 127), pos += 7;
                  while (n--)
                    ldt[i2++] = c;
                }
              }
              var lt = ldt.subarray(0, hLit), dt = ldt.subarray(hLit);
              lbt = max(lt);
              dbt = max(dt);
              lm = hMap(lt, lbt, 1);
              dm = hMap(dt, dbt, 1);
            } else
              err(1);
            if (pos > tbts) {
              if (noSt)
                err(0);
              break;
            }
          }
          if (resize)
            cbuf(bt + 131072);
          var lms = (1 << lbt) - 1, dms = (1 << dbt) - 1;
          var lpos = pos;
          for (; ; lpos = pos) {
            var c = lm[bits16(dat, pos) & lms], sym = c >> 4;
            pos += c & 15;
            if (pos > tbts) {
              if (noSt)
                err(0);
              break;
            }
            if (!c)
              err(2);
            if (sym < 256)
              buf[bt++] = sym;
            else if (sym == 256) {
              lpos = pos, lm = null;
              break;
            } else {
              var add = sym - 254;
              if (sym > 264) {
                var i2 = sym - 257, b = fleb[i2];
                add = bits(dat, pos, (1 << b) - 1) + fl[i2];
                pos += b;
              }
              var d = dm[bits16(dat, pos) & dms], dsym = d >> 4;
              if (!d)
                err(3);
              pos += d & 15;
              var dt = fd[dsym];
              if (dsym > 3) {
                var b = fdeb[dsym];
                dt += bits16(dat, pos) & (1 << b) - 1, pos += b;
              }
              if (pos > tbts) {
                if (noSt)
                  err(0);
                break;
              }
              if (resize)
                cbuf(bt + 131072);
              var end = bt + add;
              if (bt < dt) {
                var shift = dl - dt, dend = Math.min(dt, end);
                if (shift + bt < 0)
                  err(3);
                for (; bt < dend; ++bt)
                  buf[bt] = dict[shift + bt];
              }
              for (; bt < end; ++bt)
                buf[bt] = buf[bt - dt];
            }
          }
          st.l = lm, st.p = lpos, st.b = bt, st.f = final;
          if (lm)
            final = 1, st.m = lbt, st.d = dm, st.n = dbt;
        } while (!final);
        return bt != buf.length && noBuf ? slc(buf, 0, bt) : buf.subarray(0, bt);
      };
      var wbits = function(d, p, v) {
        v <<= p & 7;
        var o = p / 8 | 0;
        d[o] |= v;
        d[o + 1] |= v >> 8;
      };
      var wbits16 = function(d, p, v) {
        v <<= p & 7;
        var o = p / 8 | 0;
        d[o] |= v;
        d[o + 1] |= v >> 8;
        d[o + 2] |= v >> 16;
      };
      var hTree = function(d, mb) {
        var t = [];
        for (var i2 = 0; i2 < d.length; ++i2) {
          if (d[i2])
            t.push({ s: i2, f: d[i2] });
        }
        var s = t.length;
        var t2 = t.slice();
        if (!s)
          return { t: et, l: 0 };
        if (s == 1) {
          var v = new u8(t[0].s + 1);
          v[t[0].s] = 1;
          return { t: v, l: 1 };
        }
        t.sort(function(a, b) {
          return a.f - b.f;
        });
        t.push({ s: -1, f: 25001 });
        var l = t[0], r = t[1], i0 = 0, i1 = 1, i22 = 2;
        t[0] = { s: -1, f: l.f + r.f, l, r };
        while (i1 != s - 1) {
          l = t[t[i0].f < t[i22].f ? i0++ : i22++];
          r = t[i0 != i1 && t[i0].f < t[i22].f ? i0++ : i22++];
          t[i1++] = { s: -1, f: l.f + r.f, l, r };
        }
        var maxSym = t2[0].s;
        for (var i2 = 1; i2 < s; ++i2) {
          if (t2[i2].s > maxSym)
            maxSym = t2[i2].s;
        }
        var tr = new u16(maxSym + 1);
        var mbt = ln(t[i1 - 1], tr, 0);
        if (mbt > mb) {
          var i2 = 0, dt = 0;
          var lft = mbt - mb, cst = 1 << lft;
          t2.sort(function(a, b) {
            return tr[b.s] - tr[a.s] || a.f - b.f;
          });
          for (; i2 < s; ++i2) {
            var i2_1 = t2[i2].s;
            if (tr[i2_1] > mb) {
              dt += cst - (1 << mbt - tr[i2_1]);
              tr[i2_1] = mb;
            } else
              break;
          }
          dt >>= lft;
          while (dt > 0) {
            var i2_2 = t2[i2].s;
            if (tr[i2_2] < mb)
              dt -= 1 << mb - tr[i2_2]++ - 1;
            else
              ++i2;
          }
          for (; i2 >= 0 && dt; --i2) {
            var i2_3 = t2[i2].s;
            if (tr[i2_3] == mb) {
              --tr[i2_3];
              ++dt;
            }
          }
          mbt = mb;
        }
        return { t: new u8(tr), l: mbt };
      };
      var ln = function(n, l, d) {
        return n.s == -1 ? Math.max(ln(n.l, l, d + 1), ln(n.r, l, d + 1)) : l[n.s] = d;
      };
      var lc = function(c) {
        var s = c.length;
        while (s && !c[--s])
          ;
        var cl = new u16(++s);
        var cli = 0, cln = c[0], cls = 1;
        var w = function(v) {
          cl[cli++] = v;
        };
        for (var i2 = 1; i2 <= s; ++i2) {
          if (c[i2] == cln && i2 != s)
            ++cls;
          else {
            if (!cln && cls > 2) {
              for (; cls > 138; cls -= 138)
                w(32754);
              if (cls > 2) {
                w(cls > 10 ? cls - 11 << 5 | 28690 : cls - 3 << 5 | 12305);
                cls = 0;
              }
            } else if (cls > 3) {
              w(cln), --cls;
              for (; cls > 6; cls -= 6)
                w(8304);
              if (cls > 2)
                w(cls - 3 << 5 | 8208), cls = 0;
            }
            while (cls--)
              w(cln);
            cls = 1;
            cln = c[i2];
          }
        }
        return { c: cl.subarray(0, cli), n: s };
      };
      var clen = function(cf, cl) {
        var l = 0;
        for (var i2 = 0; i2 < cl.length; ++i2)
          l += cf[i2] * cl[i2];
        return l;
      };
      var wfblk = function(out, pos, dat) {
        var s = dat.length;
        var o = shft(pos + 2);
        out[o] = s & 255;
        out[o + 1] = s >> 8;
        out[o + 2] = out[o] ^ 255;
        out[o + 3] = out[o + 1] ^ 255;
        for (var i2 = 0; i2 < s; ++i2)
          out[o + i2 + 4] = dat[i2];
        return (o + 4 + s) * 8;
      };
      var wblk = function(dat, out, final, syms, lf, df, eb, li, bs, bl, p) {
        wbits(out, p++, final);
        ++lf[256];
        var _a2 = hTree(lf, 15), dlt = _a2.t, mlb = _a2.l;
        var _b2 = hTree(df, 15), ddt = _b2.t, mdb = _b2.l;
        var _c = lc(dlt), lclt = _c.c, nlc = _c.n;
        var _d = lc(ddt), lcdt = _d.c, ndc = _d.n;
        var lcfreq = new u16(19);
        for (var i2 = 0; i2 < lclt.length; ++i2)
          ++lcfreq[lclt[i2] & 31];
        for (var i2 = 0; i2 < lcdt.length; ++i2)
          ++lcfreq[lcdt[i2] & 31];
        var _e = hTree(lcfreq, 7), lct = _e.t, mlcb = _e.l;
        var nlcc = 19;
        for (; nlcc > 4 && !lct[clim[nlcc - 1]]; --nlcc)
          ;
        var flen = bl + 5 << 3;
        var ftlen = clen(lf, flt) + clen(df, fdt) + eb;
        var dtlen = clen(lf, dlt) + clen(df, ddt) + eb + 14 + 3 * nlcc + clen(lcfreq, lct) + 2 * lcfreq[16] + 3 * lcfreq[17] + 7 * lcfreq[18];
        if (bs >= 0 && flen <= ftlen && flen <= dtlen)
          return wfblk(out, p, dat.subarray(bs, bs + bl));
        var lm, ll, dm, dl;
        wbits(out, p, 1 + (dtlen < ftlen)), p += 2;
        if (dtlen < ftlen) {
          lm = hMap(dlt, mlb, 0), ll = dlt, dm = hMap(ddt, mdb, 0), dl = ddt;
          var llm = hMap(lct, mlcb, 0);
          wbits(out, p, nlc - 257);
          wbits(out, p + 5, ndc - 1);
          wbits(out, p + 10, nlcc - 4);
          p += 14;
          for (var i2 = 0; i2 < nlcc; ++i2)
            wbits(out, p + 3 * i2, lct[clim[i2]]);
          p += 3 * nlcc;
          var lcts = [lclt, lcdt];
          for (var it = 0; it < 2; ++it) {
            var clct = lcts[it];
            for (var i2 = 0; i2 < clct.length; ++i2) {
              var len = clct[i2] & 31;
              wbits(out, p, llm[len]), p += lct[len];
              if (len > 15)
                wbits(out, p, clct[i2] >> 5 & 127), p += clct[i2] >> 12;
            }
          }
        } else {
          lm = flm, ll = flt, dm = fdm, dl = fdt;
        }
        for (var i2 = 0; i2 < li; ++i2) {
          var sym = syms[i2];
          if (sym > 255) {
            var len = sym >> 18 & 31;
            wbits16(out, p, lm[len + 257]), p += ll[len + 257];
            if (len > 7)
              wbits(out, p, sym >> 23 & 31), p += fleb[len];
            var dst = sym & 31;
            wbits16(out, p, dm[dst]), p += dl[dst];
            if (dst > 3)
              wbits16(out, p, sym >> 5 & 8191), p += fdeb[dst];
          } else {
            wbits16(out, p, lm[sym]), p += ll[sym];
          }
        }
        wbits16(out, p, lm[256]);
        return p + ll[256];
      };
      var deo = /* @__PURE__ */ new i32([65540, 131080, 131088, 131104, 262176, 1048704, 1048832, 2114560, 2117632]);
      var et = /* @__PURE__ */ new u8(0);
      var dflt = function(dat, lvl, plvl, pre, post, st) {
        var s = st.z || dat.length;
        var o = new u8(pre + s + 5 * (1 + Math.ceil(s / 7e3)) + post);
        var w = o.subarray(pre, o.length - post);
        var lst = st.l;
        var pos = (st.r || 0) & 7;
        if (lvl) {
          if (pos)
            w[0] = st.r >> 3;
          var opt = deo[lvl - 1];
          var n = opt >> 13, c = opt & 8191;
          var msk_1 = (1 << plvl) - 1;
          var prev = st.p || new u16(32768), head = st.h || new u16(msk_1 + 1);
          var bs1_1 = Math.ceil(plvl / 3), bs2_1 = 2 * bs1_1;
          var hsh = function(i3) {
            return (dat[i3] ^ dat[i3 + 1] << bs1_1 ^ dat[i3 + 2] << bs2_1) & msk_1;
          };
          var syms = new i32(25e3);
          var lf = new u16(288), df = new u16(32);
          var lc_1 = 0, eb = 0, i2 = st.i || 0, li = 0, wi = st.w || 0, bs = 0;
          for (; i2 + 2 < s; ++i2) {
            var hv = hsh(i2);
            var imod = i2 & 32767, pimod = head[hv];
            prev[imod] = pimod;
            head[hv] = imod;
            if (wi <= i2) {
              var rem = s - i2;
              if ((lc_1 > 7e3 || li > 24576) && (rem > 423 || !lst)) {
                pos = wblk(dat, w, 0, syms, lf, df, eb, li, bs, i2 - bs, pos);
                li = lc_1 = eb = 0, bs = i2;
                for (var j = 0; j < 286; ++j)
                  lf[j] = 0;
                for (var j = 0; j < 30; ++j)
                  df[j] = 0;
              }
              var l = 2, d = 0, ch_1 = c, dif = imod - pimod & 32767;
              if (rem > 2 && hv == hsh(i2 - dif)) {
                var maxn = Math.min(n, rem) - 1;
                var maxd = Math.min(32767, i2);
                var ml = Math.min(258, rem);
                while (dif <= maxd && --ch_1 && imod != pimod) {
                  if (dat[i2 + l] == dat[i2 + l - dif]) {
                    var nl = 0;
                    for (; nl < ml && dat[i2 + nl] == dat[i2 + nl - dif]; ++nl)
                      ;
                    if (nl > l) {
                      l = nl, d = dif;
                      if (nl > maxn)
                        break;
                      var mmd = Math.min(dif, nl - 2);
                      var md = 0;
                      for (var j = 0; j < mmd; ++j) {
                        var ti = i2 - dif + j & 32767;
                        var pti = prev[ti];
                        var cd = ti - pti & 32767;
                        if (cd > md)
                          md = cd, pimod = ti;
                      }
                    }
                  }
                  imod = pimod, pimod = prev[imod];
                  dif += imod - pimod & 32767;
                }
              }
              if (d) {
                syms[li++] = 268435456 | revfl[l] << 18 | revfd[d];
                var lin = revfl[l] & 31, din = revfd[d] & 31;
                eb += fleb[lin] + fdeb[din];
                ++lf[257 + lin];
                ++df[din];
                wi = i2 + l;
                ++lc_1;
              } else {
                syms[li++] = dat[i2];
                ++lf[dat[i2]];
              }
            }
          }
          for (i2 = Math.max(i2, wi); i2 < s; ++i2) {
            syms[li++] = dat[i2];
            ++lf[dat[i2]];
          }
          pos = wblk(dat, w, lst, syms, lf, df, eb, li, bs, i2 - bs, pos);
          if (!lst) {
            st.r = pos & 7 | w[pos / 8 | 0] << 3;
            pos -= 7;
            st.h = head, st.p = prev, st.i = i2, st.w = wi;
          }
        } else {
          for (var i2 = st.w || 0; i2 < s + lst; i2 += 65535) {
            var e = i2 + 65535;
            if (e >= s) {
              w[pos / 8 | 0] = lst;
              e = s;
            }
            pos = wfblk(w, pos + 1, dat.subarray(i2, e));
          }
          st.i = s;
        }
        return slc(o, 0, pre + shft(pos) + post);
      };
      var crct = /* @__PURE__ */ (function() {
        var t = new Int32Array(256);
        for (var i2 = 0; i2 < 256; ++i2) {
          var c = i2, k = 9;
          while (--k)
            c = (c & 1 && -306674912) ^ c >>> 1;
          t[i2] = c;
        }
        return t;
      })();
      var crc = function() {
        var c = -1;
        return {
          p: function(d) {
            var cr = c;
            for (var i2 = 0; i2 < d.length; ++i2)
              cr = crct[cr & 255 ^ d[i2]] ^ cr >>> 8;
            c = cr;
          },
          d: function() {
            return ~c;
          }
        };
      };
      var adler = function() {
        var a = 1, b = 0;
        return {
          p: function(d) {
            var n = a, m = b;
            var l = d.length | 0;
            for (var i2 = 0; i2 != l; ) {
              var e = Math.min(i2 + 2655, l);
              for (; i2 < e; ++i2)
                m += n += d[i2];
              n = (n & 65535) + 15 * (n >> 16), m = (m & 65535) + 15 * (m >> 16);
            }
            a = n, b = m;
          },
          d: function() {
            a %= 65521, b %= 65521;
            return (a & 255) << 24 | (a & 65280) << 8 | (b & 255) << 8 | b >> 8;
          }
        };
      };
      var dopt = function(dat, opt, pre, post, st) {
        if (!st) {
          st = { l: 1 };
          if (opt.dictionary) {
            var dict = opt.dictionary.subarray(-32768);
            var newDat = new u8(dict.length + dat.length);
            newDat.set(dict);
            newDat.set(dat, dict.length);
            dat = newDat;
            st.w = dict.length;
          }
        }
        return dflt(dat, opt.level == null ? 6 : opt.level, opt.mem == null ? st.l ? Math.ceil(Math.max(8, Math.min(13, Math.log(dat.length))) * 1.5) : 20 : 12 + opt.mem, pre, post, st);
      };
      var mrg = function(a, b) {
        var o = {};
        for (var k in a)
          o[k] = a[k];
        for (var k in b)
          o[k] = b[k];
        return o;
      };
      var wcln = function(fn, fnStr, td2) {
        var dt = fn();
        var st = fn.toString();
        var ks = st.slice(st.indexOf("[") + 1, st.lastIndexOf("]")).replace(/\s+/g, "").split(",");
        for (var i2 = 0; i2 < dt.length; ++i2) {
          var v = dt[i2], k = ks[i2];
          if (typeof v == "function") {
            fnStr += ";" + k + "=";
            var st_1 = v.toString();
            if (v.prototype) {
              if (st_1.indexOf("[native code]") != -1) {
                var spInd = st_1.indexOf(" ", 8) + 1;
                fnStr += st_1.slice(spInd, st_1.indexOf("(", spInd));
              } else {
                fnStr += st_1;
                for (var t in v.prototype)
                  fnStr += ";" + k + ".prototype." + t + "=" + v.prototype[t].toString();
              }
            } else
              fnStr += st_1;
          } else
            td2[k] = v;
        }
        return fnStr;
      };
      var ch = [];
      var cbfs = function(v) {
        var tl = [];
        for (var k in v) {
          if (v[k].buffer) {
            tl.push((v[k] = new v[k].constructor(v[k])).buffer);
          }
        }
        return tl;
      };
      var wrkr = function(fns, init, id, cb) {
        if (!ch[id]) {
          var fnStr = "", td_1 = {}, m = fns.length - 1;
          for (var i2 = 0; i2 < m; ++i2)
            fnStr = wcln(fns[i2], fnStr, td_1);
          ch[id] = { c: wcln(fns[m], fnStr, td_1), e: td_1 };
        }
        var td2 = mrg({}, ch[id].e);
        return (0, node_worker_1.default)(ch[id].c + ";onmessage=function(e){for(var k in e.data)self[k]=e.data[k];onmessage=" + init.toString() + "}", id, td2, cbfs(td2), cb);
      };
      var bInflt = function() {
        return [u8, u16, i32, fleb, fdeb, clim, fl, fd, flrm, fdrm, rev, ec, hMap, max, bits, bits16, shft, slc, err, inflt, inflateSync, pbf, gopt];
      };
      var bDflt = function() {
        return [u8, u16, i32, fleb, fdeb, clim, revfl, revfd, flm, flt, fdm, fdt, rev, deo, et, hMap, wbits, wbits16, hTree, ln, lc, clen, wfblk, wblk, shft, slc, dflt, dopt, deflateSync, pbf];
      };
      var gze = function() {
        return [gzh, gzhl, wbytes, crc, crct];
      };
      var guze = function() {
        return [gzs, gzl];
      };
      var zle = function() {
        return [zlh, wbytes, adler];
      };
      var zule = function() {
        return [zls];
      };
      var pbf = function(msg) {
        return postMessage(msg, [msg.buffer]);
      };
      var gopt = function(o) {
        return o && {
          out: o.size && new u8(o.size),
          dictionary: o.dictionary
        };
      };
      var cbify = function(dat, opts, fns, init, id, cb) {
        var w = wrkr(fns, init, id, function(err2, dat2) {
          w.terminate();
          cb(err2, dat2);
        });
        w.postMessage([dat, opts], opts.consume ? [dat.buffer] : []);
        return function() {
          w.terminate();
        };
      };
      var astrm = function(strm) {
        strm.ondata = function(dat, final) {
          return postMessage([dat, final], [dat.buffer]);
        };
        return function(ev) {
          if (ev.data.length) {
            strm.push(ev.data[0], ev.data[1]);
            postMessage([ev.data[0].length]);
          } else
            strm.flush();
        };
      };
      var astrmify = function(fns, strm, opts, init, id, flush, ext) {
        var t;
        var w = wrkr(fns, init, id, function(err2, dat) {
          if (err2)
            w.terminate(), strm.ondata.call(strm, err2);
          else if (!Array.isArray(dat))
            ext(dat);
          else if (dat.length == 1) {
            strm.queuedSize -= dat[0];
            if (strm.ondrain)
              strm.ondrain(dat[0]);
          } else {
            if (dat[1])
              w.terminate();
            strm.ondata.call(strm, err2, dat[0], dat[1]);
          }
        });
        w.postMessage(opts);
        strm.queuedSize = 0;
        strm.push = function(d, f) {
          if (!strm.ondata)
            err(5);
          if (t)
            strm.ondata(err(4, 0, 1), null, !!f);
          strm.queuedSize += d.length;
          w.postMessage([d, t = f], [d.buffer]);
        };
        strm.terminate = function() {
          w.terminate();
        };
        if (flush) {
          strm.flush = function() {
            w.postMessage([]);
          };
        }
      };
      var b2 = function(d, b) {
        return d[b] | d[b + 1] << 8;
      };
      var b4 = function(d, b) {
        return (d[b] | d[b + 1] << 8 | d[b + 2] << 16 | d[b + 3] << 24) >>> 0;
      };
      var b8 = function(d, b) {
        return b4(d, b) + b4(d, b + 4) * 4294967296;
      };
      var wbytes = function(d, b, v) {
        for (; v; ++b)
          d[b] = v, v >>>= 8;
      };
      var gzh = function(c, o) {
        var fn = o.filename;
        c[0] = 31, c[1] = 139, c[2] = 8, c[8] = o.level < 2 ? 4 : o.level == 9 ? 2 : 0, c[9] = 3;
        if (o.mtime != 0)
          wbytes(c, 4, Math.floor(new Date(o.mtime || Date.now()) / 1e3));
        if (fn) {
          c[3] = 8;
          for (var i2 = 0; i2 <= fn.length; ++i2)
            c[i2 + 10] = fn.charCodeAt(i2);
        }
      };
      var gzs = function(d) {
        if (d[0] != 31 || d[1] != 139 || d[2] != 8)
          err(6, "invalid gzip data");
        var flg = d[3];
        var st = 10;
        if (flg & 4)
          st += (d[10] | d[11] << 8) + 2;
        for (var zs = (flg >> 3 & 1) + (flg >> 4 & 1); zs > 0; zs -= !d[st++])
          ;
        return st + (flg & 2);
      };
      var gzl = function(d) {
        var l = d.length;
        return (d[l - 4] | d[l - 3] << 8 | d[l - 2] << 16 | d[l - 1] << 24) >>> 0;
      };
      var gzhl = function(o) {
        return 10 + (o.filename ? o.filename.length + 1 : 0);
      };
      var zlh = function(c, o) {
        var lv = o.level, fl2 = lv == 0 ? 0 : lv < 6 ? 1 : lv == 9 ? 3 : 2;
        c[0] = 120, c[1] = fl2 << 6 | (o.dictionary && 32);
        c[1] |= 31 - (c[0] << 8 | c[1]) % 31;
        if (o.dictionary) {
          var h = adler();
          h.p(o.dictionary);
          wbytes(c, 2, h.d());
        }
      };
      var zls = function(d, dict) {
        if ((d[0] & 15) != 8 || d[0] >> 4 > 7 || (d[0] << 8 | d[1]) % 31)
          err(6, "invalid zlib data");
        if ((d[1] >> 5 & 1) == +!dict)
          err(6, "invalid zlib data: " + (d[1] & 32 ? "need" : "unexpected") + " dictionary");
        return (d[1] >> 3 & 4) + 2;
      };
      function StrmOpt(opts, cb) {
        if (typeof opts == "function")
          cb = opts, opts = {};
        this.ondata = cb;
        return opts;
      }
      var Deflate = /* @__PURE__ */ (function() {
        function Deflate2(opts, cb) {
          if (typeof opts == "function")
            cb = opts, opts = {};
          this.ondata = cb;
          this.o = opts || {};
          this.s = { l: 0, i: 32768, w: 32768, z: 32768 };
          this.b = new u8(98304);
          if (this.o.dictionary) {
            var dict = this.o.dictionary.subarray(-32768);
            this.b.set(dict, 32768 - dict.length);
            this.s.i = 32768 - dict.length;
          }
        }
        Deflate2.prototype.p = function(c, f) {
          this.ondata(dopt(c, this.o, 0, 0, this.s), f);
        };
        Deflate2.prototype.push = function(chunk, final) {
          if (!this.ondata)
            err(5);
          if (this.s.l)
            err(4);
          var endLen = chunk.length + this.s.z;
          if (endLen > this.b.length) {
            if (endLen > 2 * this.b.length - 32768) {
              var newBuf = new u8(endLen & -32768);
              newBuf.set(this.b.subarray(0, this.s.z));
              this.b = newBuf;
            }
            var split = this.b.length - this.s.z;
            this.b.set(chunk.subarray(0, split), this.s.z);
            this.s.z = this.b.length;
            this.p(this.b, false);
            this.b.set(this.b.subarray(-32768));
            this.b.set(chunk.subarray(split), 32768);
            this.s.z = chunk.length - split + 32768;
            this.s.i = 32766, this.s.w = 32768;
          } else {
            this.b.set(chunk, this.s.z);
            this.s.z += chunk.length;
          }
          this.s.l = final & 1;
          if (this.s.z > this.s.w + 8191 || final) {
            this.p(this.b, final || false);
            this.s.w = this.s.i, this.s.i -= 2;
          }
        };
        Deflate2.prototype.flush = function() {
          if (!this.ondata)
            err(5);
          if (this.s.l)
            err(4);
          this.p(this.b, false);
          this.s.w = this.s.i, this.s.i -= 2;
        };
        return Deflate2;
      })();
      exports.Deflate = Deflate;
      var AsyncDeflate = /* @__PURE__ */ (function() {
        function AsyncDeflate2(opts, cb) {
          astrmify([
            bDflt,
            function() {
              return [astrm, Deflate];
            }
          ], this, StrmOpt.call(this, opts, cb), function(ev) {
            var strm = new Deflate(ev.data);
            onmessage = astrm(strm);
          }, 6, 1);
        }
        return AsyncDeflate2;
      })();
      exports.AsyncDeflate = AsyncDeflate;
      function deflate(data, opts, cb) {
        if (!cb)
          cb = opts, opts = {};
        if (typeof cb != "function")
          err(7);
        return cbify(data, opts, [
          bDflt
        ], function(ev) {
          return pbf(deflateSync(ev.data[0], ev.data[1]));
        }, 0, cb);
      }
      exports.deflate = deflate;
      function deflateSync(data, opts) {
        return dopt(data, opts || {}, 0, 0);
      }
      exports.deflateSync = deflateSync;
      var Inflate = /* @__PURE__ */ (function() {
        function Inflate2(opts, cb) {
          if (typeof opts == "function")
            cb = opts, opts = {};
          this.ondata = cb;
          var dict = opts && opts.dictionary && opts.dictionary.subarray(-32768);
          this.s = { i: 0, b: dict ? dict.length : 0 };
          this.o = new u8(32768);
          this.p = new u8(0);
          if (dict)
            this.o.set(dict);
        }
        Inflate2.prototype.e = function(c) {
          if (!this.ondata)
            err(5);
          if (this.d)
            err(4);
          if (!this.p.length)
            this.p = c;
          else if (c.length) {
            var n = new u8(this.p.length + c.length);
            n.set(this.p), n.set(c, this.p.length), this.p = n;
          }
        };
        Inflate2.prototype.c = function(final) {
          this.s.i = +(this.d = final || false);
          var bts = this.s.b;
          var dt = inflt(this.p, this.s, this.o);
          this.ondata(slc(dt, bts, this.s.b), this.d);
          this.o = slc(dt, this.s.b - 32768), this.s.b = this.o.length;
          this.p = slc(this.p, this.s.p / 8 | 0), this.s.p &= 7;
        };
        Inflate2.prototype.push = function(chunk, final) {
          this.e(chunk), this.c(final);
        };
        return Inflate2;
      })();
      exports.Inflate = Inflate;
      var AsyncInflate = /* @__PURE__ */ (function() {
        function AsyncInflate2(opts, cb) {
          astrmify([
            bInflt,
            function() {
              return [astrm, Inflate];
            }
          ], this, StrmOpt.call(this, opts, cb), function(ev) {
            var strm = new Inflate(ev.data);
            onmessage = astrm(strm);
          }, 7, 0);
        }
        return AsyncInflate2;
      })();
      exports.AsyncInflate = AsyncInflate;
      function inflate(data, opts, cb) {
        if (!cb)
          cb = opts, opts = {};
        if (typeof cb != "function")
          err(7);
        return cbify(data, opts, [
          bInflt
        ], function(ev) {
          return pbf(inflateSync(ev.data[0], gopt(ev.data[1])));
        }, 1, cb);
      }
      exports.inflate = inflate;
      function inflateSync(data, opts) {
        return inflt(data, { i: 2 }, opts && opts.out, opts && opts.dictionary);
      }
      exports.inflateSync = inflateSync;
      var Gzip = /* @__PURE__ */ (function() {
        function Gzip2(opts, cb) {
          this.c = crc();
          this.l = 0;
          this.v = 1;
          Deflate.call(this, opts, cb);
        }
        Gzip2.prototype.push = function(chunk, final) {
          this.c.p(chunk);
          this.l += chunk.length;
          Deflate.prototype.push.call(this, chunk, final);
        };
        Gzip2.prototype.p = function(c, f) {
          var raw = dopt(c, this.o, this.v && gzhl(this.o), f && 8, this.s);
          if (this.v)
            gzh(raw, this.o), this.v = 0;
          if (f)
            wbytes(raw, raw.length - 8, this.c.d()), wbytes(raw, raw.length - 4, this.l);
          this.ondata(raw, f);
        };
        Gzip2.prototype.flush = function() {
          Deflate.prototype.flush.call(this);
        };
        return Gzip2;
      })();
      exports.Gzip = Gzip;
      exports.Compress = Gzip;
      var AsyncGzip = /* @__PURE__ */ (function() {
        function AsyncGzip2(opts, cb) {
          astrmify([
            bDflt,
            gze,
            function() {
              return [astrm, Deflate, Gzip];
            }
          ], this, StrmOpt.call(this, opts, cb), function(ev) {
            var strm = new Gzip(ev.data);
            onmessage = astrm(strm);
          }, 8, 1);
        }
        return AsyncGzip2;
      })();
      exports.AsyncGzip = AsyncGzip;
      exports.AsyncCompress = AsyncGzip;
      function gzip(data, opts, cb) {
        if (!cb)
          cb = opts, opts = {};
        if (typeof cb != "function")
          err(7);
        return cbify(data, opts, [
          bDflt,
          gze,
          function() {
            return [gzipSync];
          }
        ], function(ev) {
          return pbf(gzipSync(ev.data[0], ev.data[1]));
        }, 2, cb);
      }
      exports.gzip = gzip;
      exports.compress = gzip;
      function gzipSync(data, opts) {
        if (!opts)
          opts = {};
        var c = crc(), l = data.length;
        c.p(data);
        var d = dopt(data, opts, gzhl(opts), 8), s = d.length;
        return gzh(d, opts), wbytes(d, s - 8, c.d()), wbytes(d, s - 4, l), d;
      }
      exports.gzipSync = gzipSync;
      exports.compressSync = gzipSync;
      var Gunzip = /* @__PURE__ */ (function() {
        function Gunzip2(opts, cb) {
          this.v = 1;
          this.r = 0;
          Inflate.call(this, opts, cb);
        }
        Gunzip2.prototype.push = function(chunk, final) {
          Inflate.prototype.e.call(this, chunk);
          this.r += chunk.length;
          if (this.v) {
            var p = this.p.subarray(this.v - 1);
            var s = p.length > 3 ? gzs(p) : 4;
            if (s > p.length) {
              if (!final)
                return;
            } else if (this.v > 1 && this.onmember) {
              this.onmember(this.r - p.length);
            }
            this.p = p.subarray(s), this.v = 0;
          }
          Inflate.prototype.c.call(this, final);
          if (this.s.f && !this.s.l && !final) {
            this.v = shft(this.s.p) + 9;
            this.s = { i: 0 };
            this.o = new u8(0);
            this.push(new u8(0), final);
          }
        };
        return Gunzip2;
      })();
      exports.Gunzip = Gunzip;
      var AsyncGunzip = /* @__PURE__ */ (function() {
        function AsyncGunzip2(opts, cb) {
          var _this = this;
          astrmify([
            bInflt,
            guze,
            function() {
              return [astrm, Inflate, Gunzip];
            }
          ], this, StrmOpt.call(this, opts, cb), function(ev) {
            var strm = new Gunzip(ev.data);
            strm.onmember = function(offset) {
              return postMessage(offset);
            };
            onmessage = astrm(strm);
          }, 9, 0, function(offset) {
            return _this.onmember && _this.onmember(offset);
          });
        }
        return AsyncGunzip2;
      })();
      exports.AsyncGunzip = AsyncGunzip;
      function gunzip(data, opts, cb) {
        if (!cb)
          cb = opts, opts = {};
        if (typeof cb != "function")
          err(7);
        return cbify(data, opts, [
          bInflt,
          guze,
          function() {
            return [gunzipSync];
          }
        ], function(ev) {
          return pbf(gunzipSync(ev.data[0], ev.data[1]));
        }, 3, cb);
      }
      exports.gunzip = gunzip;
      function gunzipSync(data, opts) {
        var st = gzs(data);
        if (st + 8 > data.length)
          err(6, "invalid gzip data");
        return inflt(data.subarray(st, -8), { i: 2 }, opts && opts.out || new u8(gzl(data)), opts && opts.dictionary);
      }
      exports.gunzipSync = gunzipSync;
      var Zlib = /* @__PURE__ */ (function() {
        function Zlib2(opts, cb) {
          this.c = adler();
          this.v = 1;
          Deflate.call(this, opts, cb);
        }
        Zlib2.prototype.push = function(chunk, final) {
          this.c.p(chunk);
          Deflate.prototype.push.call(this, chunk, final);
        };
        Zlib2.prototype.p = function(c, f) {
          var raw = dopt(c, this.o, this.v && (this.o.dictionary ? 6 : 2), f && 4, this.s);
          if (this.v)
            zlh(raw, this.o), this.v = 0;
          if (f)
            wbytes(raw, raw.length - 4, this.c.d());
          this.ondata(raw, f);
        };
        Zlib2.prototype.flush = function() {
          Deflate.prototype.flush.call(this);
        };
        return Zlib2;
      })();
      exports.Zlib = Zlib;
      var AsyncZlib = /* @__PURE__ */ (function() {
        function AsyncZlib2(opts, cb) {
          astrmify([
            bDflt,
            zle,
            function() {
              return [astrm, Deflate, Zlib];
            }
          ], this, StrmOpt.call(this, opts, cb), function(ev) {
            var strm = new Zlib(ev.data);
            onmessage = astrm(strm);
          }, 10, 1);
        }
        return AsyncZlib2;
      })();
      exports.AsyncZlib = AsyncZlib;
      function zlib(data, opts, cb) {
        if (!cb)
          cb = opts, opts = {};
        if (typeof cb != "function")
          err(7);
        return cbify(data, opts, [
          bDflt,
          zle,
          function() {
            return [zlibSync];
          }
        ], function(ev) {
          return pbf(zlibSync(ev.data[0], ev.data[1]));
        }, 4, cb);
      }
      exports.zlib = zlib;
      function zlibSync(data, opts) {
        if (!opts)
          opts = {};
        var a = adler();
        a.p(data);
        var d = dopt(data, opts, opts.dictionary ? 6 : 2, 4);
        return zlh(d, opts), wbytes(d, d.length - 4, a.d()), d;
      }
      exports.zlibSync = zlibSync;
      var Unzlib = /* @__PURE__ */ (function() {
        function Unzlib2(opts, cb) {
          Inflate.call(this, opts, cb);
          this.v = opts && opts.dictionary ? 2 : 1;
        }
        Unzlib2.prototype.push = function(chunk, final) {
          Inflate.prototype.e.call(this, chunk);
          if (this.v) {
            if (this.p.length < 6 && !final)
              return;
            this.p = this.p.subarray(zls(this.p, this.v - 1)), this.v = 0;
          }
          if (final) {
            if (this.p.length < 4)
              err(6, "invalid zlib data");
            this.p = this.p.subarray(0, -4);
          }
          Inflate.prototype.c.call(this, final);
        };
        return Unzlib2;
      })();
      exports.Unzlib = Unzlib;
      var AsyncUnzlib = /* @__PURE__ */ (function() {
        function AsyncUnzlib2(opts, cb) {
          astrmify([
            bInflt,
            zule,
            function() {
              return [astrm, Inflate, Unzlib];
            }
          ], this, StrmOpt.call(this, opts, cb), function(ev) {
            var strm = new Unzlib(ev.data);
            onmessage = astrm(strm);
          }, 11, 0);
        }
        return AsyncUnzlib2;
      })();
      exports.AsyncUnzlib = AsyncUnzlib;
      function unzlib(data, opts, cb) {
        if (!cb)
          cb = opts, opts = {};
        if (typeof cb != "function")
          err(7);
        return cbify(data, opts, [
          bInflt,
          zule,
          function() {
            return [unzlibSync];
          }
        ], function(ev) {
          return pbf(unzlibSync(ev.data[0], gopt(ev.data[1])));
        }, 5, cb);
      }
      exports.unzlib = unzlib;
      function unzlibSync(data, opts) {
        return inflt(data.subarray(zls(data, opts && opts.dictionary), -4), { i: 2 }, opts && opts.out, opts && opts.dictionary);
      }
      exports.unzlibSync = unzlibSync;
      var Decompress = /* @__PURE__ */ (function() {
        function Decompress2(opts, cb) {
          this.o = StrmOpt.call(this, opts, cb) || {};
          this.G = Gunzip;
          this.I = Inflate;
          this.Z = Unzlib;
        }
        Decompress2.prototype.i = function() {
          var _this = this;
          this.s.ondata = function(dat, final) {
            _this.ondata(dat, final);
          };
        };
        Decompress2.prototype.push = function(chunk, final) {
          if (!this.ondata)
            err(5);
          if (!this.s) {
            if (this.p && this.p.length) {
              var n = new u8(this.p.length + chunk.length);
              n.set(this.p), n.set(chunk, this.p.length);
            } else
              this.p = chunk;
            if (this.p.length > 2) {
              this.s = this.p[0] == 31 && this.p[1] == 139 && this.p[2] == 8 ? new this.G(this.o) : (this.p[0] & 15) != 8 || this.p[0] >> 4 > 7 || (this.p[0] << 8 | this.p[1]) % 31 ? new this.I(this.o) : new this.Z(this.o);
              this.i();
              this.s.push(this.p, final);
              this.p = null;
            }
          } else
            this.s.push(chunk, final);
        };
        return Decompress2;
      })();
      exports.Decompress = Decompress;
      var AsyncDecompress = /* @__PURE__ */ (function() {
        function AsyncDecompress2(opts, cb) {
          Decompress.call(this, opts, cb);
          this.queuedSize = 0;
          this.G = AsyncGunzip;
          this.I = AsyncInflate;
          this.Z = AsyncUnzlib;
        }
        AsyncDecompress2.prototype.i = function() {
          var _this = this;
          this.s.ondata = function(err2, dat, final) {
            _this.ondata(err2, dat, final);
          };
          this.s.ondrain = function(size) {
            _this.queuedSize -= size;
            if (_this.ondrain)
              _this.ondrain(size);
          };
        };
        AsyncDecompress2.prototype.push = function(chunk, final) {
          this.queuedSize += chunk.length;
          Decompress.prototype.push.call(this, chunk, final);
        };
        return AsyncDecompress2;
      })();
      exports.AsyncDecompress = AsyncDecompress;
      function decompress(data, opts, cb) {
        if (!cb)
          cb = opts, opts = {};
        if (typeof cb != "function")
          err(7);
        return data[0] == 31 && data[1] == 139 && data[2] == 8 ? gunzip(data, opts, cb) : (data[0] & 15) != 8 || data[0] >> 4 > 7 || (data[0] << 8 | data[1]) % 31 ? inflate(data, opts, cb) : unzlib(data, opts, cb);
      }
      exports.decompress = decompress;
      function decompressSync(data, opts) {
        return data[0] == 31 && data[1] == 139 && data[2] == 8 ? gunzipSync(data, opts) : (data[0] & 15) != 8 || data[0] >> 4 > 7 || (data[0] << 8 | data[1]) % 31 ? inflateSync(data, opts) : unzlibSync(data, opts);
      }
      exports.decompressSync = decompressSync;
      var fltn = function(d, p, t, o) {
        for (var k in d) {
          var val = d[k], n = p + k, op = o;
          if (Array.isArray(val))
            op = mrg(o, val[1]), val = val[0];
          if (val instanceof u8)
            t[n] = [val, op];
          else {
            t[n += "/"] = [new u8(0), op];
            fltn(val, n, t, o);
          }
        }
      };
      var te = typeof TextEncoder != "undefined" && /* @__PURE__ */ new TextEncoder();
      var td = typeof TextDecoder != "undefined" && /* @__PURE__ */ new TextDecoder();
      var tds = 0;
      try {
        td.decode(et, { stream: true });
        tds = 1;
      } catch (e) {
      }
      var dutf8 = function(d) {
        for (var r = "", i2 = 0; ; ) {
          var c = d[i2++];
          var eb = (c > 127) + (c > 223) + (c > 239);
          if (i2 + eb > d.length)
            return { s: r, r: slc(d, i2 - 1) };
          if (!eb)
            r += String.fromCharCode(c);
          else if (eb == 3) {
            c = ((c & 15) << 18 | (d[i2++] & 63) << 12 | (d[i2++] & 63) << 6 | d[i2++] & 63) - 65536, r += String.fromCharCode(55296 | c >> 10, 56320 | c & 1023);
          } else if (eb & 1)
            r += String.fromCharCode((c & 31) << 6 | d[i2++] & 63);
          else
            r += String.fromCharCode((c & 15) << 12 | (d[i2++] & 63) << 6 | d[i2++] & 63);
        }
      };
      var DecodeUTF8 = /* @__PURE__ */ (function() {
        function DecodeUTF82(cb) {
          this.ondata = cb;
          if (tds)
            this.t = new TextDecoder();
          else
            this.p = et;
        }
        DecodeUTF82.prototype.push = function(chunk, final) {
          if (!this.ondata)
            err(5);
          final = !!final;
          if (this.t) {
            this.ondata(this.t.decode(chunk, { stream: true }), final);
            if (final) {
              if (this.t.decode().length)
                err(8);
              this.t = null;
            }
            return;
          }
          if (!this.p)
            err(4);
          var dat = new u8(this.p.length + chunk.length);
          dat.set(this.p);
          dat.set(chunk, this.p.length);
          var _a2 = dutf8(dat), s = _a2.s, r = _a2.r;
          if (final) {
            if (r.length)
              err(8);
            this.p = null;
          } else
            this.p = r;
          this.ondata(s, final);
        };
        return DecodeUTF82;
      })();
      exports.DecodeUTF8 = DecodeUTF8;
      var EncodeUTF8 = /* @__PURE__ */ (function() {
        function EncodeUTF82(cb) {
          this.ondata = cb;
        }
        EncodeUTF82.prototype.push = function(chunk, final) {
          if (!this.ondata)
            err(5);
          if (this.d)
            err(4);
          this.ondata(strToU8(chunk), this.d = final || false);
        };
        return EncodeUTF82;
      })();
      exports.EncodeUTF8 = EncodeUTF8;
      function strToU8(str, latin1) {
        if (latin1) {
          var ar_1 = new u8(str.length);
          for (var i2 = 0; i2 < str.length; ++i2)
            ar_1[i2] = str.charCodeAt(i2);
          return ar_1;
        }
        if (te)
          return te.encode(str);
        var l = str.length;
        var ar = new u8(str.length + (str.length >> 1));
        var ai = 0;
        var w = function(v) {
          ar[ai++] = v;
        };
        for (var i2 = 0; i2 < l; ++i2) {
          if (ai + 5 > ar.length) {
            var n = new u8(ai + 8 + (l - i2 << 1));
            n.set(ar);
            ar = n;
          }
          var c = str.charCodeAt(i2);
          if (c < 128 || latin1)
            w(c);
          else if (c < 2048)
            w(192 | c >> 6), w(128 | c & 63);
          else if (c > 55295 && c < 57344)
            c = 65536 + (c & 1023 << 10) | str.charCodeAt(++i2) & 1023, w(240 | c >> 18), w(128 | c >> 12 & 63), w(128 | c >> 6 & 63), w(128 | c & 63);
          else
            w(224 | c >> 12), w(128 | c >> 6 & 63), w(128 | c & 63);
        }
        return slc(ar, 0, ai);
      }
      exports.strToU8 = strToU8;
      function strFromU8(dat, latin1) {
        if (latin1) {
          var r = "";
          for (var i2 = 0; i2 < dat.length; i2 += 16384)
            r += String.fromCharCode.apply(null, dat.subarray(i2, i2 + 16384));
          return r;
        } else if (td) {
          return td.decode(dat);
        } else {
          var _a2 = dutf8(dat), s = _a2.s, r = _a2.r;
          if (r.length)
            err(8);
          return s;
        }
      }
      exports.strFromU8 = strFromU8;
      var dbf = function(l) {
        return l == 1 ? 3 : l < 6 ? 2 : l == 9 ? 1 : 0;
      };
      var slzh = function(d, b) {
        return b + 30 + b2(d, b + 26) + b2(d, b + 28);
      };
      var zh = function(d, b, z) {
        var fnl = b2(d, b + 28), fn = strFromU8(d.subarray(b + 46, b + 46 + fnl), !(b2(d, b + 8) & 2048)), es = b + 46 + fnl, bs = b4(d, b + 20);
        var _a2 = z && bs == 4294967295 ? z64e(d, es) : [bs, b4(d, b + 24), b4(d, b + 42)], sc = _a2[0], su = _a2[1], off = _a2[2];
        return [b2(d, b + 10), sc, su, fn, es + b2(d, b + 30) + b2(d, b + 32), off];
      };
      var z64e = function(d, b) {
        for (; b2(d, b) != 1; b += 4 + b2(d, b + 2))
          ;
        return [b8(d, b + 12), b8(d, b + 4), b8(d, b + 20)];
      };
      var exfl = function(ex) {
        var le = 0;
        if (ex) {
          for (var k in ex) {
            var l = ex[k].length;
            if (l > 65535)
              err(9);
            le += l + 4;
          }
        }
        return le;
      };
      var wzh = function(d, b, f, fn, u, c, ce, co) {
        var fl2 = fn.length, ex = f.extra, col = co && co.length;
        var exl = exfl(ex);
        wbytes(d, b, ce != null ? 33639248 : 67324752), b += 4;
        if (ce != null)
          d[b++] = 20, d[b++] = f.os;
        d[b] = 20, b += 2;
        d[b++] = f.flag << 1 | (c < 0 && 8), d[b++] = u && 8;
        d[b++] = f.compression & 255, d[b++] = f.compression >> 8;
        var dt = new Date(f.mtime == null ? Date.now() : f.mtime), y = dt.getFullYear() - 1980;
        if (y < 0 || y > 119)
          err(10);
        wbytes(d, b, y << 25 | dt.getMonth() + 1 << 21 | dt.getDate() << 16 | dt.getHours() << 11 | dt.getMinutes() << 5 | dt.getSeconds() >> 1), b += 4;
        if (c != -1) {
          wbytes(d, b, f.crc);
          wbytes(d, b + 4, c < 0 ? -c - 2 : c);
          wbytes(d, b + 8, f.size);
        }
        wbytes(d, b + 12, fl2);
        wbytes(d, b + 14, exl), b += 16;
        if (ce != null) {
          wbytes(d, b, col);
          wbytes(d, b + 6, f.attrs);
          wbytes(d, b + 10, ce), b += 14;
        }
        d.set(fn, b);
        b += fl2;
        if (exl) {
          for (var k in ex) {
            var exf = ex[k], l = exf.length;
            wbytes(d, b, +k);
            wbytes(d, b + 2, l);
            d.set(exf, b + 4), b += 4 + l;
          }
        }
        if (col)
          d.set(co, b), b += col;
        return b;
      };
      var wzf = function(o, b, c, d, e) {
        wbytes(o, b, 101010256);
        wbytes(o, b + 8, c);
        wbytes(o, b + 10, c);
        wbytes(o, b + 12, d);
        wbytes(o, b + 16, e);
      };
      var ZipPassThrough = /* @__PURE__ */ (function() {
        function ZipPassThrough2(filename) {
          this.filename = filename;
          this.c = crc();
          this.size = 0;
          this.compression = 0;
        }
        ZipPassThrough2.prototype.process = function(chunk, final) {
          this.ondata(null, chunk, final);
        };
        ZipPassThrough2.prototype.push = function(chunk, final) {
          if (!this.ondata)
            err(5);
          this.c.p(chunk);
          this.size += chunk.length;
          if (final)
            this.crc = this.c.d();
          this.process(chunk, final || false);
        };
        return ZipPassThrough2;
      })();
      exports.ZipPassThrough = ZipPassThrough;
      var ZipDeflate = /* @__PURE__ */ (function() {
        function ZipDeflate2(filename, opts) {
          var _this = this;
          if (!opts)
            opts = {};
          ZipPassThrough.call(this, filename);
          this.d = new Deflate(opts, function(dat, final) {
            _this.ondata(null, dat, final);
          });
          this.compression = 8;
          this.flag = dbf(opts.level);
        }
        ZipDeflate2.prototype.process = function(chunk, final) {
          try {
            this.d.push(chunk, final);
          } catch (e) {
            this.ondata(e, null, final);
          }
        };
        ZipDeflate2.prototype.push = function(chunk, final) {
          ZipPassThrough.prototype.push.call(this, chunk, final);
        };
        return ZipDeflate2;
      })();
      exports.ZipDeflate = ZipDeflate;
      var AsyncZipDeflate = /* @__PURE__ */ (function() {
        function AsyncZipDeflate2(filename, opts) {
          var _this = this;
          if (!opts)
            opts = {};
          ZipPassThrough.call(this, filename);
          this.d = new AsyncDeflate(opts, function(err2, dat, final) {
            _this.ondata(err2, dat, final);
          });
          this.compression = 8;
          this.flag = dbf(opts.level);
          this.terminate = this.d.terminate;
        }
        AsyncZipDeflate2.prototype.process = function(chunk, final) {
          this.d.push(chunk, final);
        };
        AsyncZipDeflate2.prototype.push = function(chunk, final) {
          ZipPassThrough.prototype.push.call(this, chunk, final);
        };
        return AsyncZipDeflate2;
      })();
      exports.AsyncZipDeflate = AsyncZipDeflate;
      var Zip = /* @__PURE__ */ (function() {
        function Zip2(cb) {
          this.ondata = cb;
          this.u = [];
          this.d = 1;
        }
        Zip2.prototype.add = function(file) {
          var _this = this;
          if (!this.ondata)
            err(5);
          if (this.d & 2)
            this.ondata(err(4 + (this.d & 1) * 8, 0, 1), null, false);
          else {
            var f = strToU8(file.filename), fl_1 = f.length;
            var com = file.comment, o = com && strToU8(com);
            var u = fl_1 != file.filename.length || o && com.length != o.length;
            var hl_1 = fl_1 + exfl(file.extra) + 30;
            if (fl_1 > 65535)
              this.ondata(err(11, 0, 1), null, false);
            var header = new u8(hl_1);
            wzh(header, 0, file, f, u, -1);
            var chks_1 = [header];
            var pAll_1 = function() {
              for (var _i = 0, chks_2 = chks_1; _i < chks_2.length; _i++) {
                var chk = chks_2[_i];
                _this.ondata(null, chk, false);
              }
              chks_1 = [];
            };
            var tr_1 = this.d;
            this.d = 0;
            var ind_1 = this.u.length;
            var uf_1 = mrg(file, {
              f,
              u,
              o,
              t: function() {
                if (file.terminate)
                  file.terminate();
              },
              r: function() {
                pAll_1();
                if (tr_1) {
                  var nxt = _this.u[ind_1 + 1];
                  if (nxt)
                    nxt.r();
                  else
                    _this.d = 1;
                }
                tr_1 = 1;
              }
            });
            var cl_1 = 0;
            file.ondata = function(err2, dat, final) {
              if (err2) {
                _this.ondata(err2, dat, final);
                _this.terminate();
              } else {
                cl_1 += dat.length;
                chks_1.push(dat);
                if (final) {
                  var dd = new u8(16);
                  wbytes(dd, 0, 134695760);
                  wbytes(dd, 4, file.crc);
                  wbytes(dd, 8, cl_1);
                  wbytes(dd, 12, file.size);
                  chks_1.push(dd);
                  uf_1.c = cl_1, uf_1.b = hl_1 + cl_1 + 16, uf_1.crc = file.crc, uf_1.size = file.size;
                  if (tr_1)
                    uf_1.r();
                  tr_1 = 1;
                } else if (tr_1)
                  pAll_1();
              }
            };
            this.u.push(uf_1);
          }
        };
        Zip2.prototype.end = function() {
          var _this = this;
          if (this.d & 2) {
            this.ondata(err(4 + (this.d & 1) * 8, 0, 1), null, true);
            return;
          }
          if (this.d)
            this.e();
          else
            this.u.push({
              r: function() {
                if (!(_this.d & 1))
                  return;
                _this.u.splice(-1, 1);
                _this.e();
              },
              t: function() {
              }
            });
          this.d = 3;
        };
        Zip2.prototype.e = function() {
          var bt = 0, l = 0, tl = 0;
          for (var _i = 0, _a2 = this.u; _i < _a2.length; _i++) {
            var f = _a2[_i];
            tl += 46 + f.f.length + exfl(f.extra) + (f.o ? f.o.length : 0);
          }
          var out = new u8(tl + 22);
          for (var _b2 = 0, _c = this.u; _b2 < _c.length; _b2++) {
            var f = _c[_b2];
            wzh(out, bt, f, f.f, f.u, -f.c - 2, l, f.o);
            bt += 46 + f.f.length + exfl(f.extra) + (f.o ? f.o.length : 0), l += f.b;
          }
          wzf(out, bt, this.u.length, tl, l);
          this.ondata(null, out, true);
          this.d = 2;
        };
        Zip2.prototype.terminate = function() {
          for (var _i = 0, _a2 = this.u; _i < _a2.length; _i++) {
            var f = _a2[_i];
            f.t();
          }
          this.d = 2;
        };
        return Zip2;
      })();
      exports.Zip = Zip;
      function zip(data, opts, cb) {
        if (!cb)
          cb = opts, opts = {};
        if (typeof cb != "function")
          err(7);
        var r = {};
        fltn(data, "", r, opts);
        var k = Object.keys(r);
        var lft = k.length, o = 0, tot = 0;
        var slft = lft, files = new Array(lft);
        var term = [];
        var tAll = function() {
          for (var i3 = 0; i3 < term.length; ++i3)
            term[i3]();
        };
        var cbd = function(a, b) {
          mt(function() {
            cb(a, b);
          });
        };
        mt(function() {
          cbd = cb;
        });
        var cbf = function() {
          var out = new u8(tot + 22), oe = o, cdl = tot - o;
          tot = 0;
          for (var i3 = 0; i3 < slft; ++i3) {
            var f = files[i3];
            try {
              var l = f.c.length;
              wzh(out, tot, f, f.f, f.u, l);
              var badd = 30 + f.f.length + exfl(f.extra);
              var loc = tot + badd;
              out.set(f.c, loc);
              wzh(out, o, f, f.f, f.u, l, tot, f.m), o += 16 + badd + (f.m ? f.m.length : 0), tot = loc + l;
            } catch (e) {
              return cbd(e, null);
            }
          }
          wzf(out, o, files.length, cdl, oe);
          cbd(null, out);
        };
        if (!lft)
          cbf();
        var _loop_1 = function(i3) {
          var fn = k[i3];
          var _a2 = r[fn], file = _a2[0], p = _a2[1];
          var c = crc(), size = file.length;
          c.p(file);
          var f = strToU8(fn), s = f.length;
          var com = p.comment, m = com && strToU8(com), ms = m && m.length;
          var exl = exfl(p.extra);
          var compression = p.level == 0 ? 0 : 8;
          var cbl = function(e, d) {
            if (e) {
              tAll();
              cbd(e, null);
            } else {
              var l = d.length;
              files[i3] = mrg(p, {
                size,
                crc: c.d(),
                c: d,
                f,
                m,
                u: s != fn.length || m && com.length != ms,
                compression
              });
              o += 30 + s + exl + l;
              tot += 76 + 2 * (s + exl) + (ms || 0) + l;
              if (!--lft)
                cbf();
            }
          };
          if (s > 65535)
            cbl(err(11, 0, 1), null);
          if (!compression)
            cbl(null, file);
          else if (size < 16e4) {
            try {
              cbl(null, deflateSync(file, p));
            } catch (e) {
              cbl(e, null);
            }
          } else
            term.push(deflate(file, p, cbl));
        };
        for (var i2 = 0; i2 < slft; ++i2) {
          _loop_1(i2);
        }
        return tAll;
      }
      exports.zip = zip;
      function zipSync(data, opts) {
        if (!opts)
          opts = {};
        var r = {};
        var files = [];
        fltn(data, "", r, opts);
        var o = 0;
        var tot = 0;
        for (var fn in r) {
          var _a2 = r[fn], file = _a2[0], p = _a2[1];
          var compression = p.level == 0 ? 0 : 8;
          var f = strToU8(fn), s = f.length;
          var com = p.comment, m = com && strToU8(com), ms = m && m.length;
          var exl = exfl(p.extra);
          if (s > 65535)
            err(11);
          var d = compression ? deflateSync(file, p) : file, l = d.length;
          var c = crc();
          c.p(file);
          files.push(mrg(p, {
            size: file.length,
            crc: c.d(),
            c: d,
            f,
            m,
            u: s != fn.length || m && com.length != ms,
            o,
            compression
          }));
          o += 30 + s + exl + l;
          tot += 76 + 2 * (s + exl) + (ms || 0) + l;
        }
        var out = new u8(tot + 22), oe = o, cdl = tot - o;
        for (var i2 = 0; i2 < files.length; ++i2) {
          var f = files[i2];
          wzh(out, f.o, f, f.f, f.u, f.c.length);
          var badd = 30 + f.f.length + exfl(f.extra);
          out.set(f.c, f.o + badd);
          wzh(out, o, f, f.f, f.u, f.c.length, f.o, f.m), o += 16 + badd + (f.m ? f.m.length : 0);
        }
        wzf(out, o, files.length, cdl, oe);
        return out;
      }
      exports.zipSync = zipSync;
      var UnzipPassThrough = /* @__PURE__ */ (function() {
        function UnzipPassThrough2() {
        }
        UnzipPassThrough2.prototype.push = function(data, final) {
          this.ondata(null, data, final);
        };
        UnzipPassThrough2.compression = 0;
        return UnzipPassThrough2;
      })();
      exports.UnzipPassThrough = UnzipPassThrough;
      var UnzipInflate = /* @__PURE__ */ (function() {
        function UnzipInflate2() {
          var _this = this;
          this.i = new Inflate(function(dat, final) {
            _this.ondata(null, dat, final);
          });
        }
        UnzipInflate2.prototype.push = function(data, final) {
          try {
            this.i.push(data, final);
          } catch (e) {
            this.ondata(e, null, final);
          }
        };
        UnzipInflate2.compression = 8;
        return UnzipInflate2;
      })();
      exports.UnzipInflate = UnzipInflate;
      var AsyncUnzipInflate = /* @__PURE__ */ (function() {
        function AsyncUnzipInflate2(_, sz) {
          var _this = this;
          if (sz < 32e4) {
            this.i = new Inflate(function(dat, final) {
              _this.ondata(null, dat, final);
            });
          } else {
            this.i = new AsyncInflate(function(err2, dat, final) {
              _this.ondata(err2, dat, final);
            });
            this.terminate = this.i.terminate;
          }
        }
        AsyncUnzipInflate2.prototype.push = function(data, final) {
          if (this.i.terminate)
            data = slc(data, 0);
          this.i.push(data, final);
        };
        AsyncUnzipInflate2.compression = 8;
        return AsyncUnzipInflate2;
      })();
      exports.AsyncUnzipInflate = AsyncUnzipInflate;
      var Unzip = /* @__PURE__ */ (function() {
        function Unzip2(cb) {
          this.onfile = cb;
          this.k = [];
          this.o = {
            0: UnzipPassThrough
          };
          this.p = et;
        }
        Unzip2.prototype.push = function(chunk, final) {
          var _this = this;
          if (!this.onfile)
            err(5);
          if (!this.p)
            err(4);
          if (this.c > 0) {
            var len = Math.min(this.c, chunk.length);
            var toAdd = chunk.subarray(0, len);
            this.c -= len;
            if (this.d)
              this.d.push(toAdd, !this.c);
            else
              this.k[0].push(toAdd);
            chunk = chunk.subarray(len);
            if (chunk.length)
              return this.push(chunk, final);
          } else {
            var f = 0, i2 = 0, is = void 0, buf = void 0;
            if (!this.p.length)
              buf = chunk;
            else if (!chunk.length)
              buf = this.p;
            else {
              buf = new u8(this.p.length + chunk.length);
              buf.set(this.p), buf.set(chunk, this.p.length);
            }
            var l = buf.length, oc = this.c, add = oc && this.d;
            var _loop_2 = function() {
              var _a2;
              var sig = b4(buf, i2);
              if (sig == 67324752) {
                f = 1, is = i2;
                this_1.d = null;
                this_1.c = 0;
                var bf = b2(buf, i2 + 6), cmp_1 = b2(buf, i2 + 8), u = bf & 2048, dd = bf & 8, fnl = b2(buf, i2 + 26), es = b2(buf, i2 + 28);
                if (l > i2 + 30 + fnl + es) {
                  var chks_3 = [];
                  this_1.k.unshift(chks_3);
                  f = 2;
                  var sc_1 = b4(buf, i2 + 18), su_1 = b4(buf, i2 + 22);
                  var fn_1 = strFromU8(buf.subarray(i2 + 30, i2 += 30 + fnl), !u);
                  if (sc_1 == 4294967295) {
                    _a2 = dd ? [-2] : z64e(buf, i2), sc_1 = _a2[0], su_1 = _a2[1];
                  } else if (dd)
                    sc_1 = -1;
                  i2 += es;
                  this_1.c = sc_1;
                  var d_1;
                  var file_1 = {
                    name: fn_1,
                    compression: cmp_1,
                    start: function() {
                      if (!file_1.ondata)
                        err(5);
                      if (!sc_1)
                        file_1.ondata(null, et, true);
                      else {
                        var ctr = _this.o[cmp_1];
                        if (!ctr)
                          file_1.ondata(err(14, "unknown compression type " + cmp_1, 1), null, false);
                        d_1 = sc_1 < 0 ? new ctr(fn_1) : new ctr(fn_1, sc_1, su_1);
                        d_1.ondata = function(err2, dat3, final2) {
                          file_1.ondata(err2, dat3, final2);
                        };
                        for (var _i = 0, chks_4 = chks_3; _i < chks_4.length; _i++) {
                          var dat2 = chks_4[_i];
                          d_1.push(dat2, false);
                        }
                        if (_this.k[0] == chks_3 && _this.c)
                          _this.d = d_1;
                        else
                          d_1.push(et, true);
                      }
                    },
                    terminate: function() {
                      if (d_1 && d_1.terminate)
                        d_1.terminate();
                    }
                  };
                  if (sc_1 >= 0)
                    file_1.size = sc_1, file_1.originalSize = su_1;
                  this_1.onfile(file_1);
                }
                return "break";
              } else if (oc) {
                if (sig == 134695760) {
                  is = i2 += 12 + (oc == -2 && 8), f = 3, this_1.c = 0;
                  return "break";
                } else if (sig == 33639248) {
                  is = i2 -= 4, f = 3, this_1.c = 0;
                  return "break";
                }
              }
            };
            var this_1 = this;
            for (; i2 < l - 4; ++i2) {
              var state_1 = _loop_2();
              if (state_1 === "break")
                break;
            }
            this.p = et;
            if (oc < 0) {
              var dat = f ? buf.subarray(0, is - 12 - (oc == -2 && 8) - (b4(buf, is - 16) == 134695760 && 4)) : buf.subarray(0, i2);
              if (add)
                add.push(dat, !!f);
              else
                this.k[+(f == 2)].push(dat);
            }
            if (f & 2)
              return this.push(buf.subarray(i2), final);
            this.p = buf.subarray(i2);
          }
          if (final) {
            if (this.c)
              err(13);
            this.p = null;
          }
        };
        Unzip2.prototype.register = function(decoder) {
          this.o[decoder.compression] = decoder;
        };
        return Unzip2;
      })();
      exports.Unzip = Unzip;
      var mt = typeof queueMicrotask == "function" ? queueMicrotask : typeof setTimeout == "function" ? setTimeout : function(fn) {
        fn();
      };
      function unzip(data, opts, cb) {
        if (!cb)
          cb = opts, opts = {};
        if (typeof cb != "function")
          err(7);
        var term = [];
        var tAll = function() {
          for (var i3 = 0; i3 < term.length; ++i3)
            term[i3]();
        };
        var files = {};
        var cbd = function(a, b) {
          mt(function() {
            cb(a, b);
          });
        };
        mt(function() {
          cbd = cb;
        });
        var e = data.length - 22;
        for (; b4(data, e) != 101010256; --e) {
          if (!e || data.length - e > 65558) {
            cbd(err(13, 0, 1), null);
            return tAll;
          }
        }
        ;
        var lft = b2(data, e + 8);
        if (lft) {
          var c = lft;
          var o = b4(data, e + 16);
          var z = o == 4294967295 || c == 65535;
          if (z) {
            var ze = b4(data, e - 12);
            z = b4(data, ze) == 101075792;
            if (z) {
              c = lft = b4(data, ze + 32);
              o = b4(data, ze + 48);
            }
          }
          var fltr = opts && opts.filter;
          var _loop_3 = function(i3) {
            var _a2 = zh(data, o, z), c_1 = _a2[0], sc = _a2[1], su = _a2[2], fn = _a2[3], no = _a2[4], off = _a2[5], b = slzh(data, off);
            o = no;
            var cbl = function(e2, d) {
              if (e2) {
                tAll();
                cbd(e2, null);
              } else {
                if (d)
                  files[fn] = d;
                if (!--lft)
                  cbd(null, files);
              }
            };
            if (!fltr || fltr({
              name: fn,
              size: sc,
              originalSize: su,
              compression: c_1
            })) {
              if (!c_1)
                cbl(null, slc(data, b, b + sc));
              else if (c_1 == 8) {
                var infl = data.subarray(b, b + sc);
                if (su < 524288 || sc > 0.8 * su) {
                  try {
                    cbl(null, inflateSync(infl, { out: new u8(su) }));
                  } catch (e2) {
                    cbl(e2, null);
                  }
                } else
                  term.push(inflate(infl, { size: su }, cbl));
              } else
                cbl(err(14, "unknown compression type " + c_1, 1), null);
            } else
              cbl(null, null);
          };
          for (var i2 = 0; i2 < c; ++i2) {
            _loop_3(i2);
          }
        } else
          cbd(null, {});
        return tAll;
      }
      exports.unzip = unzip;
      function unzipSync(data, opts) {
        var files = {};
        var e = data.length - 22;
        for (; b4(data, e) != 101010256; --e) {
          if (!e || data.length - e > 65558)
            err(13);
        }
        ;
        var c = b2(data, e + 8);
        if (!c)
          return {};
        var o = b4(data, e + 16);
        var z = o == 4294967295 || c == 65535;
        if (z) {
          var ze = b4(data, e - 12);
          z = b4(data, ze) == 101075792;
          if (z) {
            c = b4(data, ze + 32);
            o = b4(data, ze + 48);
          }
        }
        var fltr = opts && opts.filter;
        for (var i2 = 0; i2 < c; ++i2) {
          var _a2 = zh(data, o, z), c_2 = _a2[0], sc = _a2[1], su = _a2[2], fn = _a2[3], no = _a2[4], off = _a2[5], b = slzh(data, off);
          o = no;
          if (!fltr || fltr({
            name: fn,
            size: sc,
            originalSize: su,
            compression: c_2
          })) {
            if (!c_2)
              files[fn] = slc(data, b, b + sc);
            else if (c_2 == 8)
              files[fn] = inflateSync(data.subarray(b, b + sc), { out: new u8(su) });
            else
              err(14, "unknown compression type " + c_2);
          }
        }
        return files;
      }
      exports.unzipSync = unzipSync;
    }
  });

  // src/providers.cjs
  var require_providers = __commonJS({
    "src/providers.cjs"(exports, module) {
      "use strict";
      var { unzipSync } = require_browser();
      var http = require_http();
      var { requirePrompt, hasPrompt } = require_core();
      var {
        error,
        joinUrl,
        request,
        readBytes,
        readJSON,
        ensureOk,
        base64ToBytes,
        bytesToBase64,
        mediaResult,
        downloadMedia,
        parseExtra,
        replaceWorkflow
      } = http;
      function value(cfg, key, fallback) {
        const v = cfg[key];
        if (v === void 0 || v === null || v === "") return fallback;
        return v;
      }
      function number(cfg, key, fallback) {
        const v = Number(value(cfg, key, fallback));
        return Number.isFinite(v) ? v : fallback;
      }
      function dimensions(cfg) {
        const width = Math.max(64, Math.min(4096, Math.round(number(cfg, "width", 832))));
        const height = Math.max(64, Math.min(4096, Math.round(number(cfg, "height", 1216))));
        return { width, height };
      }
      function common(cfg, prompt, opts = {}) {
        requirePrompt(prompt);
        const { width, height } = dimensions(cfg);
        const pieces = [value(cfg, "positivePrefix", ""), prompt, value(cfg, "positiveSuffix", "")].map((item) => String(item || "").trim()).filter(Boolean);
        return {
          prompt: pieces.join(", "),
          negative: String(opts.negativePrompt != null ? opts.negativePrompt : value(cfg, "negativePrompt", "") || ""),
          width,
          height,
          steps: Math.max(1, Math.min(150, Math.round(number(cfg, "steps", 28)))),
          cfg: number(cfg, "cfgScale", 5),
          seed: Math.round(number(cfg, "seed", -1)),
          timeout: Math.max(5, Math.min(1800, Math.round(number(cfg, "timeout", 300)))) * 1e3
        };
      }
      function authHeader(raw) {
        const auth = String(raw || "").trim();
        if (!auth) return {};
        if (/^(basic|bearer)\s/i.test(auth)) return { Authorization: auth };
        if (auth.includes(":")) return { Authorization: "Basic " + btoa(auth) };
        return { Authorization: "Bearer " + auth };
      }
      function sdPayload(cfg, v) {
        const payload = {
          prompt: v.prompt,
          negative_prompt: v.negative,
          width: v.width,
          height: v.height,
          steps: v.steps,
          cfg_scale: v.cfg,
          seed: v.seed
        };
        const sampler = value(cfg, "sdSampler", "");
        const scheduler = value(cfg, "sdScheduler", "");
        if (sampler) payload.sampler_name = sampler;
        if (scheduler) payload.scheduler = scheduler;
        const model = value(cfg, "sdModel", "");
        const vae = value(cfg, "sdVae", "");
        if (model || vae) {
          payload.override_settings = {};
          if (model) payload.override_settings.sd_model_checkpoint = model;
          if (vae) payload.override_settings.sd_vae = vae;
          payload.override_settings_restore_afterwards = true;
        }
        payload.send_images = true;
        payload.save_images = false;
        Object.assign(payload, parseExtra(cfg.sdExtra));
        requirePrompt(payload.prompt);
        return payload;
      }
      async function sd(cfg, prompt, opts) {
        const v = common(cfg, prompt, opts);
        const url = joinUrl(value(cfg, "sdUrl", ""), "/sdapi/v1/txt2img");
        const response = await request(url, {
          method: "POST",
          headers: Object.assign({ "Content-Type": "application/json" }, authHeader(cfg.sdAuth)),
          body: JSON.stringify(sdPayload(cfg, v))
        }, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
        await ensureOk(response);
        const data = await readJSON(response);
        const first = data && Array.isArray(data.images) ? data.images[0] : null;
        if (!first) throw error("NO_IMAGE");
        let metadata = { seed: v.seed };
        if (data.info) {
          try {
            const info = typeof data.info === "string" ? JSON.parse(data.info) : data.info;
            if (info && Number.isFinite(Number(info.seed))) metadata.seed = Number(info.seed);
          } catch (_) {
          }
        }
        return mediaResult(base64ToBytes(first), metadata);
      }
      function novelaiParameters(cfg, v) {
        const model = String(value(cfg, "novelaiModel", "nai-diffusion-4-5-full"));
        const params = {
          width: v.width,
          height: v.height,
          scale: v.cfg,
          sampler: value(cfg, "novelaiSampler", "k_euler_ancestral"),
          steps: v.steps,
          n_samples: 1,
          ucPreset: 0,
          qualityToggle: true,
          negative_prompt: v.negative,
          seed: v.seed > 0 ? v.seed : Math.floor(Math.random() * 4294967295),
          sm: false,
          sm_dyn: false,
          dynamic_thresholding: false,
          controlnet_strength: 1,
          legacy: false,
          add_original_image: true,
          cfg_rescale: 0,
          noise_schedule: "karras"
        };
        if (/-4(?:-|$)|4-5/.test(model)) {
          params.v4_prompt = {
            caption: { base_caption: v.prompt, char_captions: [] },
            use_coords: false,
            use_order: true
          };
          params.v4_negative_prompt = {
            caption: { base_caption: v.negative, char_captions: [] },
            legacy_uc: false
          };
        }
        Object.assign(params, parseExtra(cfg.novelaiExtra));
        if (Object.prototype.hasOwnProperty.call(params, "v4_prompt")) {
          requirePrompt(params.v4_prompt && params.v4_prompt.caption && params.v4_prompt.caption.base_caption);
        }
        return params;
      }
      function firstImageFromZip(bytes) {
        const files = unzipSync(bytes);
        const names = Object.keys(files).filter((name) => /\.(png|jpe?g|webp)$/i.test(name));
        names.sort((a, b) => {
          const rank = (name) => /image_0\./i.test(name) ? 0 : 1;
          return rank(a) - rank(b) || a.localeCompare(b);
        });
        if (!names.length) throw error("NO_IMAGE");
        return files[names[0]];
      }
      function novelaiEndpoint(cfg) {
        const base = String(value(cfg, "novelaiUrl", "https://image.novelai.net")).trim().replace(/\/+$/, "");
        if (/\/(?:ai\/)?generate-image$/i.test(base)) return base;
        const suffix = String(value(cfg, "novelaiPath", "/ai/generate-image")).trim() || "/ai/generate-image";
        return base + (suffix.startsWith("/") ? suffix : "/" + suffix);
      }
      async function novelai(cfg, prompt, opts) {
        const v = common(cfg, prompt, opts);
        const key = String(value(cfg, "novelaiKey", "")).trim();
        if (!key) throw error("MISSING_KEY");
        const url = novelaiEndpoint(cfg);
        const body = {
          input: v.prompt,
          model: value(cfg, "novelaiModel", "nai-diffusion-4-5-full"),
          action: "generate",
          parameters: novelaiParameters(cfg, v)
        };
        const refs = Array.isArray(opts.referenceImages) ? opts.referenceImages.slice(0, 4) : [];
        if (refs.length) {
          const clean = refs.map((item) => String(item).replace(/^data:[^;]+;base64,/, ""));
          const strength = Number(opts.referenceStrength);
          const info = Number(opts.referenceInfo);
          body.parameters.reference_image_multiple = clean;
          body.parameters.reference_information_extracted_multiple = clean.map(() => Number.isFinite(info) ? Math.min(1, Math.max(0, info)) : 1);
          body.parameters.reference_strength_multiple = clean.map(() => Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 0.6);
        }
        const precise = Array.isArray(opts.preciseReferences) ? opts.preciseReferences.slice(0, 4) : [];
        if (precise.length) {
          const captionFor = (item) => {
            if (item.type === "character_style") return item.preferSameOutfit ? "character&style" : "character&style_anyoutfit";
            if (item.type === "character") return item.preferSameOutfit ? "character_mainoutfit" : "character";
            if (item.type === "style") return "style";
            if (item.type === "costume") return "costume";
            return "character";
          };
          const clamp = (value2, fallback, max) => {
            const number2 = Number(value2);
            return Number.isFinite(number2) ? Math.min(max, Math.max(0, number2)) : fallback;
          };
          body.parameters.director_reference_images = precise.map((item) => String(item.image).replace(/^data:[^;]+;base64,/, ""));
          body.parameters.director_reference_descriptions = precise.map((item) => ({
            caption: { base_caption: captionFor(item), char_captions: [] },
            legacy_uc: false
          }));
          body.parameters.director_reference_information_extracted = precise.map((item) => clamp(item.info, 1, 1));
          body.parameters.director_reference_strength_values = precise.map((item) => clamp(item.strength, 1, 5));
          body.parameters.director_reference_secondary_strength_values = precise.map(() => 0);
          body.parameters.normalize_reference_strength_multiple = true;
        }
        const response = await request(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "*/*",
            Authorization: "Bearer " + key
          },
          body: JSON.stringify(body)
        }, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
        await ensureOk(response);
        const type = response.headers && response.headers.get && response.headers.get("content-type") || "";
        let bytes;
        if (/zip|octet-stream/i.test(type)) {
          bytes = firstImageFromZip(await readBytes(response));
        } else if (/^image\//i.test(type)) {
          return mediaResult(await readBytes(response), { seed: v.seed });
        } else {
          const data = await readJSON(response);
          const image = data && Array.isArray(data.images) ? data.images[0] : null;
          if (image) {
            bytes = base64ToBytes(image);
          } else {
            const first = data && Array.isArray(data.data) ? data.data[0] : null;
            if (first && first.b64_json) bytes = base64ToBytes(first.b64_json);
            else if (first && first.url) {
              const media = await downloadMedia(first.url, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
              return mediaResult(media.bytes, { seed: v.seed });
            } else throw error("NO_IMAGE");
          }
        }
        return mediaResult(bytes, { seed: v.seed });
      }
      function workflowValues(v) {
        return {
          prompt: v.prompt,
          negative: v.negative,
          negative_prompt: v.negative,
          width: v.width,
          height: v.height,
          steps: v.steps,
          cfg: v.cfg,
          cfg_scale: v.cfg,
          seed: v.seed > 0 ? v.seed : Math.floor(Math.random() * 2147483647)
        };
      }
      function sleep(ms, signal) {
        return new Promise((resolve, reject) => {
          if (signal && signal.aborted) return reject(error("CANCELLED"));
          const timer = setTimeout(() => {
            cleanup();
            resolve();
          }, ms);
          function cleanup() {
            clearTimeout(timer);
            if (signal && typeof signal.removeEventListener === "function") signal.removeEventListener("abort", onAbort);
          }
          function onAbort() {
            cleanup();
            reject(error("CANCELLED"));
          }
          if (signal && typeof signal.addEventListener === "function") signal.addEventListener("abort", onAbort, { once: true });
        });
      }
      function outputAsset(history) {
        const outputs = history && history.outputs ? history.outputs : {};
        for (const nodeId of Object.keys(outputs)) {
          const node = outputs[nodeId] || {};
          for (const key of ["images", "gifs", "videos"]) {
            const list = node[key];
            if (Array.isArray(list) && list.length) {
              const item = list[0];
              if (item && item.filename) return item;
            }
          }
        }
        return null;
      }
      async function comfyui(cfg, prompt, opts) {
        const v = common(cfg, prompt, opts);
        const base = value(cfg, "comfyuiUrl", "");
        const raw = value(cfg, "comfyuiWorkflow", "");
        let workflow;
        try {
          workflow = typeof raw === "string" ? JSON.parse(raw) : raw;
        } catch (_) {
          throw error("INVALID_WORKFLOW");
        }
        if (!workflow || typeof workflow !== "object" || Array.isArray(workflow)) throw error("INVALID_WORKFLOW");
        const clientId = "chatu8-" + Math.random().toString(36).slice(2);
        const queued = await request(joinUrl(base, "/prompt"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: replaceWorkflow(workflow, workflowValues(v)), client_id: clientId })
        }, { signal: opts.signal, timeout: 6e4, fetchImpl: opts.fetchImpl });
        await ensureOk(queued);
        const ticket = await readJSON(queued);
        if (!ticket || !ticket.prompt_id) throw error("COMFY_REJECTED");
        const promptId = ticket.prompt_id;
        const deadline = Date.now() + Math.max(10, Number(value(cfg, "comfyuiTimeout", 300))) * 1e3;
        let history = null;
        while (Date.now() < deadline) {
          await sleep(1200, opts.signal);
          const poll = await request(joinUrl(base, "/history/" + encodeURIComponent(promptId)), { method: "GET" }, {
            signal: opts.signal,
            timeout: 2e4,
            fetchImpl: opts.fetchImpl
          });
          if (!poll.ok) continue;
          const data = await readJSON(poll);
          if (data && data[promptId]) {
            history = data[promptId];
            break;
          }
        }
        if (!history) throw error("TIMEOUT");
        const asset = outputAsset(history);
        if (!asset) throw error("NO_IMAGE");
        const query = "?filename=" + encodeURIComponent(asset.filename) + "&subfolder=" + encodeURIComponent(asset.subfolder || "") + "&type=" + encodeURIComponent(asset.type || "output");
        const file = await request(joinUrl(base, "/view" + query), { method: "GET" }, {
          signal: opts.signal,
          timeout: 12e4,
          fetchImpl: opts.fetchImpl
        });
        await ensureOk(file);
        return mediaResult(await readBytes(file), { promptId });
      }
      function apiUrl(base, path) {
        const clean = String(base || "").trim().replace(/\/+$/, "");
        if (!clean) throw error("MISSING_URL");
        const hasV1 = /\/v1$/i.test(clean);
        const target = String(path || "").replace(/^\/+/, "");
        if (hasV1) return clean + "/" + target.replace(/^v1\//i, "");
        return clean + "/v1/" + target.replace(/^v1\//i, "");
      }
      function pickImageFromText(text) {
        const source = String(text || "");
        const markdown = source.match(/!\[[^\]]*\]\((https?:\/\/[^)\s]+|data:image\/[^)\s]+)\)/i);
        if (markdown) return markdown[1];
        const bare = source.match(/https?:\/\/[^\s"'<>)]+\.(?:png|jpe?g|webp)(?:\?[^\s"'<>)]*)?/i);
        if (bare) return bare[0];
        const data = source.match(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/i);
        return data ? data[0].replace(/\s+/g, "") : null;
      }
      async function parseOpenAIImage(data, model, opts = {}) {
        const first = data && Array.isArray(data.data) ? data.data[0] : null;
        if (!first) throw error("NO_IMAGE");
        if (first.b64_json) return mediaResult(base64ToBytes(first.b64_json), { model });
        if (first.url) {
          const media = await downloadMedia(first.url, {
            signal: opts.signal,
            timeout: opts.timeout,
            fetchImpl: opts.fetchImpl
          });
          return mediaResult(media.bytes, { model });
        }
        throw error("NO_IMAGE");
      }
      async function banana(cfg, prompt, opts) {
        const v = common(cfg, prompt, opts);
        const key = String(value(cfg, "bananaKey", value(cfg, "openaiKey", ""))).trim();
        if (!key) throw error("MISSING_KEY");
        const base = value(cfg, "bananaUrl", value(cfg, "openaiUrl", ""));
        const model = value(cfg, "bananaModel", value(cfg, "openaiModel", "gpt-image-1"));
        const format = String(value(cfg, "bananaFormat", "openai"));
        const size = String(value(cfg, "bananaSize", v.width + "x" + v.height));
        const headers = { Authorization: "Bearer " + key };
        const extra = parseExtra(cfg.bananaExtra);
        if (format === "chat") {
          const url2 = apiUrl(base, "/chat/completions");
          const body2 = Object.assign({ model, messages: [{ role: "user", content: v.prompt }] }, extra);
          const hasUserPrompt = Array.isArray(body2.messages) && body2.messages.some((message) => {
            if (!message || message.role !== "user") return false;
            if (typeof message.content === "string") return hasPrompt(message.content);
            return Array.isArray(message.content) && message.content.some((part) => part && part.type === "text" && hasPrompt(part.text));
          });
          if (!hasUserPrompt) throw error("EMPTY_PROMPT");
          const response2 = await request(url2, {
            method: "POST",
            headers: Object.assign({ "Content-Type": "application/json" }, headers),
            body: JSON.stringify(body2)
          }, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
          await ensureOk(response2);
          const data = await readJSON(response2);
          const content = data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : "";
          const text = Array.isArray(content) ? content.map((part) => part.text || "").join("\n") : String(content || "");
          const found = pickImageFromText(text);
          if (!found) throw error("NO_IMAGE");
          if (found.startsWith("data:")) return mediaResult(base64ToBytes(found), { model });
          const media = await downloadMedia(found, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
          return mediaResult(media.bytes, { model });
        }
        if (opts.referenceImages && opts.referenceImages.length) {
          const url2 = apiUrl(base, value(cfg, "bananaEditsEndpoint", "/images/edits"));
          const form = new FormData();
          form.append("model", model);
          form.append("prompt", v.prompt);
          form.append("size", size);
          form.append("n", "1");
          for (let i = 0; i < opts.referenceImages.length; i += 1) {
            const bytes = base64ToBytes(opts.referenceImages[i]);
            form.append("image", new Blob([bytes], { type: http.mediaType(bytes) }), "reference-" + i + ".png");
          }
          const response2 = await request(url2, {
            method: "POST",
            headers: Object.assign({}, headers),
            body: form
          }, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
          await ensureOk(response2);
          return parseOpenAIImage(await readJSON(response2), model, {
            signal: opts.signal,
            timeout: v.timeout,
            fetchImpl: opts.fetchImpl
          });
        }
        const url = apiUrl(base, value(cfg, "bananaGenerationsEndpoint", "/images/generations"));
        const body = Object.assign({
          model,
          prompt: v.prompt,
          n: 1,
          size,
          response_format: value(cfg, "bananaResponseFormat", "b64_json") === "url" ? "url" : "b64_json"
        }, extra);
        requirePrompt(body.prompt);
        const response = await request(url, {
          method: "POST",
          headers: Object.assign({ "Content-Type": "application/json" }, headers),
          body: JSON.stringify(body)
        }, { signal: opts.signal, timeout: v.timeout, fetchImpl: opts.fetchImpl });
        await ensureOk(response);
        return parseOpenAIImage(await readJSON(response), model, {
          signal: opts.signal,
          timeout: v.timeout,
          fetchImpl: opts.fetchImpl
        });
      }
      async function testConnection(cfg, opts = {}) {
        const mode = String(cfg.mode || "");
        const timeout = 15e3;
        if (mode === "sd") {
          const response = await request(joinUrl(cfg.sdUrl, "/sdapi/v1/options"), { method: "GET", headers: authHeader(cfg.sdAuth) }, { timeout, fetchImpl: opts.fetchImpl });
          await ensureOk(response);
          const data = await readJSON(response);
          return { ok: true, mode, model: data && data.sd_model_checkpoint ? String(data.sd_model_checkpoint) : null };
        }
        if (mode === "comfyui") {
          const response = await request(joinUrl(cfg.comfyuiUrl, "/system_stats"), { method: "GET" }, { timeout, fetchImpl: opts.fetchImpl });
          await ensureOk(response);
          const data = await readJSON(response);
          return { ok: true, mode, version: data && data.system ? String(data.system.comfyui_version || "") : "" };
        }
        if (mode === "novelai") {
          if (!String(cfg.novelaiKey || "").trim()) throw error("MISSING_KEY");
          return { ok: null, mode, skipped: true, reason: "NO_FREE_PROBE" };
        }
        if (mode === "banana") {
          if (!String(cfg.bananaKey || cfg.openaiKey || "").trim()) throw error("MISSING_KEY");
          return { ok: null, mode, skipped: true, reason: "NO_FREE_PROBE" };
        }
        throw error("UNSUPPORTED_MODE");
      }
      async function generate(cfg, prompt, opts = {}) {
        requirePrompt(prompt);
        switch (cfg.mode) {
          case "sd":
            return sd(cfg, prompt.trim(), opts);
          case "novelai":
            return novelai(cfg, prompt.trim(), opts);
          case "comfyui":
            return comfyui(cfg, prompt.trim(), opts);
          case "banana":
          case "openai":
            return banana(cfg, prompt.trim(), opts);
          default:
            throw error("UNSUPPORTED_MODE");
        }
      }
      module.exports = { generate, testConnection, sd, novelai, comfyui, banana, bytesToBase64 };
    }
  });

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

  // src/entry.cjs
  var require_entry = __commonJS({
    "src/entry.cjs"() {
      var core = require_core();
      var http = require_http();
      var providers = require_providers();
      var { isPresetKey } = require_preset_keys();
      var K = {
        gallery: "chatu8.gallery",
        done: "chatu8.done",
        auto: "chatu8.auto",
        autoLast: "chatu8.autoLast",
        autoEvent: "chatu8.autoEvent",
        plannerModel: "chatu8.plannerModel",
        artist: "chatu8.artist",
        presets: "chatu8.presets",
        activePreset: "chatu8.activePreset",
        refs: "chatu8.refs",
        refsActive: "chatu8.refsActive",
        translations: "chatu8.translations",
        worldbookSel: "chatu8.worldbookSel",
        floatVisible: "chatu8.floatVisible"
      };
      var inflight = /* @__PURE__ */ new Set();
      var ownMessages = /* @__PURE__ */ new Set();
      var controllers = /* @__PURE__ */ new Map();
      var backgroundControllers = /* @__PURE__ */ new Set();
      var queue = Promise.resolve();
      var galleryLock = Promise.resolve();
      var worldbookLock = Promise.resolve();
      var currentChatId = null;
      var chatEpoch = 0;
      var autoErrorShown = false;
      function createController(key) {
        const controller = new AbortController();
        if (key) controllers.set(String(key), controller);
        else backgroundControllers.add(controller);
        return controller;
      }
      function releaseController(key, controller) {
        if (key) controllers.delete(String(key));
        else backgroundControllers.delete(controller);
      }
      function abortAllControllers() {
        for (const controller of controllers.values()) {
          try {
            controller.abort();
          } catch (_) {
          }
        }
        controllers.clear();
        for (const controller of backgroundControllers) {
          try {
            controller.abort();
          } catch (_) {
          }
        }
        backgroundControllers.clear();
      }
      function pruneMap(map, max = 300) {
        const keys = Object.keys(map || {});
        if (keys.length <= max) return map;
        const next = {};
        for (const key of keys.slice(keys.length - max)) next[key] = map[key];
        return next;
      }
      function withGalleryLock(task) {
        const run = galleryLock.then(task, task);
        galleryLock = run.then(() => void 0, () => void 0);
        return run;
      }
      function withWorldbookLock(task) {
        const run = worldbookLock.then(task, task);
        worldbookLock = run.then(() => void 0, () => void 0);
        return run;
      }
      async function pathReferenced(path, messageId) {
        if (!path) return false;
        if (messageId != null) {
          try {
            const message = await tavo.message.get(messageId);
            if (message && String(message.content || "").includes(path)) return true;
          } catch (_) {
          }
        }
        try {
          const recent = await tavo.message.find([-50, -1]);
          if (Array.isArray(recent) && recent.some((m) => m && String(m.content || "").includes(path))) return true;
        } catch (_) {
        }
        return false;
      }
      function config() {
        return tavo.plugin.config.all();
      }
      function strictMarkers(cfg) {
        return cfg.strictMarkerOnly !== false && cfg.strictMarkerOnly !== "false";
      }
      function promptSourceOf(cfg) {
        const value = String(cfg && cfg.promptSource || "planner");
        return value === "preset" ? "worldbook" : value;
      }
      function tr(key, params) {
        try {
          return tavo.plugin.i18n.t(key, params);
        } catch (_) {
          return key;
        }
      }
      function toast(message) {
        try {
          tavo.utils.toast(message);
        } catch (_) {
        }
      }
      function fail(code) {
        const key = "err." + String(code || "ERROR");
        const text = tr(key);
        return text === key ? String(code || "ERROR") : text;
      }
      function emit(type, data) {
        try {
          return tavo.plugin.emit(type, data);
        } catch (_) {
          return void 0;
        }
      }
      function status(busy, phase) {
        emit("chatu8-status", { busy, phase });
      }
      function extension(mimeType) {
        if (mimeType === "image/jpeg") return "jpg";
        if (mimeType === "image/webp") return "webp";
        if (mimeType === "image/gif") return "gif";
        if (mimeType === "video/mp4") return "mp4";
        if (mimeType === "video/webm") return "webm";
        return "png";
      }
      function safeName(mimeType) {
        const stamp = (/* @__PURE__ */ new Date()).toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
        const rand = Math.random().toString(36).slice(2, 7);
        return "chatu8-" + stamp + "-" + rand + "." + extension(mimeType);
      }
      async function chatId() {
        if (currentChatId !== null && currentChatId !== void 0) return currentChatId;
        try {
          const chat = await tavo.chat.current();
          if (chat && chat.id != null) {
            currentChatId = chat.id;
            return currentChatId;
          }
        } catch (_) {
        }
        return "chat";
      }
      async function gallery() {
        const list = await tavo.variable.get(K.gallery, "global");
        return Array.isArray(list) ? list : [];
      }
      async function addGallery(entry) {
        return withGalleryLock(async () => {
          const list = await gallery();
          list.unshift(entry);
          const trimmed = list.slice(0, 200);
          const dropped = list.slice(200);
          await tavo.variable.set(K.gallery, trimmed, "global");
          for (const item of dropped) {
            if (!item || !item.path) continue;
            const referenced = await pathReferenced(item.path, item.messageId);
            if (!referenced) {
              try {
                await tavo.file.delete(item.path, { scope: "global" });
              } catch (_) {
              }
            }
          }
          emit("chatu8-gallery-changed", { item: entry });
          return entry;
        });
      }
      async function removeGallery(id) {
        return withGalleryLock(async () => {
          const list = await gallery();
          const item = list.find((entry) => String(entry.id) === String(id));
          const next = list.filter((entry) => String(entry.id) !== String(id));
          await tavo.variable.set(K.gallery, next, "global");
          if (item && item.path) {
            const referenced = await pathReferenced(item.path, item.messageId);
            if (!referenced) {
              try {
                await tavo.file.delete(item.path, { scope: "global" });
              } catch (_) {
              }
            }
          }
          emit("chatu8-gallery-changed", {});
          return item || null;
        });
      }
      async function presets() {
        const list = await tavo.variable.get(K.presets, "global");
        return Array.isArray(list) ? list : [];
      }
      function sanitizeParams(params) {
        if (!params || typeof params !== "object" || Array.isArray(params)) return {};
        const out = {};
        for (const key of Object.keys(params)) {
          if (!isPresetKey(key)) continue;
          const val = params[key];
          if (val === void 0 || typeof val === "function") continue;
          if (val === null || ["string", "number", "boolean"].includes(typeof val)) {
            out[key] = val;
          } else if (Array.isArray(val)) {
            try {
              out[key] = JSON.parse(JSON.stringify(val)).slice(0, 50);
            } catch (_) {
            }
          } else if (typeof val === "object") {
            try {
              out[key] = JSON.parse(JSON.stringify(val));
            } catch (_) {
            }
          }
        }
        return out;
      }
      async function refsList() {
        const list = await tavo.variable.get(K.refs, "global").catch(() => null);
        return Array.isArray(list) ? list : [];
      }
      function clamp01(value, fallback) {
        const number = Number(value);
        if (!Number.isFinite(number)) return fallback;
        return Math.min(1, Math.max(0, number));
      }
      function clampRange(value, fallback, min, max) {
        const number = Number(value);
        if (!Number.isFinite(number)) return fallback;
        return Math.min(max, Math.max(min, number));
      }
      async function effectiveConfig() {
        const cfg = Object.assign({}, config());
        const preset = await tavo.variable.get(K.activePreset, "global").catch(() => null);
        if (preset && typeof preset === "object") {
          if (preset.params && typeof preset.params === "object") {
            for (const key of Object.keys(preset.params)) {
              if (!isPresetKey(key)) continue;
              if (preset.params[key] !== void 0 && preset.params[key] !== null) cfg[key] = preset.params[key];
            }
          }
          if (preset.prefix) cfg.positivePrefix = preset.prefix;
          if (preset.suffix) cfg.positiveSuffix = preset.suffix;
          if (preset.negative) cfg.negativePrompt = preset.negative;
        }
        return cfg;
      }
      function hasCJK(text) {
        return /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(String(text || ""));
      }
      async function translatePrompt(prompt, cfg) {
        const mode = String(cfg.promptTranslate || "auto");
        if (mode === "off") return prompt;
        if (mode === "auto" && !hasCJK(prompt)) return prompt;
        if (!tavo.text || typeof tavo.text.generate !== "function") return prompt;
        const cache = await tavo.variable.get(K.translations) || {};
        const key = core.stableHash(prompt);
        if (cache[key]) return cache[key];
        try {
          const raw = await tavo.text.generate(tr("translate.instruction") + "\n\n" + prompt, { context: false });
          const cleaned = String(raw || "").trim().replace(/^```[a-z]*\n?/i, "").replace(/```$/g, "").split("\n")[0].trim().replace(/^["'“”]+|["'“”]+$/g, "");
          if (!cleaned) return prompt;
          cache[key] = cleaned;
          const keys = Object.keys(cache);
          if (keys.length > 200) {
            const next = {};
            for (const item of keys.slice(keys.length - 200)) next[item] = cache[item];
            await tavo.variable.set(K.translations, next);
          } else {
            await tavo.variable.set(K.translations, cache);
          }
          return cleaned;
        } catch (_) {
          return prompt;
        }
      }
      async function activeReferences() {
        const active = await tavo.variable.get(K.refsActive).catch(() => null) || {};
        const ids = Array.isArray(active.ids) ? active.ids : [];
        const empty = { vibes: [], precise: [], strength: 1, info: 1 };
        if (!ids.length) return empty;
        const all = await tavo.variable.get(K.refs, "global").catch(() => null) || [];
        const items = all.filter((item) => ids.includes(item.id)).slice(0, 4);
        const vibes = items.filter((item) => !item.kind || item.kind === "vibe");
        const precise = items.filter((item) => item.kind && item.kind !== "vibe");
        return {
          vibes,
          precise,
          strength: Number.isFinite(Number(active.strength)) ? Number(active.strength) : 1,
          info: Number.isFinite(Number(active.info)) ? Number(active.info) : 1
        };
      }
      async function referenceData(path) {
        if (!path) return null;
        try {
          return await tavo.file.load(path, { encoding: "dataUrl" });
        } catch (_) {
          return null;
        }
      }
      async function artistSettings(cfg) {
        try {
          const saved = await tavo.variable.get(K.artist, "global");
          if (saved && typeof saved === "object" && !Array.isArray(saved)) {
            return {
              artistEnabled: !!saved.enabled,
              artistAt: saved.at !== false,
              artists: Array.isArray(saved.items) ? saved.items : []
            };
          }
        } catch (_) {
        }
        return {
          artistEnabled: !!cfg.artistEnabled,
          artistAt: cfg.artistAt !== false,
          artists: Array.isArray(cfg.artists) ? cfg.artists : []
        };
      }
      var WORLDBOOK_ENTRY = "\u751F\u56FE\u89C4\u5219";
      async function selectedWorldbookName(cfg) {
        let saved = null;
        try {
          saved = await tavo.variable.get(K.worldbookSel, "global");
        } catch (_) {
          saved = null;
        }
        return String(saved || cfg.worldbookName || "").trim();
      }
      function worldbookRule(cfg) {
        const start = String(cfg.startTag || "image###");
        const end = String(cfg.endTag || "###");
        const template = String(cfg.worldbookContent || "").trim() || tr("worldbook.rule");
        return template.split("[[startTag]]").join(start).split("[[endTag]]").join(end).split("{{startTag}}").join(start).split("{{endTag}}").join(end);
      }
      function worldbookEntry(cfg) {
        return {
          name: WORLDBOOK_ENTRY,
          content: worldbookRule(cfg),
          enabled: true,
          strategy: "constant",
          injectionPosition: "atDepth",
          injectionDepth: Math.max(0, Math.min(200, Number(cfg.worldbookDepth) || 1)),
          injectionRole: "system",
          probability: 100
        };
      }
      async function lorebookList() {
        try {
          return await tavo.lorebook.all();
        } catch (_) {
          return [];
        }
      }
      function chatLinkIds(chat, key) {
        const list = chat && Array.isArray(chat[key]) ? chat[key] : [];
        return list.map((item) => item && item.id != null ? item.id : item).filter((id) => id != null);
      }
      async function worldbookSnapshot(cfg) {
        const name = await selectedWorldbookName(cfg);
        const list = await lorebookList();
        const found = name ? list.find((item) => item && item.name === name) : null;
        let entries = 0;
        if (found) {
          entries = Number(found.entries) || 0;
          try {
            const full = await tavo.lorebook.get(found.id);
            if (full && Array.isArray(full.entries)) entries = full.entries.length;
          } catch (_) {
          }
        }
        let linked = false;
        try {
          const chat = await tavo.chat.current();
          linked = Boolean(found && chat && chatLinkIds(chat, "lorebooks").some((id) => String(id) === String(found.id)));
        } catch (_) {
          linked = false;
        }
        return {
          name,
          id: found ? found.id : null,
          found: Boolean(found),
          entries,
          linked,
          promptSource: promptSourceOf(cfg),
          autoLink: cfg.worldbookAutoLink !== false,
          rule: worldbookRule(cfg),
          items: list.map((item) => ({ id: item.id, name: item.name, entries: Number(item.entries) || 0 }))
        };
      }
      async function ensureWorldbook(cfg, options = {}) {
        return withWorldbookLock(async () => {
          if (!options.force && promptSourceOf(cfg) !== "worldbook") return null;
          const name = await selectedWorldbookName(cfg);
          if (!name) return null;
          const list = await lorebookList();
          let found = list.find((item) => item && item.name === name) || null;
          if (!found && options.create) {
            try {
              const id = await tavo.lorebook.create({ name, entries: [worldbookEntry(cfg)] });
              if (id != null) found = { id, name, entries: 1 };
            } catch (_) {
              return null;
            }
          }
          if (!found) return null;
          if (options.write) {
            try {
              const full = await tavo.lorebook.get(found.id);
              if (full) {
                const entries = Array.isArray(full.entries) ? full.entries.slice() : [];
                const index = entries.findIndex((item) => item && item.name === WORLDBOOK_ENTRY);
                if (index >= 0) entries[index] = Object.assign({}, entries[index], worldbookEntry(cfg));
                else entries.push(worldbookEntry(cfg));
                await tavo.lorebook.update({ id: full.id, name: full.name || name, entries });
              }
            } catch (_) {
            }
          }
          if (cfg.worldbookAutoLink !== false) {
            try {
              const chat = await tavo.chat.current();
              if (chat) {
                const ids = chatLinkIds(chat, "lorebooks");
                if (!ids.some((id) => String(id) === String(found.id))) {
                  ids.push(found.id);
                  await tavo.chat.update({ lorebooks: ids });
                }
              }
            } catch (_) {
            }
          }
          return found;
        });
      }
      async function setWorldbookLink(linked) {
        return withWorldbookLock(async () => {
          const cfg = await effectiveConfig();
          const name = await selectedWorldbookName(cfg);
          const list = await lorebookList();
          const found = list.find((item) => item && item.name === name) || null;
          if (!found) throw Object.assign(new Error("WORLDBOOK_MISSING"), { code: "WORLDBOOK_MISSING" });
          const chat = await tavo.chat.current();
          if (!chat) throw Object.assign(new Error("NO_CHAT"), { code: "NO_CHAT" });
          const ids = chatLinkIds(chat, "lorebooks");
          const next = ids.filter((id) => String(id) !== String(found.id));
          if (linked) next.push(found.id);
          await tavo.chat.update({ lorebooks: next });
          return worldbookSnapshot(cfg);
        });
      }
      async function autoLinkWorldbook() {
        try {
          const cfg = config();
          if (!cfg.enabled) return;
          if (promptSourceOf(cfg) !== "worldbook") return;
          await ensureWorldbook(cfg, { create: true });
        } catch (_) {
        }
      }
      function cancelledError() {
        return Object.assign(new Error("CANCELLED"), { code: "CANCELLED" });
      }
      async function discardImage(result) {
        if (!result || !result.path) return;
        try {
          await tavo.file.delete(result.path, { scope: "global" });
        } catch (_) {
        }
      }
      async function generateImage(prompt, options = {}) {
        prompt = core.requirePrompt(prompt);
        const cfg = await effectiveConfig();
        const source = await translatePrompt(prompt, cfg);
        const artist = await artistSettings(cfg);
        const built = core.buildPrompt(Object.assign({}, cfg, artist), source, { replaceRules: cfg.replaceRules });
        const negativePrompt = options.negativePrompt != null && String(options.negativePrompt).trim() !== "" ? options.negativePrompt : cfg.negativePrompt;
        const refs = await activeReferences();
        const requestKey = options.requestId != null ? String(options.requestId) : null;
        if (cfg.mode === "tavo") {
          if (!tavo.image || typeof tavo.image.generate !== "function") throw Object.assign(new Error("NO_TAVO_API"), { code: "NO_TAVO_API" });
          if (typeof tavo.image.isAvailable === "function" && !await tavo.image.isAvailable()) {
            throw Object.assign(new Error("NO_TAVO_API"), { code: "NO_TAVO_API" });
          }
          const name = safeName("image/png");
          const width = Math.max(64, Math.min(4096, Number(cfg.width) || 832));
          const height = Math.max(64, Math.min(4096, Number(cfg.height) || 1216));
          const timeout = Math.max(5, Math.min(1800, Number(cfg.timeout) || 300)) * 1e3;
          const imageOptions = {
            negativePrompt,
            saveAs: name,
            scope: "global",
            size: width + "x" + height,
            timeout
          };
          if (refs.vibes.length) imageOptions.referenceImages = refs.vibes.map((item) => item.path);
          const controller2 = createController(requestKey);
          try {
            const path = await tavo.image.generate(built, imageOptions);
            if (controller2.signal.aborted) {
              try {
                await tavo.file.delete(path, { scope: "global" });
              } catch (_) {
              }
              throw Object.assign(new Error("CANCELLED"), { code: "CANCELLED" });
            }
            return { path, mimeType: "image/png", metadata: {}, prompt: built, size: 0 };
          } finally {
            releaseController(requestKey, controller2);
          }
        }
        const references = [];
        for (const item of refs.vibes) {
          const dataUrl = await referenceData(item.path);
          if (dataUrl) references.push(dataUrl);
        }
        if (options.referencePath) {
          const dataUrl = await referenceData(options.referencePath);
          if (dataUrl) references.push(dataUrl);
        }
        const preciseReferences = [];
        for (const item of refs.precise) {
          const dataUrl = await referenceData(item.path);
          if (dataUrl) {
            preciseReferences.push({
              image: dataUrl,
              type: item.kind,
              strength: refs.strength,
              info: refs.info
            });
          }
        }
        const controller = createController(requestKey);
        try {
          const result = await providers.generate(cfg, built, {
            signal: controller.signal,
            negativePrompt,
            referenceImages: references,
            referenceStrength: Math.min(1, refs.strength),
            referenceInfo: refs.info,
            preciseReferences,
            kind: options.kind || "image"
          });
          const dataUrl = "data:" + result.mimeType + ";base64," + http.bytesToBase64(result.bytes);
          const path = await tavo.file.save(safeName(result.mimeType), dataUrl, { scope: "global" });
          return { path, mimeType: result.mimeType, metadata: result.metadata || {}, prompt: built, size: result.bytes.length };
        } finally {
          releaseController(requestKey, controller);
        }
      }
      function imageMarkdown(alt, path) {
        return "![" + String(alt).replace(/[\[\]<>\n\r]/g, " ") + "](" + path + ")";
      }
      async function appendIllustration(result, prompt, characterId) {
        const message = {
          role: "assistant",
          content: imageMarkdown(core.imageAlt(prompt), result.path),
          hidden: false
        };
        if (characterId != null) message.characterId = characterId;
        const id = await tavo.message.append(message);
        const messageId = id && typeof id === "object" && id.id != null ? id.id : id;
        if (messageId != null) {
          ownMessages.add(messageId);
          if (ownMessages.size > 200) {
            for (const old of ownMessages) {
              if (ownMessages.size <= 200) break;
              ownMessages.delete(old);
            }
          }
        }
        return messageId;
      }
      async function lastCharacterId() {
        try {
          const messages = await tavo.message.find([-10, -1], { role: "assistant", hidden: false });
          for (let i = messages.length - 1; i >= 0; i -= 1) {
            if (messages[i] && messages[i].characterId != null) return messages[i].characterId;
          }
        } catch (_) {
        }
        return void 0;
      }
      async function illustrateMessage(message, options = {}) {
        const cfg = await effectiveConfig();
        const current = await tavo.message.get(message.id);
        if (!current || current.role !== "assistant" || current.hidden) return { count: 0 };
        message = Object.assign({}, current);
        const markers = core.extractMarkers(message.content, cfg);
        if (!markers.length) return { count: 0 };
        const id = await chatId();
        const epoch = chatEpoch;
        const done = await tavo.variable.get(K.done) || {};
        const messageKey = String(id) + ":" + String(message.id) + ":";
        const limit = Math.max(1, Math.min(5, Number(cfg.maxImages) || 2));
        let generated = Object.keys(done).filter((key) => key.startsWith(messageKey)).length;
        let count = 0;
        let offset = 0;
        for (const marker of markers) {
          if (epoch !== chatEpoch) break;
          if (generated >= limit) break;
          const key = core.markerKey(id, message.id, marker.prompt);
          if (done[key] || inflight.has(key)) continue;
          inflight.add(key);
          status(true, "generating");
          let cancelled = false;
          try {
            const result = await generateImage(marker.prompt, { negativePrompt: cfg.negativePrompt });
            if (epoch !== chatEpoch) {
              await discardImage(result);
              cancelled = true;
              break;
            }
            const fresh = await tavo.message.get(message.id);
            let written = false;
            if (fresh && typeof fresh.content === "string") {
              const markdown = imageMarkdown(core.imageAlt(marker.prompt), result.path);
              const start = offset == null ? -1 : marker.start + offset;
              if (start >= 0 && fresh.content.slice(start, start + marker.raw.length) === marker.raw) {
                fresh.content = fresh.content.slice(0, start) + markdown + fresh.content.slice(start + marker.raw.length);
                const updated = await tavo.message.update({ id: message.id, content: fresh.content });
                written = updated != null;
                if (written) offset += markdown.length - marker.raw.length;
              } else if (fresh.content.includes(marker.raw)) {
                fresh.content = fresh.content.replace(marker.raw, () => markdown);
                const updated = await tavo.message.update({ id: message.id, content: fresh.content });
                written = updated != null;
                offset = null;
              }
            }
            done[key] = result.path;
            generated += 1;
            await tavo.variable.set(K.done, pruneMap(done));
            await addGallery({
              id: "img-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
              path: result.path,
              mimeType: result.mimeType,
              prompt: marker.prompt,
              mode: cfg.mode,
              createdAt: (/* @__PURE__ */ new Date()).toISOString(),
              chatId: id,
              messageId: message.id,
              metadata: result.metadata || {},
              size: result.size || 0
            });
            count += 1;
            if (!written) toast(tr("toast.writebackSkipped"));
          } catch (e) {
            if (e && e.code === "CANCELLED") {
              cancelled = true;
              toast(tr("toast.cancelled"));
            } else {
              toast(tr("toast.failed", { error: fail(e && e.code) }));
            }
          } finally {
            inflight.delete(key);
            status(false, "idle");
          }
          if (cancelled) break;
        }
        return { count };
      }
      function enqueue(task) {
        queue = queue.then(task, task).catch(() => void 0);
        return queue;
      }
      function pruneAutoMap(map) {
        const keys = Object.keys(map);
        if (keys.length <= 300) return map;
        const next = {};
        for (const key of keys.slice(keys.length - 300)) next[key] = map[key];
        return next;
      }
      function recordAutoLast(record) {
        try {
          const maybe = tavo.variable.set(K.autoLast, record);
          if (maybe && typeof maybe.catch === "function") maybe.catch(() => {
          });
        } catch (_) {
        }
      }
      async function plannerChat(cfg, content, model) {
        const base = String(cfg.plannerUrl || "").trim();
        if (!base) throw Object.assign(new Error("MISSING_PLANNER_URL"), { code: "MISSING_PLANNER_URL" });
        const url = /\/chat\/completions$/i.test(base) ? base : http.joinUrl(base, "/chat/completions");
        const headers = { "content-type": "application/json" };
        const key = String(cfg.plannerKey || "").trim();
        if (key) headers.authorization = "Bearer " + key;
        const timeout = Math.max(5, Number(cfg.plannerTimeout) || 120) * 1e3;
        const selectedModel = String(model || cfg.plannerModel || "").trim();
        if (!selectedModel) throw Object.assign(new Error("MISSING_PLANNER_MODEL"), { code: "MISSING_PLANNER_MODEL" });
        const response = await http.request(url, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: selectedModel,
            messages: [{ role: "user", content }],
            temperature: 0.7,
            stream: false
          })
        }, { timeout });
        await http.ensureOk(response);
        const data = await http.readJSON(response);
        const text = data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : "";
        if (typeof text !== "string" || !text.trim()) {
          throw Object.assign(new Error("EMPTY_PLANNER"), { code: "EMPTY_PLANNER" });
        }
        return text;
      }
      async function plannerGenerate(cfg, content) {
        if (String(cfg.plannerMode || "tavo") !== "custom") {
          return {
            text: await tavo.text.generate(content, { context: false }),
            source: "tavo",
            model: ""
          };
        }
        const model = String(cfg.plannerModel || "").trim();
        if (!model) throw Object.assign(new Error("MISSING_PLANNER_MODEL"), { code: "MISSING_PLANNER_MODEL" });
        return {
          text: await plannerChat(cfg, content, model),
          source: "api",
          model
        };
      }
      async function planAutoPrompt(cfg) {
        const recent = await tavo.message.find([-6, -1], { hidden: false });
        const context = recent.map((item) => (item.role === "user" ? "User: " : "Character: ") + String(item.content || "")).join("\n").slice(-5e3);
        const mode = String(cfg.autoIllustrateMode || "smart");
        const customInstruction = String(cfg.autoInstruction || "").trim();
        const instruction = customInstruction || tr(mode === "always" ? "auto.instruction.always" : "auto.instruction.smart");
        const style = String(cfg.autoIllustrateStyle || "").trim();
        const promptText = instruction + (style ? "\n" + tr("auto.style", { style }) : "");
        const started = Date.now();
        const content = promptText + "\n\n" + context;
        const generated = await plannerGenerate(cfg, content);
        const raw = generated.text;
        const source = generated.source;
        const model = generated.model;
        const cleaned = String(raw || "").trim().replace(/^```[a-z]*\n?/i, "").replace(/```$/g, "").trim();
        const refusal = core.isRefusal(cleaned);
        const normalized = cleaned.replace(/^[*_`"'\s]+|[*_`"'\s]+$/g, "");
        const noImage = !cleaned || /^NO_IMAGE\b/i.test(normalized) || refusal;
        const prompt = noImage ? "" : cleaned.split("\n")[0].trim().replace(/^["'\u201c\u201d]+|["'\u201c\u201d]+$/g, "").slice(0, 800);
        return { raw: String(raw || ""), cleaned, prompt, noImage, refusal, mode, source, model, ms: Date.now() - started };
      }
      async function autoIllustrate(message, cfg) {
        const id = await chatId();
        const epoch = chatEpoch;
        const effective = await effectiveConfig();
        if (strictMarkers(effective) || !effective.autoGenerate || !effective.autoIllustrate) return { skipped: true };
        const key = id + ":" + message.id;
        const done = await tavo.variable.get(K.auto) || {};
        if (done[key] || inflight.has("auto:" + key)) return { skipped: true };
        inflight.add("auto:" + key);
        status(true, "planning");
        let plannedPrompt = "";
        try {
          const plan = await planAutoPrompt(effective);
          if (epoch !== chatEpoch) return { skipped: true };
          if (strictMarkers(config())) return { skipped: true, reason: "strict-markers" };
          if (!plan.prompt) {
            const reason = plan.refusal ? "refusal" : plan.noImage ? "no_image" : "empty";
            done[key] = { status: "skip", reason, at: (/* @__PURE__ */ new Date()).toISOString() };
            await tavo.variable.set(K.auto, pruneAutoMap(done));
            recordAutoLast({ status: "skip", reason, messageId: message.id, raw: String(plan.raw || "").slice(0, 400), at: (/* @__PURE__ */ new Date()).toISOString() });
            return { skipped: true, reason };
          }
          const prompt = plan.prompt;
          plannedPrompt = prompt;
          status(true, "generating");
          const result = await generateImage(prompt, { negativePrompt: effective.negativePrompt });
          if (epoch !== chatEpoch) {
            await discardImage(result);
            return { skipped: true };
          }
          const fresh = await tavo.message.get(message.id);
          let written = false;
          if (fresh && String(fresh.content || "") === String(message.content || "")) {
            const updated = await tavo.message.update({
              id: message.id,
              content: String(fresh.content || "") + "\n\n" + imageMarkdown(core.imageAlt(prompt), result.path)
            });
            written = updated != null;
          }
          done[key] = { status: "done", prompt, path: result.path, at: (/* @__PURE__ */ new Date()).toISOString() };
          recordAutoLast({ status: "done", prompt, path: result.path, written, messageId: message.id, at: (/* @__PURE__ */ new Date()).toISOString() });
          await tavo.variable.set(K.auto, pruneAutoMap(done));
          await addGallery({
            id: "img-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
            path: result.path,
            mimeType: result.mimeType,
            prompt,
            mode: effective.mode,
            createdAt: (/* @__PURE__ */ new Date()).toISOString(),
            chatId: id,
            messageId: message.id,
            metadata: Object.assign({ auto: true }, result.metadata || {}),
            size: result.size || 0
          });
          return { created: true, path: result.path, prompt, written };
        } catch (e) {
          if (e && e.code !== "CANCELLED") {
            recordAutoLast({ status: "error", code: e && e.code || "ERROR", prompt: plannedPrompt, messageId: message.id, at: (/* @__PURE__ */ new Date()).toISOString() });
          }
          if (!autoErrorShown && e && e.code !== "CANCELLED") {
            autoErrorShown = true;
            toast(tr("toast.autoFailed", { error: fail(e && e.code) }));
          }
          return { skipped: true, error: e && e.code || "ERROR" };
        } finally {
          inflight.delete("auto:" + key);
          status(false, "idle");
        }
      }
      async function handleCommand(action, payload, requestId) {
        const cfg = await effectiveConfig();
        switch (action) {
          case "generate": {
            const prompt = core.requirePrompt(payload.prompt);
            status(true, "generating");
            const chatAtStart = await chatId();
            const epoch = chatEpoch;
            try {
              const result = await generateImage(prompt, {
                negativePrompt: payload.negativePrompt,
                referencePath: payload.referencePath,
                kind: payload.kind,
                requestId
              });
              if (epoch !== chatEpoch) {
                await discardImage(result);
                throw cancelledError();
              }
              let messageId = payload.targetMessageId;
              if (messageId != null) {
                const target = await tavo.message.get(messageId);
                if (target) {
                  const content = String(target.content || "") + "\n\n" + imageMarkdown(core.imageAlt(prompt), result.path);
                  await tavo.message.update({ id: messageId, content });
                }
              } else {
                messageId = await appendIllustration(result, prompt, await lastCharacterId());
              }
              const item = await addGallery({
                id: "img-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
                path: result.path,
                mimeType: result.mimeType,
                prompt,
                mode: cfg.mode,
                createdAt: (/* @__PURE__ */ new Date()).toISOString(),
                chatId: chatAtStart,
                messageId: messageId == null ? null : messageId,
                metadata: result.metadata || {},
                size: result.size || 0
              });
              return { id: item.id, path: result.path, messageId, mimeType: result.mimeType, prompt };
            } finally {
              status(false, "idle");
            }
          }
          case "plan": {
            const context = String(payload.text || "").trim();
            let source = context;
            if (!source) {
              const recent = await tavo.message.find([-6, -1], { hidden: false });
              source = recent.map((message) => String(message.content || "")).join("\n").slice(-4e3);
            }
            if (!source) throw Object.assign(new Error("EMPTY_CONTEXT"), { code: "EMPTY_CONTEXT" });
            const instruction = tr("plan.instruction");
            const generated = await plannerGenerate(cfg, instruction + "\n\n" + source);
            const prompt = String(generated.text || "").trim().replace(/^```[a-z]*\n?|```$/g, "").trim();
            if (!prompt) throw Object.assign(new Error("EMPTY_PROMPT"), { code: "EMPTY_PROMPT" });
            return { prompt: core.truncate(prompt, 2e3) };
          }
          case "gallery":
            return { items: await gallery() };
          case "galleryStats": {
            const items = await gallery();
            return {
              count: items.length,
              bytes: items.reduce((sum, item) => sum + (Number(item.size) || 0), 0)
            };
          }
          case "clearGallery": {
            return withGalleryLock(async () => {
              const items = await gallery();
              let removed = 0;
              for (const item of items) {
                if (!item || !item.path) continue;
                const referenced = await pathReferenced(item.path, item.messageId);
                if (!referenced) {
                  try {
                    await tavo.file.delete(item.path, { scope: "global" });
                    removed += 1;
                  } catch (_) {
                  }
                }
              }
              await tavo.variable.set(K.gallery, [], "global");
              emit("chatu8-gallery-changed", {});
              return { removed, items: [] };
            });
          }
          case "refs":
            return { items: await refsList() };
          case "importRef": {
            if (!tavo.file || typeof tavo.file.import !== "function") {
              throw Object.assign(new Error("NO_FILE_API"), { code: "NO_FILE_API" });
            }
            const picked = await tavo.file.import({ extensions: ["png", "jpg", "jpeg", "webp"], multiple: true });
            const files = Array.isArray(picked) ? picked : picked ? [picked] : [];
            const refs = await refsList();
            let added = 0;
            for (const file of files.slice(0, 8)) {
              if (!file || !file.path) continue;
              const size = Number(file.size) || 0;
              if (size > 12 * 1024 * 1024) continue;
              let dataUrl;
              try {
                dataUrl = await tavo.file.load(file.path, { encoding: "dataUrl" });
              } catch (_) {
                continue;
              }
              if (!dataUrl) continue;
              const ext = (String(file.name || "").match(/\.(png|jpe?g|webp)$/i) || [".png"])[0];
              const path = await tavo.file.save("chatu8-ref-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6) + ext, dataUrl, { scope: "global" });
              refs.unshift({
                id: "ref-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
                path,
                name: String(file.name || path),
                size,
                kind: "vibe",
                createdAt: (/* @__PURE__ */ new Date()).toISOString()
              });
              added += 1;
            }
            const trimmed = refs.slice(0, 50);
            await tavo.variable.set(K.refs, trimmed, "global");
            return { items: trimmed, added };
          }
          case "deleteRef": {
            const refs = await refsList();
            const item = refs.find((entry) => String(entry.id) === String(payload.id));
            const next = refs.filter((entry) => String(entry.id) !== String(payload.id));
            await tavo.variable.set(K.refs, next, "global");
            if (item && item.path) {
              try {
                await tavo.file.delete(item.path, { scope: "global" });
              } catch (_) {
              }
            }
            const active = await tavo.variable.get(K.refsActive).catch(() => null) || {};
            if (Array.isArray(active.ids)) {
              active.ids = active.ids.filter((id) => String(id) !== String(payload.id));
              await tavo.variable.set(K.refsActive, active);
            }
            return { items: next };
          }
          case "setRefs": {
            const ids = Array.isArray(payload.ids) ? payload.ids.map(String).slice(0, 4) : [];
            const active = {
              ids,
              strength: clampRange(payload.strength, 1, 0, 5),
              info: clamp01(payload.info, 1)
            };
            await tavo.variable.set(K.refsActive, active);
            return active;
          }
          case "setRefKind": {
            const kinds = ["vibe", "character", "character_style", "style", "costume"];
            const kind = kinds.includes(payload.kind) ? payload.kind : "vibe";
            const refs = await refsList();
            const item = refs.find((entry) => String(entry.id) === String(payload.id));
            if (item) item.kind = kind;
            await tavo.variable.set(K.refs, refs, "global");
            return { items: refs };
          }
          case "delete":
            return { item: await removeGallery(payload.id) };
          case "export": {
            const item = (await gallery()).find((entry) => String(entry.id) === String(payload.id));
            if (!item) throw Object.assign(new Error("NOT_FOUND"), { code: "NOT_FOUND" });
            await tavo.file.export(item.path);
            return { path: item.path };
          }
          case "preview": {
            const item = (await gallery()).find((entry) => String(entry.id) === String(payload.id));
            if (!item) throw Object.assign(new Error("NOT_FOUND"), { code: "NOT_FOUND" });
            tavo.utils.preview(item.path);
            return { path: item.path };
          }
          case "presets":
            return {
              items: await presets(),
              active: await tavo.variable.get(K.activePreset, "global").catch(() => null)
            };
          case "savePreset": {
            const name = String(payload.name || "").trim();
            if (!name) throw Object.assign(new Error("EMPTY_NAME"), { code: "EMPTY_NAME" });
            const list = await presets();
            const next = list.filter((item) => item.name !== name);
            const saved = {
              name,
              prefix: String(payload.prefix || ""),
              suffix: String(payload.suffix || ""),
              negative: String(payload.negative || ""),
              params: sanitizeParams(payload.params)
            };
            next.unshift(saved);
            await tavo.variable.set(K.presets, next.slice(0, 50), "global");
            const active = await tavo.variable.get(K.activePreset, "global").catch(() => null);
            const activeName = active && typeof active === "object" ? active.name : active;
            if (activeName === name) await tavo.variable.set(K.activePreset, saved, "global");
            return { items: next, activePreset: activeName === name ? saved : active };
          }
          case "deletePreset": {
            const list = (await presets()).filter((item) => item.name !== payload.name);
            await tavo.variable.set(K.presets, list, "global");
            const active = await tavo.variable.get(K.activePreset, "global").catch(() => null);
            const activeName = active && typeof active === "object" ? active.name : active;
            if (activeName === payload.name) {
              await tavo.variable.set(K.activePreset, null, "global");
              return { items: list, activePreset: null };
            }
            return { items: list, activePreset: active };
          }
          case "setPreset": {
            const item = (await presets()).find((entry) => entry.name === payload.name) || null;
            await tavo.variable.set(K.activePreset, item, "global");
            return { preset: item };
          }
          case "connection": {
            if (cfg.mode === "tavo") {
              const available = typeof tavo.image.isAvailable === "function" ? await tavo.image.isAvailable() : false;
              return { ok: available, mode: "tavo" };
            }
            return providers.testConnection(cfg);
          }
          case "config": {
            return {
              mode: cfg.mode,
              autoGenerate: Boolean(cfg.autoGenerate),
              startTag: cfg.startTag,
              endTag: cfg.endTag,
              width: cfg.width,
              height: cfg.height,
              steps: cfg.steps,
              activePreset: await tavo.variable.get(K.activePreset, "global").catch(() => null)
            };
          }
          case "importSettings": {
            const picked = await tavo.file.import({ extensions: ["json"] });
            const files = Array.isArray(picked) ? picked : picked ? [picked] : [];
            if (!files.length) return { imported: 0, cancelled: true };
            const raw = await tavo.file.load(files[0].path, { encoding: "utf8" });
            let data;
            try {
              data = JSON.parse(raw);
            } catch (_) {
              throw Object.assign(new Error("INVALID_JSON"), { code: "INVALID_JSON" });
            }
            if (!data || typeof data !== "object") throw Object.assign(new Error("INVALID_JSON"), { code: "INVALID_JSON" });
            const incoming = Array.isArray(data.presets) ? data.presets : Array.isArray(data) ? data : [];
            const existing = await presets();
            const byName = new Map(existing.map((item) => [item.name, item]));
            let imported = 0;
            for (const preset of incoming.slice(0, 50)) {
              if (!preset || typeof preset.name !== "string" || !preset.name.trim()) continue;
              const name = preset.name.trim();
              const record = {
                name,
                prefix: String(preset.prefix || ""),
                suffix: String(preset.suffix || ""),
                negative: String(preset.negative || ""),
                params: sanitizeParams(preset.params)
              };
              if (!byName.has(name)) imported += 1;
              byName.set(name, record);
            }
            const next = Array.from(byName.values()).slice(0, 50);
            await tavo.variable.set(K.presets, next, "global");
            const activeRaw = data.activePreset;
            const activeName = activeRaw && typeof activeRaw === "object" ? activeRaw.name : activeRaw;
            const active = activeName ? next.find((item) => item.name === activeName) || null : null;
            if (data.activePreset !== void 0) await tavo.variable.set(K.activePreset, active, "global");
            if (data.artist && typeof data.artist === "object" && !Array.isArray(data.artist)) {
              const artist = {
                enabled: !!data.artist.enabled,
                at: data.artist.at !== false,
                items: (Array.isArray(data.artist.items) ? data.artist.items : []).map((item) => ({ name: String(item && item.name || "").trim(), tags: String(item && item.tags || "").trim() })).filter((item) => item.tags)
              };
              await tavo.variable.set(K.artist, artist, "global");
            }
            if (typeof data.worldbookSel === "string" && data.worldbookSel.trim()) {
              await tavo.variable.set(K.worldbookSel, data.worldbookSel.trim(), "global");
            }
            return { imported, presets: next, activePreset: active, configIgnored: true };
          }
          case "exportSettings": {
            const safe = {};
            for (const key of Object.keys(cfg)) {
              if (/key|token|auth|password|secret/i.test(key)) continue;
              safe[key] = cfg[key];
            }
            const artist = await artistSettings(cfg);
            const rawPresets = await presets();
            const exportPresets = rawPresets.map((item) => ({
              name: String(item.name || ""),
              prefix: String(item.prefix || ""),
              suffix: String(item.suffix || ""),
              negative: String(item.negative || ""),
              params: sanitizeParams(item.params)
            }));
            const rawActive = await tavo.variable.get(K.activePreset, "global").catch(() => null);
            const active = rawActive && typeof rawActive === "object" ? {
              name: String(rawActive.name || ""),
              prefix: String(rawActive.prefix || ""),
              suffix: String(rawActive.suffix || ""),
              negative: String(rawActive.negative || ""),
              params: sanitizeParams(rawActive.params)
            } : rawActive;
            const payload2 = {
              format: "chatu8-settings",
              version: 1,
              exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
              config: safe,
              presets: exportPresets,
              activePreset: active,
              artist: { enabled: artist.artistEnabled, at: artist.artistAt, items: artist.artists },
              worldbookSel: await selectedWorldbookName(cfg)
            };
            const path = await tavo.file.save("chatu8-settings.json", JSON.stringify(payload2, null, 2), { scope: "global" });
            await tavo.file.export(path);
            return { path };
          }
          case "cancel": {
            const rid = payload && payload.requestId;
            if (rid != null) {
              const controller = controllers.get(String(rid));
              if (!controller) return { cancelled: false };
              try {
                controller.abort();
              } catch (_) {
              }
              return { cancelled: true };
            }
            const any = controllers.size > 0 || backgroundControllers.size > 0;
            abortAllControllers();
            return { cancelled: any };
          }
          case "getArtist": {
            const cfg2 = config();
            const value = await artistSettings(cfg2);
            return { enabled: value.artistEnabled, at: value.artistAt, items: value.artists };
          }
          case "setArtist": {
            const items = (Array.isArray(payload && payload.items) ? payload.items : []).map((item) => ({
              name: String(item && item.name || "").trim(),
              tags: String(item && item.tags || "").trim()
            })).filter((item) => item.tags);
            const record = { enabled: !!(payload && payload.enabled), at: !(payload && payload.at === false), items };
            await tavo.variable.set(K.artist, record, "global");
            return record;
          }
          case "worldbookStatus":
            return await worldbookSnapshot(cfg);
          case "selectWorldbook": {
            const name = String(payload && payload.name || "").trim();
            if (!name) throw Object.assign(new Error("EMPTY_NAME"), { code: "EMPTY_NAME" });
            await tavo.variable.set(K.worldbookSel, name, "global");
            const next = await effectiveConfig();
            await ensureWorldbook(next, { force: true });
            return await worldbookSnapshot(next);
          }
          case "createWorldbook": {
            const next = await effectiveConfig();
            await ensureWorldbook(next, { create: true, write: true, force: true });
            return await worldbookSnapshot(next);
          }
          case "writeWorldbook": {
            const next = await effectiveConfig();
            await ensureWorldbook(next, { write: true, force: true });
            return await worldbookSnapshot(next);
          }
          case "linkWorldbook":
            return await setWorldbookLink(true);
          case "unlinkWorldbook":
            return await setWorldbookLink(false);
          case "floatState":
            return { visible: await tavo.variable.get(K.floatVisible) !== false };
          case "setFloat": {
            const visible = !(payload && payload.visible === false);
            await tavo.variable.set(K.floatVisible, visible);
            return { visible };
          }
          case "latestImage": {
            const id = await chatId();
            const items = await gallery();
            const item = items.find((entry) => String(entry.chatId) === String(id) && !/^video\//i.test(String(entry.mimeType || "")) && !/\.(mp4|webm)([?#]|$)/i.test(String(entry.path || ""))) || null;
            return { item };
          }
          case "autoCheck": {
            const targetId = payload && payload.messageId;
            if (targetId == null) return { action: "missing" };
            const target = await tavo.message.get(targetId);
            if (!target) return { action: "missing" };
            return { action: handleNewMessage(target, "poll") };
          }
          default:
            throw Object.assign(new Error("UNKNOWN_ACTION"), { code: "UNKNOWN_ACTION" });
        }
      }
      safeOn("chatu8-command", async (event) => {
        const requestId = event && event.requestId;
        const action = event && event.action;
        try {
          const result = await handleCommand(action, event && event.payload || {}, requestId);
          emit("chatu8-result", { requestId, ok: true, result });
        } catch (e) {
          emit("chatu8-result", {
            requestId,
            ok: false,
            error: { code: e && e.code || "ERROR", message: fail(e && e.code) }
          });
        }
      });
      function safeOn(type, handler) {
        try {
          tavo.plugin.on(type, handler);
        } catch (_) {
        }
      }
      function safeAction(method, id, handler) {
        try {
          if (tavo.plugin && typeof tavo.plugin[method] === "function") tavo.plugin[method](id, handler);
        } catch (_) {
        }
      }
      function handleNewMessage(message, source) {
        const cfg = config();
        const content = String(message && message.content || "");
        const info = {
          at: (/* @__PURE__ */ new Date()).toISOString(),
          source: source || "added",
          messageId: message && message.id,
          role: message && message.role,
          hidden: !!(message && message.hidden),
          length: content.trim().length,
          hasImage: /!\[[^\]]*\]\(files\//.test(content),
          enabled: !!cfg.enabled,
          autoIllustrate: !!cfg.autoIllustrate,
          autoGenerate: !!cfg.autoGenerate,
          action: "ignored"
        };
        const mark = (action) => {
          info.action = action;
          try {
            const maybe = tavo.variable.set(K.autoEvent, info);
            if (maybe && typeof maybe.catch === "function") maybe.catch(() => {
            });
          } catch (_) {
          }
        };
        if (!cfg.enabled) {
          mark("disabled");
          return "disabled";
        }
        if (!message || message.role !== "assistant" || message.hidden) {
          mark("not-assistant");
          return "not-assistant";
        }
        if (ownMessages.has(message.id)) {
          mark("own-message");
          return "own-message";
        }
        let markers = [];
        try {
          markers = core.extractMarkers(content, cfg);
        } catch (_) {
          markers = [];
        }
        if (markers.length) {
          mark("marker");
          if (cfg.autoGenerate) {
            const epoch = chatEpoch;
            enqueue(() => epoch === chatEpoch && config().enabled && config().autoGenerate ? illustrateMessage(message) : void 0);
          }
          return "marker";
        }
        if (core.isRefusal(content)) {
          mark("refusal");
          return "refusal";
        }
        if (promptSourceOf(cfg) === "worldbook") {
          mark("worldbook-only");
          return "worldbook-only";
        }
        if (strictMarkers(cfg)) {
          mark("strict-markers");
          return "strict-markers";
        }
        if (!cfg.autoGenerate || !cfg.autoIllustrate) {
          mark("auto-off");
          return "auto-off";
        }
        if (info.hasImage) {
          mark("has-image");
          return "has-image";
        }
        if (content.trim().length < 20) {
          mark("too-short");
          return "too-short";
        }
        mark("auto");
        enqueue(() => autoIllustrate(message, cfg));
        return "auto";
      }
      safeOn("message:added", (event) => {
        if (event && event.message) handleNewMessage(event.message, "added");
      });
      safeOn("message:changed", (event) => {
        if (!event || !event.message) return;
        const change = event.change;
        if (change && change !== "added" && change !== "updated") return;
        if (change === "updated") {
          const cfg = config();
          let markers = [];
          try {
            markers = core.extractMarkers(String(event.message.content || ""), cfg);
          } catch (_) {
            markers = [];
          }
          if (!markers.length) return;
        }
        handleNewMessage(event.message, "changed");
      });
      safeOn("chat:opened", (event) => {
        abortAllControllers();
        chatEpoch += 1;
        inflight.clear();
        ownMessages.clear();
        currentChatId = event && event.chatId != null ? event.chatId : null;
        emit("chatu8-chat-changed", { chatId: currentChatId });
        setTimeout(autoLinkWorldbook, 1200);
      });
      safeOn("chat:closed", () => {
        abortAllControllers();
        chatEpoch += 1;
        currentChatId = null;
        emit("chatu8-chat-changed", { chatId: null });
        inflight.clear();
        ownMessages.clear();
      });
      safeAction("onInputAction", "chatu8-panel", async () => {
        emit("chatu8-open-panel", { tab: "editor" });
      });
      safeAction("onSidebarAction", "chatu8-panel", async () => {
        emit("chatu8-open-panel", { tab: "editor" });
      });
      safeAction("onInputAction", "chatu8-float-toggle", async () => {
        emit("chatu8-float-toggle", {});
      });
      safeAction("onInputAction", "chatu8-quick", async () => {
        const cfg = await effectiveConfig();
        let prompt = "";
        try {
          prompt = String(await tavo.input.get()).trim();
        } catch (_) {
          prompt = "";
        }
        if (!prompt) {
          const answer = await tavo.utils.ask({ question: tr("ask.prompt") });
          if (!answer || answer.status !== "answered") return;
          prompt = String(answer.answer || "").trim();
        }
        if (!prompt) return;
        status(true, "generating");
        try {
          const chatAtStart = await chatId();
          const epoch = chatEpoch;
          const result = await generateImage(prompt, {});
          if (epoch !== chatEpoch) {
            await discardImage(result);
            throw cancelledError();
          }
          const messageId = await appendIllustration(result, prompt, await lastCharacterId());
          await addGallery({
            id: "img-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
            path: result.path,
            mimeType: result.mimeType,
            prompt,
            mode: cfg.mode,
            createdAt: (/* @__PURE__ */ new Date()).toISOString(),
            chatId: chatAtStart,
            messageId: messageId == null ? null : messageId,
            metadata: result.metadata || {},
            size: result.size || 0
          });
          toast(tr("toast.done"));
        } catch (e) {
          toast(tr("toast.failed", { error: fail(e && e.code) }));
        } finally {
          status(false, "idle");
        }
      });
      safeAction("onLastMessageAction", "chatu8-illustrate", async (event) => {
        const message = await tavo.message.get(event.messageId);
        if (!message) return;
        const cfg = await effectiveConfig();
        const markers = core.extractMarkers(message.content, cfg);
        if (markers.length) {
          await enqueue(() => illustrateMessage(message));
          return;
        }
        const answer = await tavo.utils.ask({
          question: tr("ask.prompt"),
          defaultValue: core.truncate(String(message.content || "").replace(/\s+/g, " "), 120)
        });
        if (!answer || answer.status !== "answered") return;
        const prompt = String(answer.answer || "").trim();
        if (!prompt) return;
        status(true, "generating");
        try {
          const chatAtStart = await chatId();
          const epoch = chatEpoch;
          const result = await generateImage(prompt, {});
          if (epoch !== chatEpoch) {
            await discardImage(result);
            throw cancelledError();
          }
          const target = await tavo.message.get(event.messageId);
          if (target) {
            await tavo.message.update({
              id: event.messageId,
              content: String(target.content || "") + "\n\n" + imageMarkdown(core.imageAlt(prompt), result.path)
            });
          }
          await addGallery({
            id: "img-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6),
            path: result.path,
            mimeType: result.mimeType,
            prompt,
            mode: cfg.mode,
            createdAt: (/* @__PURE__ */ new Date()).toISOString(),
            chatId: chatAtStart,
            messageId: target ? event.messageId : null,
            metadata: result.metadata || {},
            size: result.size || 0
          });
          toast(tr(target ? "toast.done" : "toast.writebackSkipped"));
        } catch (e) {
          toast(tr("toast.failed", { error: fail(e && e.code) }));
        } finally {
          status(false, "idle");
        }
      });
      setTimeout(autoLinkWorldbook, 3e3);
    }
  });
  require_entry();
})();
