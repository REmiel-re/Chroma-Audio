// Keep HSV independent of rounded RGB so black and grey retain the chosen hue.
const accentPicker = (() => {
  const root = $("#accentPicker"), plane = $("#colorPlane"), hue = $("#hueControl");
  const sat = $("#satControl"), val = $("#valControl"), hex = $("#accentHex");
  const toggle = $("#accentToggle"), editor = $("#accentEditor");
  const recentKey = "chroma-accent-history-v1";
  const hasDropper = typeof window.EyeDropper === "function";
  let h = 0, s = 1, v = 1, color = "", recent = [], photoColors = false;
  const clamp = x => Math.min(1, Math.max(0, x));
  const toHex = rgb => "#" + rgb.map(n => n.toString(16).padStart(2,"0")).join("").toUpperCase();
  const fromHex = text => text.slice(1).match(/../g).map(n => parseInt(n,16));
  try {
    const stored = JSON.parse(localStorage.getItem(recentKey));
    if (Array.isArray(stored)) recent = stored.filter(x => typeof x === "string" && /^#[0-9A-F]{6}$/.test(x)).slice(0,6);
  } catch {}

  function readHSV(rgb) {
    const [r,g,b] = rgb, max = Math.max(...rgb), d = max - Math.min(...rgb);
    if (d) {
      const sector = max === r ? (g-b)/d : max === g ? (b-r)/d+2 : (r-g)/d+4;
      h = (360 + 60*sector) % 360;
    }
    if (max) s = d/max;
    v = max/255;
  }
  function rgbFromHSV() {
    return [5,3,1].map(n => {
      const k = (n + h/60) % 6;
      return Math.round(255*v*(1-s*clamp(Math.min(k,4-k))));
    });
  }
  function markSwatches() {
    root.querySelectorAll(".swatch").forEach(b => {
      const on = b.dataset.hex === color;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    });
  }
  function paint(rgb, editing = false) {
    color = toHex(rgb);
    const css = document.documentElement.style;
    const lum = relativeLuminance(rgb);
    // Preserve the exact swatch and fills. Thin marks need a lighter tint on dark panels.
    let ink = rgb;
    if (lum < .32) {
      let lo = 0, hi = 1;
      const tint = amount => rgb.map(x => Math.round(x + (255-x)*amount));
      for (let i=0; i<9; i++) {
        const mid = (lo+hi)/2;
        if (relativeLuminance(tint(mid)) < .32) lo=mid;
        else hi=mid;
      }
      ink = tint(hi);
    }
    css.setProperty("--ui-rgb",ink.join(","));
    css.setProperty("--accent",color);
    css.setProperty("--accent-rgb",rgb.join(","));
    css.setProperty("--accent-contrast",lum > .179 ? "#000" : "#fff");
    css.setProperty("--play-icon-color",lum > .165 ? "#10110f" : "#f3f2ed");
    $("#accentValue").textContent = color;
    if (!editing) hex.value = color;
    hex.removeAttribute("aria-invalid");
    hue.value = h; sat.value = s*100; val.value = v*100;
    hue.setAttribute("aria-valuetext",hue.value+"°");
    sat.setAttribute("aria-valuetext",sat.value+"%");
    val.setAttribute("aria-valuetext",val.value+"%");
    plane.style.setProperty("--pick-h",h);
    plane.style.setProperty("--pick-x",s*100+"%");
    plane.style.setProperty("--pick-y",(1-v)*100+"%");
    markSwatches();
    saveState();
  }
  function set(rgb) {
    if (!Array.isArray(rgb) || rgb.length!==3 || !rgb.every(Number.isFinite)) return;
    rgb = rgb.map(n => Math.min(255,Math.max(0,Math.round(n))));
    readHSV(rgb);
    paint(rgb);
  }
  function swatches(container, colors) {
    container.replaceChildren();
    for (const value of colors) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.dataset.hex = value;
      button.style.backgroundColor = value;
      button.title = value;
      button.setAttribute("aria-label",value);
      button.onclick = () => {
        set(fromHex(value));
        remember();
        if (container.id === "recentColors") container.firstElementChild?.focus({preventScroll:true});
      };
      container.append(button);
    }
    markSwatches();
  }
  function drawHistory() {
    $("#recentGroup").hidden = !recent.length;
    swatches($("#recentColors"), recent);
  }
  function remember() {
    if (!color || recent[0] === color) return;
    recent = [color,...recent.filter(c => c!==color)].slice(0,6);
    try { localStorage.setItem(recentKey,JSON.stringify(recent)); } catch {}
    drawHistory();
  }
  function palette(cs, { selectFirst = true } = {}) {
    photoColors = cs !== DEFAULT_PALETTE && !!cs.length;
    const colors = photoColors ? cs : DEFAULT_PALETTE;
    swatches($("#swatches"), colors.map(toHex));
    setText("#paletteName",photoColors ? "extracted" : "suggested");
    if (selectFirst) set(colors[0]);
  }
  function localize() {
    root.querySelectorAll("[data-color-text]").forEach(el => el.textContent = tr(el.dataset.colorText));
    setText("#paletteName",photoColors ? "extracted" : "suggested");
    setText("#sampleAccent span",hasDropper ? "sample" : "systemColor");
    for (const [node,key] of [[plane,"colorPlane"],[sat,"saturation"],[val,"brightness"],[hue,"hue"],[$("#copyAccent"),"copyColor"]]) {
      node.setAttribute("aria-label",tr(key));
      node.title = tr(key);
    }
  }
  // Drive height and scrolling with one clock. In particular, shrinking the
  // drawer must never remove the whole scroll range in a single frame.
  const drawer = $("#drawer");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let revealFrame = 0, follow = false, returnTop = 0, lastTop = 0;
  function stopFollowing() { follow = false; }
  drawer.addEventListener("wheel", stopFollowing, {passive:true});
  drawer.addEventListener("touchmove", stopFollowing, {passive:true});
  $("#drawerScrollbar").addEventListener("pointerdown", stopFollowing);

  toggle.onclick = () => {
    const opening = toggle.getAttribute("aria-expanded") !== "true";
    cancelAnimationFrame(revealFrame);
    const start = editor.getBoundingClientRect().height;
    const top = drawer.scrollTop;
    if (opening && editor.hidden) returnTop = top;
    const restore = follow && Math.abs(top-lastTop)<2;
    toggle.setAttribute("aria-expanded",String(opening));
    editor.inert = !opening;
    editor.hidden = false;
    editor.classList.add("revealing");
    editor.style.height = "auto";
    const full = editor.getBoundingClientRect().height;
    const end = opening ? full : 0;
    const bounds = drawer.getBoundingClientRect();
    const space = toggle.getBoundingClientRect().top - $(".settings-header").getBoundingClientRect().bottom - 12;
    const overflow = root.getBoundingClientRect().bottom - bounds.bottom + 20;
    const closedLimit = Math.max(0, drawer.scrollHeight - full - drawer.clientHeight);
    const target = opening
      ? top + Math.max(0, Math.min(space, overflow))
      : Math.min(restore ? returnTop : top, closedLimit);
    follow = true;
    const duration = 320 * Math.sqrt(Math.abs(end-start)/Math.max(1,full));
    const began = performance.now();
    function draw(now) {
      if (!root.getClientRects().length) follow = false;
      const t = reduced.matches || !duration ? 1 : Math.min(1,Math.max(0,(now-began)/duration));
      const k = t*t*(3-2*t);
      const height = start+(end-start)*k;
      editor.style.height = height+"px";
      editor.style.opacity = String(Math.min(1,height/Math.max(1,full*.72)));
      if (follow) drawer.scrollTop = top+(target-top)*k;
      lastTop = drawer.scrollTop;
      if (t<1) {
        revealFrame = requestAnimationFrame(draw);
        return;
      }
      editor.hidden = !opening;
      editor.classList.remove("revealing");
      editor.style.removeProperty("height");
      editor.style.removeProperty("opacity");
      revealFrame = 0;
    }
    draw(began);
  };

  let pointer = null, beforeDrag;
  function move(e) {
    const box = plane.getBoundingClientRect();
    s = clamp((e.clientX-box.left)/box.width);
    v = 1-clamp((e.clientY-box.top)/box.height);
    paint(rgbFromHSV());
  }
  plane.onpointerdown = e => {
    if (pointer !== null || e.button!==0) return;
    pointer=e.pointerId;
    beforeDrag=[s,v];
    plane.setPointerCapture(pointer);
    move(e);
  };
  plane.onpointermove = e => { if (e.pointerId===pointer) move(e); };
  plane.onpointerup = e => {
    if (pointer!==e.pointerId) return;
    move(e);pointer=null;remember();
  };
  plane.onlostpointercapture = e => {
    if (pointer!==e.pointerId) return;
    pointer=null;[s,v]=beforeDrag;paint(rgbFromHSV());
  };
  for (const slider of [hue,sat,val]) {
    slider.oninput = () => {
      if (slider===hue) h=+hue.value;
      if (slider===sat) s=+sat.value/100;
      if (slider===val) v=+val.value/100;
      paint(rgbFromHSV());
    };
    slider.onchange = remember;
  }
  let editStart;
  function parseHex() {
    const digits=hex.value.trim().replace(/^#/,"");
    if (!/^([a-f0-9]{3}|[a-f0-9]{6})$/i.test(digits)) return null;
    return fromHex("#"+(digits.length===3 ? digits.replace(/./g,"$&$&") : digits));
  }
  hex.onfocus = () => { editStart=color;hex.select(); };
  hex.oninput = () => {
    const rgb=parseHex();
    hex.setAttribute("aria-invalid",!rgb);
    if (rgb) { readHSV(rgb);paint(rgb,true); }
  };
  hex.onblur = () => {
    const rgb=parseHex();
    if (!rgb) { set(fromHex(editStart));toast(tr("hexInvalid"));return; }
    set(rgb);
    if (color!==editStart) remember();
  };
  hex.onkeydown = e => {
    if (e.key==="Escape") {
      e.stopPropagation();e.preventDefault();hex.value=editStart;hex.blur();
    } else if (e.key==="Enter") { e.preventDefault();hex.blur(); }
  };
  $("#copyAccent").onclick = async () => {
    try { await navigator.clipboard.writeText(color);toast(tr("colorCopied")); }
    catch { hex.focus();hex.select();toast(tr("copyManual")); }
  };
  const native = $("#nativeAccent");
  native.onchange = () => { set(fromHex(native.value));remember(); };
  $("#sampleAccent").onclick = async () => {
    if (!hasDropper) { native.value=color;native.click();return; }
    try {
      const picked=await new EyeDropper().open();
      set(fromHex(picked.sRGBHex));remember();
    } catch(e) { if (e.name!=="AbortError") toast(tr("sampleFailed")); }
  };
  drawHistory();
  localize();
  return { set, palette, localize };
})();
const setAccent = accentPicker.set, renderColors = accentPicker.palette;
