(() => {
  "use strict";
  const button = document.getElementById("refresh");
  const main = document.querySelector("main");
  const header = document.querySelector("header");
  const first = document.querySelector("#today li");
  const view = window.visualViewport;
  const frame = document.createElement("aside");
  frame.id = "bounds";
  frame.setAttribute("aria-label", "手表页面尺寸，单位为 CSS 像素");
  frame.innerHTML = `
    <div class="readings">
      <div class="screen"><span>屏幕</span><b></b><span>DPR</span><b></b></div>
      <div class="window"><span>网页</span><b></b><span>VH</span><b></b></div>
      <div class="visible"><span>可见</span><b></b><span>缩放</span><b></b></div>
      <div class="safe"><span>安全区</span><b></b><span>内距</span><b></b></div>
      <div class="positions"><span>表头</span><b></b><span>首项</span><b></b></div>
      <div class="offsets"><span>偏移</span><b></b><span>滚动</span><b></b></div>
    </div>`;
  const fields = frame.querySelectorAll("b");
  const panel = frame.querySelector(".readings");
  const size = (w, h) => Math.round(w) + "×" + Math.round(h);
  const px = value => Number.isFinite(parseFloat(value)) ? Math.round(parseFloat(value)) : "—";

  function measure() {
    if (frame.hidden) return;
    const row = first.getBoundingClientRect();
    const inset = getComputedStyle(main).paddingTop;
    // 读取原始安全区和页面实际使用的内边距，二者可能并不相同。
    const values = [
      size(screen.width, screen.height), +window.devicePixelRatio.toFixed(2),
      size(innerWidth, innerHeight), px(getComputedStyle(frame, "::before").height),
      view ? size(view.width, view.height) : "—", view ? +view.scale.toFixed(2) : "—",
      px(getComputedStyle(frame).paddingTop), px(inset),
      Math.round(header.getBoundingClientRect().top), Math.round(row.top),
      view ? Math.round(view.offsetTop) : "—", Math.round(scrollY)
    ];
    main.style.setProperty("--measured-top", inset);
    main.classList.toggle("mask-sample", row.bottom > panel.getBoundingClientRect().top - 2);
    fields.forEach((field, i) => {
      if (field.textContent !== String(values[i])) field.textContent = values[i];
    });
  }

  function show(enabled) {
    document.body.classList.toggle("show-bounds", enabled);
    frame.hidden = !enabled;
    button.setAttribute("aria-pressed", String(enabled));
    measure();
  }

  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "./bounds.css";
  style.onload = () => {
    document.body.append(frame);
    button.textContent = "边界";
    button.title = "显示或隐藏诊断边界";
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-controls", frame.id);
    button.onclick = () => show(frame.hidden);
    show(true);
    for (const target of [window, view]) {
      target?.addEventListener("resize", measure);
      target?.addEventListener("scroll", measure, { passive: true });
    }
    window.addEventListener("pageshow", measure);
    if (window.ResizeObserver) new ResizeObserver(measure).observe(header);
  };
  document.head.append(style);
})();
