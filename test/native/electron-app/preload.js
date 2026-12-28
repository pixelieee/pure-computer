const { ipcRenderer } = require("electron");
const log = (n, d) => ipcRenderer.send("log", n, d);
addEventListener("DOMContentLoaded", () => {
  const $ = (i) => document.getElementById(i);
  const { btn, field, rich, check, pick, scroll, strip } = Object.fromEntries(
    ["btn", "field", "rich", "check", "pick", "scroll", "strip"].map((i) => [i, $(i)]),
  );
  scroll.innerHTML = Array.from({ length: 200 }, (_, i) => `<div>Row ${i}</div>`).join("");
  let presses = 0;
  btn.onclick = (e) => {
    log("click", "btn trusted=" + e.isTrusted);
    $("said").textContent = `Pressed ${++presses} times`;
  };
  field.oninput = () => log("field", field.value);
  rich.oninput = () => log("rich", rich.innerText);
  check.onchange = () => log("check", check.checked);
  pick.onchange = () => log("pick", pick.value);
  scroll.onscroll = () => log("scroll", Math.round(scroll.scrollTop));
  document.onkeydown = (e) => log("key", e.key + (e.ctrlKey ? " ctrl" : "") + " on=" + (e.target.id || e.target.tagName));
  $("area").oninput = () => log("area", $("area").value);
  $("secret").oninput = () => log("secret", 1);
  document.onselectionchange = () => {
    const f = document.activeElement === field && field.selectionEnd - field.selectionStart === field.value.length && field.value.length;
    const r = getSelection().toString().trim().length > 0 && getSelection().toString().trim() === rich.innerText.trim();
    if (f || r) log("selall", f ? "field" : "rich");
  };
  document.onvisibilitychange = () => log("visibility", document.visibilityState);
  ipcRenderer.on("cmd", (_e, c) => {
    const [n, what, v] = c.split(" ");
    if (what === "reset") {
      field.value = "seed";
      rich.textContent = "seed rich";
      $("empty").textContent = "";
      check.checked = false;
      pick.value = "Alpha";
      scroll.scrollTop = 0;
      getSelection().removeAllRanges();
      if (document.activeElement) document.activeElement.blur();
    } else if (what === "rows")
      scroll.innerHTML = Array.from({ length: Number(v) }, (_, i) => `<div>Row ${i}</div>`).join("");
    else if (what === "color") strip.style.background = "#" + v;
    else if (what === "query") {
      if (scroll.scrollTop) log("scroll", Math.round(scroll.scrollTop));
      document.onselectionchange();
      log("vis", document.visibilityState);
      log("richnow", rich.innerHTML);
    }
    log("ack", n); // At once: timers of a hidden page can be seconds late.
  });
});
