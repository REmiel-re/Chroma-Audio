      const dbReady = new Promise((resolve, reject) => {
        let r = indexedDB.open("chroma-audio-library", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("assets");
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      async function dbSet(k, v) {
        let db = await dbReady;
        return new Promise((res, rej) => {
          let q = db
            .transaction("assets", "readwrite")
            .objectStore("assets")
            .put(v, k);
          q.onsuccess = () => res();
          q.onerror = () => rej(q.error);
        });
      }
      async function dbGet(k) {
        let db = await dbReady;
        return new Promise((res, rej) => {
          let q = db.transaction("assets").objectStore("assets").get(k);
          q.onsuccess = () => res(q.result);
          q.onerror = () => rej(q.error);
        });
      }
      async function dbDel(k) {
        let db = await dbReady;
        return new Promise((res, rej) => {
          let q = db
            .transaction("assets", "readwrite")
            .objectStore("assets")
            .delete(k);
          q.onsuccess = () => res();
          q.onerror = () => rej(q.error);
        });
      }
      // 曲目记录 ID：随记录一起存进 IDB，重开页面后不变。
      // 任何分支都不能抛错，否则整个导入流程会被打断。
      function newTrackId() {
        try {
          if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
            return "t-" + crypto.randomUUID();
          }
        } catch (e) {}
        try {
          const buf = new Uint8Array(16);
          crypto.getRandomValues(buf);
          let s = "";
          for (let i = 0; i < buf.length; i++) s += buf[i].toString(16).padStart(2, "0");
          return "t-" + s;
        } catch (e) {}
        return "t-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
      }

      // v3 将顺序和关联信息放在轻量清单里，音频和 LRC 分别按曲目 ID 保存。
      // 仅在事务完成后更新基准，失败重试时仍会补写上次未提交的文件。
      let savedFiles = new Map();
      let libraryDirty = false, librarySaving = false, libraryError = false;
      let showSaving = false;

      function renderLibraryStatus() {
        const count = $("#playlistCount"), retry = $("#retryPlaylist");
        count.hidden = libraryError;
        count.textContent = showSaving ? tr("playlistSaving") : tracks.length + " " + tr("countUnit");
        retry.hidden = !libraryError;
        retry.textContent = tr("playlistRetry");
        retry.title = tr("savePlaylistFail");
      }
      $("#retryPlaylist").onclick = () => saveLibrary();

      // 分析结果可以重建，独立写入，避免缓存失败阻塞歌单或反复改写顺序。
      // 算法或标签解析规则变化时递增版本。空对象表示文件确实没有标签。
      const ANALYSIS_VERSION = 1;
      const pendingResults = new Map();
      function readAnalysis(record) {
        if (record?.version !== ANALYSIS_VERSION) return { meta: null, maxHz: null };
        const { meta, maxHz } = record;
        const validMeta = meta && typeof meta === "object" && !Array.isArray(meta) &&
          Object.values(meta).every((value) => typeof value === "string");
        return {
          meta: validMeta ? meta : null,
          maxHz: Number.isFinite(maxHz) && maxHz >= 4500 && maxHz <= 20000 ? maxHz : null,
        };
      }
      function cacheAnalysis(track, maxHz) {
        pendingResults.set(track, { version: ANALYSIS_VERSION, maxHz, meta: track.meta });
        flushAnalysisCache();
      }
      async function flushAnalysisCache() {
        if (!pendingResults.size) return;
        try {
          const db = await dbReady;
          // 首次导入可能比解码耗时，等音频事务提交后再写缓存。
          if (librarySaving || libraryError || !pendingResults.size) return;
          const tx = db.transaction("assets", "readwrite");
          const store = tx.objectStore("assets");
          tx.onabort = () => console.warn("Analysis cache write aborted", tx.error);
          for (const [track, result] of pendingResults) {
            if (savedFiles.get("audio:" + track.id) === track.file)
              store.put(result, "analysis:" + track.id);
          }
          pendingResults.clear();
          tx.commit?.();
        } catch (error) {
          pendingResults.clear();
          console.warn("Analysis cache unavailable", error);
        }
      }

      // 同一事务内更新清单、加入新文件、清除移除的文件。排序只写清单。
      function writeLibrary(db) {
        const files = new Map();
        const items = tracks.map((t) => {
          files.set("audio:" + t.id, t.file);
          if (t.lrcFile) files.set("lrc:" + t.id, t.lrcFile);
          return {
            id: t.id, origin: t.origin, relPath: t.relPath, batch: t.batchId,
            hasLrc: !!t.lrcFile, noLyrics: !!t.noLyrics,
          };
        });
        return new Promise((resolve, reject) => {
          const tx = db.transaction("assets", "readwrite");
          const store = tx.objectStore("assets");
          tx.oncomplete = () => resolve(files);
          tx.onabort = () => reject(tx.error || new Error("Playlist write aborted"));
          try {
            for (const [key, file] of files) {
              if (savedFiles.get(key) !== file) store.put(file, key);
            }
            for (const key of savedFiles.keys()) {
              if (files.has(key)) continue;
              store.delete(key);
              if (key.startsWith("audio:")) store.delete("analysis:" + key.slice(6));
            }
            store.put({ v: 3, items }, "playlist");
            tx.commit?.();
          } catch (error) {
            tx.abort();
            reject(error);
          }
        });
      }

      // 大文件仍在落盘时，后续编辑合并成下一次保存，始终从最新列表取快照。
      async function saveLibrary() {
        libraryDirty = true;
        if (librarySaving) return;
        librarySaving = true;
        libraryError = false;
        renderLibraryStatus();
        const timer = setTimeout(() => {
          showSaving = true;
          renderLibraryStatus();
        }, 300);
        try {
          const db = await dbReady;
          while (libraryDirty) {
            libraryDirty = false;
            savedFiles = await writeLibrary(db);
          }
        } catch (error) {
          libraryError = true;
          console.warn(tr("savePlaylistFail"), error);
          toast(tr("savePlaylistFail"));
        } finally {
          clearTimeout(timer);
          showSaving = false;
          librarySaving = false;
          if (!libraryError) flushAnalysisCache();
          renderLibraryStatus();
        }
      }
      window.addEventListener("beforeunload", (event) => {
        if (!librarySaving && !libraryError) return;
        event.preventDefault();
        event.returnValue = true;
      });

      // 在同一个只读事务中取得清单及其文件，避免读取到不同批次的数据。
      function readLibrary(db) {
        return new Promise((resolve, reject) => {
          const tx = db.transaction("assets");
          const store = tx.objectStore("assets");
          const request = store.get("playlist");
          const files = new Map();
          const results = new Map();
          tx.onabort = () => reject(tx.error || new Error("Playlist read aborted"));
          request.onsuccess = () => {
            const data = request.result;
            if (data?.v !== 3) return;
            function read(key) {
              const file = store.get(key);
              file.onsuccess = () => files.set(key, file.result);
            }
            for (const item of data.items) {
              read("audio:" + item.id);
              if (item.hasLrc) read("lrc:" + item.id);
              const cached = store.get("analysis:" + item.id);
              cached.onsuccess = () => results.set(item.id, cached.result);
            }
          };
          tx.oncomplete = () => resolve({ data: request.result, files, results });
        });
      }

      async function restoreLibrary() {
        const { data, files, results } = await readLibrary(await dbReady);
        if (!data) return;
        // v1 为裸 File[]，v2 为内嵌 file 和 lrc 的记录数组。只迁移一次。
        const old = Array.isArray(data);
        const records = old
          ? data.map((item) => item instanceof File ? { file: item, origin: "legacy" } : item)
          : data.items.map((item) => ({
              ...item, file: files.get("audio:" + item.id), lrc: files.get("lrc:" + item.id),
            }));
        savedFiles = files;
        tracks = records.filter((r) => r && isAudio(r.file)).map((r) => ({
          file: r.file,
          ...readAnalysis(results.get(r.id)),
          analyzing: false,
          id: r.id || "",
          origin: r.origin || "file",
          relPath: r.relPath || "",
          batchId: r.batch || "",
          lrcFile: r.lrc || null,
          noLyrics: !!r.noLyrics,
        }));
        if (!tracks.length) return;
        window.Lyrics?.migrateLegacy(tracks);
        if (old) saveLibrary();
        const selected = tracks.findIndex((t) => t.id === savedState.currentTrackId);
        const index = Number.isInteger(savedState.currentTrack) ? savedState.currentTrack : 0;
        queueAnalysis(tracks);
        selectTrack(selected >= 0 ? selected : Math.max(0, Math.min(index, tracks.length - 1)));
      }
