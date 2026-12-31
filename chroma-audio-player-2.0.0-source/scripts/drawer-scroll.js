      /* ------------------------------------------------------------------
         drawer-scroll.js — 设置抽屉的自定义滚动条（Preview1 实验版）
         复刻主界面 .page-scrollbar 的做法：原生滚动条隐藏，用一条固定在
         右侧的细条 + 可拖动滑块代替，滚动时淡入、停 700ms 后淡出。
         只新增文件，不改动原有逻辑。
         ------------------------------------------------------------------ */
      (() => {
        const drawer = document.getElementById("drawer");
        const bar = document.getElementById("drawerScrollbar");
        const thumb = document.getElementById("drawerScrollThumb");
        if (!drawer || !bar || !thumb) return;

        let hideTimer = 0;
        let dragging = false;
        let hovering = false;
        let startY = 0;
        let startTop = 0;

        const isOpen = () => drawer.classList.contains("on");

        function sync(show) {
          if (!isOpen()) {
            bar.classList.add("hidden");
            bar.classList.remove("visible");
            return;
          }
          const max = drawer.scrollHeight - drawer.clientHeight;
          if (max <= 1) {
            bar.classList.add("hidden");
            return;
          }
          bar.classList.remove("hidden");
          const trackH = bar.clientHeight;
          const thumbH = Math.max(32, (trackH * drawer.clientHeight) / drawer.scrollHeight);
          const top = ((trackH - thumbH) * drawer.scrollTop) / max;
          thumb.style.height = thumbH + "px";
          thumb.style.transform = `translateY(${top}px)`;
          if (show) {
            bar.classList.add("visible");
            clearTimeout(hideTimer);
            hideTimer = setTimeout(() => {
              if (!dragging && !hovering) bar.classList.remove("visible");
            }, 700);
          }
        }

        function jumpTo(clientY) {
          const br = bar.getBoundingClientRect();
          const th = thumb.offsetHeight;
          const ratio = Math.max(0, Math.min(1, (clientY - br.top - th / 2) / (br.height - th)));
          drawer.scrollTop = ratio * (drawer.scrollHeight - drawer.clientHeight);
        }

        drawer.addEventListener("scroll", () => sync(true), { passive: true });
        const sizeObserver = new ResizeObserver(() => sync());
        sizeObserver.observe(drawer);
        drawer.querySelectorAll('[role="tabpanel"]').forEach(panel => sizeObserver.observe(panel));
        new MutationObserver(() => sync(true)).observe(drawer, {
          attributes: true,
          attributeFilter: ["class"],
        });

        bar.addEventListener("pointerenter", () => {
          hovering = true;
          clearTimeout(hideTimer);
          bar.classList.add("visible");
        });
        bar.addEventListener("pointerleave", () => {
          hovering = false;
          if (dragging) return;
          clearTimeout(hideTimer);
          hideTimer = setTimeout(() => bar.classList.remove("visible"), 700);
        });
        bar.addEventListener("pointerdown", (e) => {
          if (e.pointerType === "touch") return;
          dragging = true;
          bar.classList.add("active");
          bar.setPointerCapture(e.pointerId);
          const tr = thumb.getBoundingClientRect();
          if (e.clientY < tr.top || e.clientY > tr.bottom) {
            jumpTo(e.clientY);
            sync();
          }
          startY = e.clientY;
          startTop = drawer.scrollTop;
          e.preventDefault();
        });
        bar.addEventListener("pointermove", (e) => {
          if (!dragging) return;
          const br = bar.getBoundingClientRect();
          const range = Math.max(1, br.height - thumb.offsetHeight);
          const max = drawer.scrollHeight - drawer.clientHeight;
          drawer.scrollTop = startTop + ((e.clientY - startY) * max) / range;
        });
        const endDrag = () => {
          if (!dragging) return;
          dragging = false;
          bar.classList.remove("active");
          sync(true);
        };
        bar.addEventListener("pointerup", endDrag);
        bar.addEventListener("pointercancel", endDrag);

        window.addEventListener("resize", () => sync(), { passive: true });
        sync();
      })();
