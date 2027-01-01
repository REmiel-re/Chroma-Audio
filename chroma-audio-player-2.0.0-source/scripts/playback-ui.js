// Keep the settings controls mounted. Audio, lyrics and preview state survive tab changes.
(() => {
  const drawer = $("#drawer"), group = $(".settings-tabs");
  const tabs = [...group.querySelectorAll("[role=tab]")];
  const panel = tab => document.getElementById(tab.getAttribute("aria-controls"));
  const slide = segmentedControl(group);
  const offsets = new Map();
  let current = tabs[0];
  slide(current);
  function activate(next) {
    if (next === current) return;
    const direction = tabs.indexOf(next) > tabs.indexOf(current) ? 1 : -1;
    offsets.set(current, drawer.scrollTop);
    current.tabIndex = -1;
    current.setAttribute("aria-selected","false");
    panel(current).hidden = true;
    current = next;
    const content = panel(current);
    content.hidden = false;
    current.tabIndex = 0;
    current.setAttribute("aria-selected","true");
    drawer.scrollTop = offsets.get(current) || 0;
    slide(current);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches && content.animate) {
      content.getAnimations().forEach(a => a.cancel());
      content.animate([{opacity:.3,transform:"translateX("+direction*8+"px)"},
        {opacity:1,transform:"none"}],{duration:180,easing:"ease-out"});
    }
  }
  tabs.forEach(tab => tab.onclick = () => activate(tab));
  group.onkeydown = e => {
    const i = tabs.indexOf(current);
    const next = {Home:0,End:tabs.length-1,ArrowRight:(i+1)%tabs.length,
      ArrowLeft:(i+tabs.length-1)%tabs.length}[e.key];
    if (!Number.isInteger(next)) return;
    e.preventDefault();
    activate(tabs[next]);
    current.focus({preventScroll:true});
  };
})();

// Hover reads duration only. Native range change commits a pointer drag on release.
(() => {
  const seek = $("#seek"), tip = $("#seekTip");
  let pointer = null, labelTimer;
  const ready = () => !!audio.src && Number.isFinite(audio.duration) && audio.duration>0;
  function hide() {
    clearTimeout(labelTimer);
    tip.classList.remove("visible");
  }
  function show(fraction) {
    if (!ready()) return hide();
    clearTimeout(labelTimer);
    const width = seek.clientWidth;
    const x = 7 + (width-14)*fraction;
    tip.textContent = fmt(fraction*audio.duration);
    const half = tip.offsetWidth/2;
    tip.style.left = (seek.offsetLeft+Math.max(half,Math.min(width-half,x)))+"px";
    tip.classList.add("visible");
  }
  function preview(e) {
    if (pointer !== null || e.pointerType==="touch") return;
    const box = seek.getBoundingClientRect();
    show(Math.max(0,Math.min(1,(e.clientX-box.left-7)/(box.width-14))));
  }
  seek.onpointerenter = seek.onpointermove = preview;
  seek.onpointerleave = () => { if (pointer===null) hide(); };
  seek.onpointerdown = e => {
    if (!ready() || e.button!==0 || !e.isPrimary) return;
    pointer=e.pointerId;
    seeking=true;
    seek.classList.add("dragging");
    previewValue();
  };
  function previewValue() {
    if (!ready()) return;
    const f = +seek.value / +seek.max;
    show(f);
    $("#current").textContent = fmt(f*audio.duration);
    if (pointer === null) labelTimer = setTimeout(hide,850);
  }
  seek.oninput = previewValue;
  seek.onchange = () => {
    if (ready()) audio.currentTime = (+seek.value / +seek.max)*audio.duration;
    seeking = false;
  };
  function release(e) {
    if (pointer !== e.pointerId) return;
    pointer = null;
    seeking = false;
    seek.classList.remove("dragging");
    if (e.type==="pointercancel" && ready()) {
      seek.value = audio.currentTime/audio.duration * +seek.max;
      updateDarkRangeFill(seek);
      $("#current").textContent=fmt(audio.currentTime);
    }
    if (e.pointerType==="mouse" && seek.matches(":hover")) show(+seek.value/+seek.max);
    else hide();
  }
  window.addEventListener("pointerup",release,true);
  window.addEventListener("pointercancel",release,true);
  seek.onblur = hide;
  // Keep the hover label inside the seek bar after a resize.
  function resetTipPosition() {
    hide();
    tip.style.removeProperty("left");
  }
  window.addEventListener("resize", resetTipPosition);
  document.addEventListener("fullscreenchange", resetTipPosition);
  function reset() {
    pointer=null;seeking=false;hide();
    seek.classList.remove("dragging");
    const available = ready() && !audio.error;
    // Keep the rail stable while a replacement track is reading metadata.
    seek.classList.toggle("loading", !available && !!audio.src && !audio.error);
    seek.disabled = !available;
    if (!available) {
      seek.value=0;updateDarkRangeFill(seek);
      $("#current").textContent=$("#duration").textContent=fmt(0);
    }
  }
  for (const event of ["emptied","loadstart","durationchange","loadedmetadata","error"]) audio.addEventListener(event,reset);
  reset();
})();

// Only the fullscreen dock needs a shortcut to the spatial presets.
(() => {
  const button=$("#quickFx"),menu=$("#fxMenu"),items=[...menu.querySelectorAll("button")];
  function close(restore=false) {
    if (menu.hidden) return;
    menu.hidden=true;
    button.setAttribute("aria-expanded","false");
    if (restore) button.focus({preventScroll:true});
  }
  function open() {
    if (document.fullscreenElement !== visualEl) return;
    menu.hidden=false;
    button.setAttribute("aria-expanded","true");
    const box=button.getBoundingClientRect();
    const x=Math.max(10,Math.min(innerWidth-menu.offsetWidth-10,box.right-menu.offsetWidth));
    const above=box.top-menu.offsetHeight-10;
    const y=above>=10?above:Math.max(10,Math.min(innerHeight-menu.offsetHeight-10,box.bottom+10));
    menu.style.left=x+"px";
    menu.style.top=y+"px";
    menu.style.transformOrigin=(box.left+box.width/2-x)+"px "+(y<box.top?"bottom":"top");
    menu.querySelector('[aria-checked="true"]').focus({preventScroll:true});
  }
  button.onclick=()=>menu.hidden?open():close(true);
  button.onkeydown=e=>{
    if (e.key==="ArrowDown"||e.key==="ArrowUp") {e.preventDefault();open();}
  };
  document.addEventListener("fullscreenchange", () => close());
  menu.onclick=e=>{
    const item=e.target.closest("button[data-fx]");
    if (!item) return;
    close(true);
    chooseSpatialPreset(item.dataset.fx);
  };
  menu.onkeydown=e=>{
    if (e.key==="Escape"||e.key==="Tab") {close(true);return;}
    const i=items.indexOf(document.activeElement);
    const next={Home:0,End:items.length-1,ArrowDown:(i+1)%items.length,ArrowUp:(i+items.length-1)%items.length}[e.key];
    if (Number.isInteger(next)) {e.preventDefault();items[next].focus({preventScroll:true});}
  };
  function dismiss(e) {
    if (!menu.hidden&&!menu.contains(e.target)&&!button.contains(e.target)) close();
  }
  document.addEventListener("pointerdown",dismiss,true);
  document.addEventListener("focusin",dismiss);
  for(const event of ["scroll","resize","blur"]) window.addEventListener(event,()=>close());
})();
