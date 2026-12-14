/*
 * Christmas theme: snow, string lights and a sleigh.
 * This file (with christmas.css and assets/christmas/) only exists on the "Christmas" branch.
 */
(function () {
  const isRoom = document.body.classList.contains("room-page");

  function add(parent, tag, className) {
    const node = parent.appendChild(document.createElement(tag));
    if (className) node.className = className;
    node.setAttribute("aria-hidden", "true");
    return node;
  }

  // behind the page, so nothing ever covers the video
  const back = add(document.body, "div", "xm-back");
  for (let i = 0; i < (isRoom ? 35 : 70); i++) {
    const flake = add(back, "span", "xm-flake");
    const size = 2 + Math.random() * 4;
    flake.style.cssText =
      "left:" + Math.random() * 100 + "%;width:" + size + "px;height:" + size + "px;opacity:" + (0.25 + Math.random() * 0.55) +
      ";animation-duration:" + (9 + Math.random() * 14) + "s;animation-delay:-" + Math.random() * 20 + "s";
    flake.style.setProperty("--dx", Math.random() * 80 - 40 + "px");
  }
  add(back, "div", "xm-snow");
  if (!isRoom) add(back, "img", "xm-sleigh").src = "assets/christmas/sleigh.svg";

  const lights = add(document.body, "div", "xm-lights");
  for (let i = 0; i < 24; i++) add(lights, "b");

  // same code version, plus a "+christmas" build tag (SemVer build metadata)
  const badge = document.getElementById("versionBadge");
  if (badge && badge.textContent) badge.textContent += "+christmas";
})();
