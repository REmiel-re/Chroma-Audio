      /* ------------------------------------------------------------------
         lyrics.js — 歌词匹配、存档与叠层
         做法：一条纵向滚动的歌词轨道，窗口只露出三行（上/中下），
         当前行滚到中间并放大高亮，切行时整条轨道平滑上移。
         对外 API（挂在 window.Lyrics 上）：
           collectFiles(files)  收集拖入的 .lrc/.txt（按严格同名配对）
           acceptDropped(files) 只拖了歌词时，按严格同名匹配当前曲目
           onTrackChange(track) 切歌时调用
           forceTime(t)         调试用：立刻按 t 秒渲染
           removeForCurrent()   删除当前曲目的歌词记录
         ------------------------------------------------------------------ */
      const Lyrics = (() => {
        const LS_ENABLED = "chroma-lyrics-enabled-v1";
        const LS_STORE = "chroma-lyrics-store-v1";

        const state = {
          enabled: localStorage.getItem(LS_ENABLED) !== "0",
          entries: [],
          meta: {},
          encoding: "",
          source: "",
          key: "",
          idx: -2,
          offset: 0,
        };

        const sidecars = new Map(); // 小写基名 -> File[]（普通导入/拖入的旁挂歌词，可能有多份同名）
        let store = {};
        try { store = JSON.parse(localStorage.getItem(LS_STORE) || "{}"); } catch { store = {}; }

        // 每次切歌 / 绑定 / 删除都递增：异步读完文件时拿它比对，
        // 过期结果直接丢弃，避免快速切歌时把上一首的歌词贴到新歌上。
        let loadSeq = 0;

        let dom = null;
        let rows = [];
        let track = null;
        let rafId = 0;
        let lastRender = 0;

        /* ---------- 文案（跟随页面语言，不碰原 I18N 表） ---------- */
        const STR = {
          zh: {
            showLyrics: "显示歌词",
            bind: "绑定歌词…",
            remove: "删除歌词",
            unbound: "未绑定",
            sidecar: "同名歌词",
            folder: "目录歌词",
            bound: "已绑定",
            noTimeline: "这份文件里没有时间轴",
            noMatch: "未找到匹配的单曲",
            lyricsAmbiguousOne: "有多份同名歌词，请手动绑定一份",
            boundToast: "已绑定歌词",
            removed: "已删除本首歌词",
            readFail: "读取歌词文件失败",
            trim: "歌词库已满，已清理旧歌词",
            full: "歌词库已满，本次未保存",
            tOK: "时长吻合",
            tShort: "短 {n}",
            tLong: "长 {n}",
            tBeyond: "{n} 句越界",
            tShortToast: "歌词比音频短 {n}",
            tLongToast: "歌词比音频长 {n}",
            tBeyondToast: "有 {n} 句超出音频长度",
          },
          en: {
            showLyrics: "Show lyrics",
            bind: "Bind lyrics…",
            remove: "Remove lyrics",
            unbound: "Not bound",
            sidecar: "Same-name file",
            folder: "Folder file",
            bound: "Bound",
            noTimeline: "No timeline in this file",
            noMatch: "No matching track",
            lyricsAmbiguousOne: "Several same-name lyrics — bind one manually",
            boundToast: "Lyrics bound",
            removed: "Lyrics removed",
            readFail: "Could not read the file",
            trim: "Lyrics storage full — old entries cleared",
            full: "Lyrics storage full — not saved",
            tOK: "duration ok",
            tShort: "short {n}",
            tLong: "long {n}",
            tBeyond: "{n} lines out",
            tShortToast: "lyrics end {n} before the audio",
            tLongToast: "lyrics run {n} past the audio",
            tBeyondToast: "{n} lines past the audio end",
          },
        };

        function langKey() {
          return document.documentElement.lang === "en" ? "en" : "zh";
        }
        function L(key) {
          return (STR[langKey()] || STR.zh)[key] || key;
        }
        // 校验这份歌词和当前音频对不对得上：只看时间轴长度与越界句数。
        // 判定宁可宽松——很多 lrc 本来就比音频短（尾奏没歌词），不能当错误。
        function verify() {
          const out = { level: "ok", notes: [], end: 0, dur: 0 };
          const list = state.entries;
          if (!list.length) return out;
          const off = state.offset || 0;
          const a = document.getElementById("audio");
          const dur = a && isFinite(a.duration) && a.duration > 0 ? a.duration : 0;
          out.end = (list[list.length - 1].t - off) / 1000;
          out.dur = dur;
          if (!dur) return out;
          let beyond = 0;
          for (const e of list) if ((e.t - off) / 1000 > dur + 2) beyond++;
          if (out.end > dur + 3) {
            out.notes.push({ key: "tLong", arg: fmtSec(out.end - dur) });
          } else if (dur - out.end > Math.max(15, dur * 0.08)) {
            out.notes.push({ key: "tShort", arg: fmtSec(dur - out.end) });
          }
          if (beyond) out.notes.push({ key: "tBeyond", arg: beyond });
          if (out.notes.length) out.level = "warn";
          return out;
        }

        function fmtSec(s) {
          return `${(Math.round(s * 10) / 10).toFixed(1)}s`;
        }

        // 状态行里的简短校验标记；完整句子留给 title 提示与 toast
        function verifyMark(v) {
          if (!v.dur) return "";
          if (v.level === "ok") return L("tOK");
          const n = v.notes[0];
          return "⚠ " + L(n.key).replace("{n}", n.arg);
        }

        function verifyToast(v) {
          return v.notes.map((n) => L(n.key.replace("tShort", "tShortToast").replace("tLong", "tLongToast").replace("tBeyond", "tBeyondToast")).replace("{n}", n.arg)).join("，");
        }

        function statusText() {
          if (!state.entries.length) return L("unbound");
          const label =
            state.source === "folder" ? L("folder") : state.source === "sidecar" ? L("sidecar") : L("bound");
          const base = `${label} · ${state.encoding}`;
          const mark = verifyMark(verify());
          return mark ? `${base} · ${mark}` : base;
        }
        // 语言切换时把歌词区自己那几处文案刷一遍
        function localize() {
          const setText = (id, text) => {
            const el = document.getElementById(id);
            if (el) el.textContent = text;
          };
          setText("lyricsToggleLabel", L("showLyrics"));
          setText("bindLyrics", L("bind"));
          setText("removeLyrics", L("remove"));
          syncSwitch();
          setStatus(statusText());
        }

        /* ---------- 编码与解析 ---------- */
        function decodeBuffer(buffer) {
          const b = new Uint8Array(buffer);
          if (b[0] === 0xff && b[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(b), encoding: "utf-16le" };
          if (b[0] === 0xfe && b[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(b), encoding: "utf-16be" };
          const body = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b;
          try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(body), encoding: "utf-8" }; }
          catch { return { text: new TextDecoder("gb18030").decode(b), encoding: "gb18030" }; }
        }

        const TIME_RE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
        const toMs = (m, s, f) =>
          (+m * 60 + +s) * 1000 + (f == null ? 0 : f.length === 3 ? +f : f.length === 2 ? +f * 10 : +f * 100);

        function parseLrc(text) {
          const meta = {};
          const entries = [];
          for (const rawLine of text.split(/\r\n|\r|\n/)) {
            const line = rawLine.trim();
            if (!line) continue;
            const mm = line.match(/^\[([a-zA-Z#]+):(.*)\]$/);
            if (mm && !/^\d/.test(mm[1])) { meta[mm[1].toLowerCase()] = mm[2]; continue; }
            const times = [...line.matchAll(TIME_RE)].map((x) => toMs(x[1], x[2], x[3]));
            if (!times.length) continue;
            const body = line.replace(TIME_RE, "").trim();
            if (!body) continue;
            for (const t of times) entries.push({ t, text: body });
          }
          entries.sort((a, b) => a.t - b.t);
          // 同时间戳的两行：第二行当译文，并进同一行显示
          for (let i = 0; i < entries.length; i++) {
            const next = entries[i + 1];
            if (next && next.t === entries[i].t) { entries[i].text = entries[i].text + "\n" + next.text; }
          }
          return { meta, entries: dedupe(entries), text };
        }

        function dedupe(entries) {
          const out = [];
          for (const e of entries) {
            const prev = out[out.length - 1];
            if (prev && prev.t === e.t) continue;
            out.push(e);
          }
          return out;
        }

        function fingerprint(file) {
          return `${file.name}|${file.size}|${file.lastModified || 0}`;
        }

        function baseName(name) {
          return name.replace(/\.[^.]+$/, "").toLowerCase();
        }

        // 新曲目的歌词存档键：记录 ID。旧存档仍用指纹当键，只在 legacy 迁移时读。
        function idKeyOf(t) {
          return t && t.id ? "id:" + t.id : "";
        }

        function addSidecar(file) {
          const key = baseName(file.name);
          const list = sidecars.get(key) || [];
          // 同一文件对象可能在一次导入中被收集两次；不同文件即使元数据相同也不能合并。
          if (!list.includes(file)) list.push(file);
          sidecars.set(key, list);
          return list.length;
        }

        const asOneLine = (entry) => (entry ? String(entry.text).replace(/\s*\n\s*/g, "　") : "");

        /* ---------- DOM ---------- */
        function ensureDom() {
          if (dom) return dom;
          const layer = document.getElementById("lyricsLayer");
          const trackEl = document.getElementById("lyricsTrack");
          if (!layer || !trackEl) return null;
          dom = { layer, trackEl };
          return dom;
        }

        // 建轨道：上下各留一个空行，让当前行始终停在窗口中间
        function buildTrack() {
          const d = ensureDom();
          if (!d) return;
          d.trackEl.textContent = "";
          rows = [];
          const spacer = () => {
            const el = document.createElement("div");
            el.className = "lyrics-row spacer";
            d.trackEl.appendChild(el);
          };
          spacer();
          for (const e of state.entries) {
            const el = document.createElement("div");
            el.className = "lyrics-row";
            el.textContent = asOneLine(e);
            d.trackEl.appendChild(el);
            rows.push(el);
          }
          spacer();
          d.trackEl.style.transform = "translateY(0px)";
          state.idx = -2;
          refitAll();
        }

        function rowHeight() {
          return rows.length ? rows[0].offsetHeight || 0 : 0;
        }

        // 右对齐 + nowrap 的文字只会向左边溢出，scrollWidth 抓不到，
        // 用 Range 量文字本身的实际渲染宽度。
        function textWidth(el) {
          try {
            const r = document.createRange();
            r.selectNodeContents(el);
            return r.getBoundingClientRect().width;
          } catch (e) {
            return el.scrollWidth;
          }
        }

        // 当前行万一比可用宽度还长（窄窗口 / 超长句），按需缩到放得下，
        // 下限 12px；行高由 CSS 固定，改字号不会影响整列位移。
        function fitRow(el) {
          if (!el) return;
          const d = ensureDom();
          const avail = d && d.trackEl.clientWidth;
          // 量之前先关掉字号过渡：否则量到的是过渡起点的宽度（14px），
          // 等过渡跑完文字又长到 21px，左边照样被裁掉。
          const prev = el.style.transition;
          el.style.transition = "none";
          el.style.fontSize = "";
          if (!avail) { el.style.transition = prev; return; }
          void el.offsetWidth;
          if (textWidth(el) <= avail + 1) {
            el.style.transition = prev;
            return;
          }
          let lo = 12;
          let hi = parseFloat(getComputedStyle(el).fontSize) || 14;
          let best = lo;
          el.style.fontSize = lo + "px";
          if (textWidth(el) <= avail + 1) {
            for (let n = 0; n < 8; n++) {
              const mid = (lo + hi) / 2;
              el.style.fontSize = mid + "px";
              if (textWidth(el) <= avail + 1) { best = mid; lo = mid; }
              else hi = mid;
            }
          }
          el.style.fontSize = Math.round(best * 2) / 2 + "px";
          void el.offsetWidth;
          el.style.transition = prev;
        }

        let activeRow = null;

        // 整列过一遍：非当前行按基础字号量，超宽的也缩一档，
        // 否则长句轮到当“上一句/下一句”时还是会被左边裁掉。
        function refitAll() {
          for (const el of rows) fitRow(el);
        }

        function setActive(i) {
          const prev = activeRow;
          for (const el of rows) {
            el.classList.remove("on");
            el.style.fontSize = "";
          }
          activeRow = rows[i] || null;
          if (!activeRow) return;
          activeRow.classList.add("on");
          // 上一句退回基础字号后可能又超宽，重新量一次
          if (prev && prev !== activeRow) fitRow(prev);
          fitRow(activeRow);
        }

        function moveTo(i) {
          const d = ensureDom();
          if (!d) return;
          if (i < 0) { d.trackEl.style.transform = "translateY(0px)"; return; }
          d.trackEl.style.transform = `translateY(${-i * rowHeight()}px)`;
        }

        // 行高会随窗口尺寸/全屏变化（--lyr-row 34 → 46），
        // 此时当前行索引没变，必须按新行高重算位移，否则高亮会错位。
        function relayout(instant) {
          const d = ensureDom();
          if (!d) return;
          const i = state.idx >= 0 ? state.idx : -1;
          if (instant) {
            const prev = d.trackEl.style.transition;
            d.trackEl.style.transition = "none";
            moveTo(i);
            void d.trackEl.offsetHeight;
            d.trackEl.style.transition = prev;
          } else {
            moveTo(i);
          }
          // 行高/可用宽度变了，整列重新量一遍字号
          refitAll();
        }

        function setStatus(text) {
          const el = document.getElementById("lyricsStatus");
          const v = verify();
          if (el) {
            el.textContent = text;
            el.title = v.level === "warn" ? verifyToast(v) : "";
            el.classList.toggle("warn", v.level === "warn");
          }
          const del = document.getElementById("removeLyrics");
          if (del) del.disabled = !state.entries.length;
        }

        /* ---------- 歌词载入 ---------- */
        function applyLoaded({ text, encoding }, source, key, owner) {
          const parsed = parseLrc(text);
          // 手动绑定了一份没有时间轴的文本（空文件 / 纯文本歌词）：
          // 一律拒收并提示——不管当前有没有旧歌词，用户都得知道为什么没生效。
          if (!parsed.entries.length && source === "manual") {
            toast(L("noTimeline"));
            return false;
          }
          // 同名旁挂 / 目录里配到的文件没有时间轴时静默跳过（切歌时不宜连环弹提示）
          if (!parsed.entries.length && (source === "sidecar" || source === "folder")) {
            setStatus(statusText());
            return false;
          }
          state.entries = parsed.entries;
          state.meta = parsed.meta;
          state.encoding = encoding;
          state.source = source;
          state.key = key || "";
          state.offset = parsed.meta.offset ? +parsed.meta.offset : 0;
          buildTrack();
          // 只有解析出内容才写存档，避免空文件覆盖掉已有歌词
          let savedAs = "ok";
          if (key && parsed.entries.length) {
            store[key] = { text, encoding, source, savedAt: Date.now(), trackId: owner && owner.id ? owner.id : "" };
            savedAs = saveStore(key);
          }
          // 之前手动删过歌词的曲目，现在重新绑上了：把「不要歌词」的标记撤掉
          if (owner && owner.noLyrics) {
            owner.noLyrics = false;
            saveLibrary();
          }
          setStatus(statusText());
          if (source === "manual") {
            // 成功提示统一放在这里：解析真过了才报“已绑定”，不会先成功后失败
            const v = verify();
            let msg = v.level === "warn" ? `${L("boundToast")} ⚠ ${verifyToast(v)}` : L("boundToast");
            if (savedAs === "trimmed") msg += ` · ${L("trim")}`;
            else if (savedAs === "fail") msg += ` · ${L("full")}`;
            toast(msg);
          }
          if (state.entries.length && !state.enabled) setEnabled(true);
          // 换绑后直接落到当前句，不要从第一句滚过去
          if (state.entries.length) syncNow();
          return true;
        }

        // 存档只增不减迟早撑爆 5MB 配额，这里加软上限：按首数 + 字符数双重约束，
        // 超了就按保存时间从旧到新丢，正在保存的这一首永不丢。
        const STORE_MAX_ITEMS = 200;
        const STORE_MAX_CHARS = 1800000;

        function storeChars() {
          let n = 0;
          for (const k in store) n += (store[k] && store[k].text ? store[k].text.length : 0);
          return n;
        }

        function oldestFirst(keepKey) {
          return Object.keys(store)
            .filter((k) => k !== keepKey)
            .sort((a, b) => (store[a].savedAt || 0) - (store[b].savedAt || 0));
        }

        function pruneStore(keepKey) {
          let chars = storeChars();
          if (Object.keys(store).length <= STORE_MAX_ITEMS && chars <= STORE_MAX_CHARS) return;
          for (const k of oldestFirst(keepKey)) {
            if (Object.keys(store).length <= STORE_MAX_ITEMS && chars <= STORE_MAX_CHARS) break;
            chars -= store[k] && store[k].text ? store[k].text.length : 0;
            delete store[k];
          }
        }

        function persist() {
          localStorage.setItem(LS_STORE, JSON.stringify(store));
        }

        // 返回值给调用方决定怎么提示：ok / trimmed（丢了些旧歌词才存下）/ fail（没存下）
        function saveStore(keepKey) {
          pruneStore(keepKey);
          try {
            persist();
            return "ok";
          } catch (e) {
            // 配额还是不够（别的键占着地方 / 单首就超）——继续从旧的丢，丢到存下为止
            for (const k of oldestFirst(keepKey)) {
              delete store[k];
              try {
                persist();
                return "trimmed";
              } catch (_) {}
            }
            return "fail";
          }
        }

        // 曲目被删掉时清掉它的歌词存档。
        // 新存档按记录 ID 存，删了不会牵连别的曲目；旧指纹存档只有在没有
        // 别的曲目共用同一文件时才删。
        function dropTrack(t) {
          if (!t) return;
          t.removed = true;
          const key = idKeyOf(t);
          if (key && store[key]) {
            delete store[key];
            saveStore();
          }
          const fp = t.file ? fingerprint(t.file) : "";
          if (!fp || !store[fp]) return;
          if (typeof tracks !== "undefined" && Array.isArray(tracks)) {
            const still = tracks.some((x) => x && x !== t && x.file && fingerprint(x.file) === fp);
            if (still) return;
          }
          delete store[fp];
          saveStore();
        }

        function clearLyrics() {
          state.entries = [];
          state.meta = {};
          state.encoding = "";
          state.source = "";
          state.key = "";
          state.idx = -2;
          buildTrack();
          setStatus(statusText());
        }

        // 返回是否真的绑上了：调用方据此决定要不要提示成功，
        // 读文件失败 / 解析失败的提示都在这里统一出，避免“先成功后失败”。
        // owner/seq 用来判陈旧：读完文件时如果已经切歌、或曲目已被删，直接丢弃结果。
        async function loadFile(file, source, key, owner, seq) {
          try {
            const buffer = await file.arrayBuffer();
            if (seq != null && seq !== loadSeq) return false;
            if (owner && (owner !== track || owner.removed)) return false;
            const decoded = decodeBuffer(buffer);
            return applyLoaded({ ...decoded }, source, key || fingerprint(file), owner);
          } catch (e) {
            if (seq == null || seq === loadSeq) toast(L("readFail"));
            return false;
          }
        }

        function applyStored(entry, key) {
          const parsed = parseLrc(entry.text);
          state.entries = parsed.entries;
          state.meta = parsed.meta;
          state.encoding = entry.encoding || "";
          state.source = entry.source || "manual";
          state.key = key;
          state.offset = parsed.meta.offset ? +parsed.meta.offset : 0;
          buildTrack();
          setStatus(statusText());
          // 切歌后直接落到新歌的当前句，不从旧位置滑过去
          syncNow();
        }

        // 每首曲目只认自己的歌词：
        //   手动/存档（id 键）→ 旧指纹存档（仅 legacy，迁到 id 键）→
        //   文件夹曲目用导入时配好的那一个 → 普通导入用同名旁挂。
        // 文件夹曲目绝不回落到全局旁挂或指纹，避免串到别的目录里。
        function onTrackChange(next) {
          track = next;
          loadSeq++; // 作废上一首还没读完的歌词
          // 读取是异步的：切歌后立即清除旧内容，失败或无时间轴时也不能显示上一首。
          clearLyrics();
          if (!track || !track.file) return;
          // 手动删过歌词的曲目不再从任何来源复活，直到用户重新绑定
          if (track.noLyrics) { clearLyrics(); return; }
          const idKey = idKeyOf(track);
          if (idKey && store[idKey]) { applyStored(store[idKey], idKey); return; }
          const fp = fingerprint(track.file);
          if (track.origin === "legacy" && store[fp]) {
            const entry = takeLegacy(track, fp, idKey);
            if (entry) { applyStored(entry, idKey || fp); return; }
          }
          if (track.origin === "folder") {
            if (track.lrcFile) loadFile(track.lrcFile, "folder", idKey, track, ++loadSeq);
            else clearLyrics();
            return;
          }
          // 普通导入的曲目：沿用「同名旁挂」的自动配对；
          // 有多份同名歌词时说不清该用哪个，提示用户手动选，不瞎猜
          const list = sidecars.get(baseName(track.file.name)) || [];
          if (list.length > 1) { toast(L("lyricsAmbiguousOne")); clearLyrics(); return; }
          if (list.length === 1) { loadFile(list[0], "sidecar", idKey || fp, track, ++loadSeq); return; }
          clearLyrics();
        }

        // 把旧指纹存档搬成 id 存档；同一指纹还被别的曲目引用时保留旧键。
        function takeLegacy(t, fp, idKey) {
          const entry = store[fp];
          if (!entry) return null;
          if (!idKey) return entry;
          store[idKey] = { ...entry, trackId: t.id };
          const shared =
            typeof tracks !== "undefined" &&
            Array.isArray(tracks) &&
            tracks.some((x) => x && x !== t && x.file && fingerprint(x.file) === fp);
          if (!shared) delete store[fp];
          saveStore(idKey);
          return store[idKey];
        }

        /* ---------- 渲染 ---------- */
        function now() {
          const audio = document.getElementById("audio");
          return audio ? audio.currentTime || 0 : 0;
        }

        function findIndex(t) {
          const list = state.entries;
          let lo = 0, hi = list.length - 1, ans = -1;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (list[mid].t / 1000 - state.offset / 1000 <= t) { ans = mid; lo = mid + 1; }
            else hi = mid - 1;
          }
          return ans;
        }

        // 立刻同步到“此刻该显示的那一句”，且不要滑动动画：
        // 开关重开、换绑、切歌之后都靠它直接落到正确位置，
        // 否则轨道会从开头一路滚过去。
        function syncNow() {
          if (!state.enabled) return;
          const i = state.entries.length ? findIndex(now()) : -1;
          state.idx = i;
          setActive(i);
          relayout(true);
        }

        function render(t) {
          // 关掉歌词时保持原位不动（叠层本来就隐藏了），
          // 重开时由 syncNow() 直接跳到位，避免“先滚回开头再滚回来”。
          if (!state.enabled) return;
          if (!state.enabled || !state.entries.length) {
            if (state.idx !== -1) { state.idx = -1; setActive(-1); moveTo(-1); }
            return;
          }
          const i = findIndex(t);
          if (i < 0) {
            if (state.idx !== -1) { state.idx = -1; setActive(-1); moveTo(-1); }
            return;
          }
          if (i === state.idx) return;
          state.idx = i;
          setActive(i);
          moveTo(i);
        }

        function loop() {
          const t = now();
          if (performance.now() - lastRender > 80) {
            lastRender = performance.now();
            render(t);
          }
          rafId = requestAnimationFrame(loop);
        }

        /* ---------- 开关 ---------- */
        // 开关的“视觉状态”由 .on 类 + 文案 + aria-checked 三者共同表达，
        // 只改 state 的话按钮看着不会动，所以统一收在这里。
        function syncSwitch() {
          const sw = document.getElementById("lyricsToggle");
          if (!sw) return;
          sw.classList.toggle("on", state.enabled);
          sw.setAttribute("aria-checked", String(state.enabled));
          const label = sw.querySelector(".visual-switch-text");
          if (label) {
            label.textContent =
              typeof tr === "function"
                ? tr(state.enabled ? "enabled" : "disabled")
                : state.enabled ? "开启" : "关闭";
          }
        }

        function setEnabled(on) {
          state.enabled = !!on;
          localStorage.setItem(LS_ENABLED, state.enabled ? "1" : "0");
          setStatus(statusText());
          syncSwitch();
          const d = ensureDom();
          if (d) d.layer.classList.toggle("off", !state.enabled);
          if (state.enabled) {
            // 重新显示：直接落到当前句，别从开头滚过来
            syncNow();
          }
        }

        /* ---------- 对外：文件收集/拖放 ---------- */
        function isLyricsFile(file) {
          return !!file && /\.(lrc|txt)$/i.test(file.name);
        }

        function collectFiles(files) {
          let count = 0;
          for (const f of files) {
            if (isLyricsFile(f)) { addSidecar(f); count++; }
          }
          return count;
        }

        function acceptDropped(files) {
          const lyr = [...files].filter(isLyricsFile);
          if (!lyr.length) return false;
          collectFiles(lyr);
          if (!track || !track.file) { setStatus(statusText()); toast(L("noMatch")); return true; }
          // 严格同名：只认文件名（不含扩展名、忽略大小写）完全一致的歌词
          const want = baseName(track.file.name);
          const exact = lyr.filter((f) => baseName(f.name) === want);
          const list = exact.length ? exact : sidecars.get(want) || [];
          if (!list.length) { toast(L("noMatch")); return true; }
          // 多份同名歌词说不清该用哪个，交给用户手动选，别随便挑一个绑上
          if (list.length > 1) { toast(L("lyricsAmbiguousOne")); return true; }
          loadFile(list[0], "manual", idKeyOf(track) || fingerprint(track.file), track, ++loadSeq);
          return true;
        }

        function removeForCurrent() {
          if (!track || !track.file) { toast(L("noMatch")); return; }
          loadSeq++;
          const key = idKeyOf(track);
          if (key && store[key]) { delete store[key]; saveStore(); }
          // 旧指纹存档：别的曲目还共用同一文件时留着
          const fp = fingerprint(track.file);
          if (track.origin === "legacy" && store[fp]) {
            const shared =
              typeof tracks !== "undefined" &&
              Array.isArray(tracks) &&
              tracks.some((x) => x && x !== track && x.file && fingerprint(x.file) === fp);
            if (!shared) { delete store[fp]; saveStore(); }
          }
          // 记住“这首不要歌词”，否则切走再切回会从指纹 / 旁挂 / 缓存里复活
          track.noLyrics = true;
          track.lrcFile = null;
          saveLibrary();
          clearLyrics();
          toast(L("removed"));
        }

        // 旧播放列表迁移：补记录 ID、把指纹存档搬到 id 键。
        // 由 restoreLibrary 在恢复时调用，旧版列表转换后统一写回。
        function migrateLegacy(list) {
          if (!Array.isArray(list)) return 0;
          let changed = 0;
          for (const t of list) {
            if (!t || !t.file) continue;
            if (!t.id) { t.id = newTrackId(); t.origin = "legacy"; changed++; }
            // 旧指纹只属于旧版播放列表；新导入的曲目即使文件相同也不能继承。
            if (t.origin !== "legacy" || t.noLyrics) continue;
            const fp = fingerprint(t.file);
            const idKey = idKeyOf(t);
            if (idKey && store[fp] && !store[idKey]) {
              const shared = list.some((x) => x && x !== t && x.file && fingerprint(x.file) === fp);
              store[idKey] = { ...store[fp], trackId: t.id };
              if (!shared) delete store[fp];
              changed++;
            }
          }
          if (changed) saveStore();
          return changed;
        }

        /* ---------- 初始化 ---------- */
        function init() {
          ensureDom();
          if (!window.__LYRICS_NO_LOOP) {
            rafId = requestAnimationFrame(loop);
          }
          const sw = document.getElementById("lyricsToggle");
          if (sw) {
            sw.addEventListener("click", () => setEnabled(!state.enabled));
            syncSwitch();
          }
          const bindBtn = document.getElementById("bindLyrics");
          const input = document.getElementById("lyricsInput");
          if (bindBtn && input) {
            bindBtn.addEventListener("click", () => input.click());
            input.addEventListener("change", () => {
              const f = input.files && input.files[0];
              if (f && track) {
                loadFile(f, "manual", idKeyOf(track) || fingerprint(track.file), track, ++loadSeq);
              } else if (f) { collectFiles([f]); setStatus(statusText()); }
              input.value = "";
            });
          }
          const delBtn = document.getElementById("removeLyrics");
          if (delBtn) delBtn.addEventListener("click", () => removeForCurrent());
          const d = ensureDom();
          if (d) d.layer.classList.toggle("off", !state.enabled);
          localize();
          window.addEventListener("resize", () => { relayout(true); render(now()); });
          window.addEventListener("orientationchange", () => relayout(true));
          document.addEventListener("fullscreenchange", () => {
            relayout(true);
            setTimeout(() => relayout(true), 140);
          });
          window.addEventListener("load", () => relayout(true));
          // 时长要等元数据到位才准，到了之后把校验结果补进状态行
          const au = document.getElementById("audio");
          if (au) {
            const refresh = () => { if (state.entries.length) setStatus(statusText()); };
            au.addEventListener("loadedmetadata", refresh);
            au.addEventListener("durationchange", refresh);
          }
          // 原程序的 applyLanguage() 会改 html[lang]，据此刷新自己的文案
          if (window.MutationObserver) {
            new MutationObserver(() => localize()).observe(document.documentElement, {
              attributes: true,
              attributeFilter: ["lang"],
            });
          }
        }

        document.addEventListener("DOMContentLoaded", init);
        if (document.readyState !== "loading") init();

        return {
          collectFiles,
          acceptDropped,
          onTrackChange,
          setEnabled,
          forceTime: render,
          isLyricsFile,
          removeForCurrent,
          dropTrack,
          migrateLegacy,
          get entries() { return state.entries; },
        };
      })();
      window.Lyrics = Lyrics;
