const korean = /^ko\b/i.test(navigator.language ?? "");
if (korean) {
  document.documentElement.lang = "ko";
  for (const element of document.querySelectorAll("[data-ko]")) element.textContent = element.dataset.ko;
}
const text = (en, ko) => (korean ? ko : en);
const words = {
  pending: text("Starting…", "시작하는 중…"),
  waiting: "",
  ok: text("Running", "실행 중"),
  failed: text("Failed", "실패"),
  stopped: text("Stopped", "멈춤"),
};
const desktop = window.pastirDesktop;

function show(status) {
  const server = status.core === "ok" ? status.server : "waiting";
  document.getElementById("core").dataset.state = status.core;
  document.getElementById("core-state").textContent = words[status.core];
  document.getElementById("server").dataset.state = server;
  document.getElementById("server-state").textContent = words[server];
  document.getElementById("hc-version").textContent = status.versions ? `herdr-core ${status.versions.hc}` : "";
  const failed = status.core === "failed" || status.server === "failed" || status.server === "stopped";
  document.getElementById("title").textContent = failed
    ? (status.server === "stopped" ? text("Pastir stopped", "Pastir가 멈췄습니다") : text("Pastir could not start", "Pastir를 시작하지 못했습니다"))
    : status.server === "ok" ? text("Opening Pastir…", "Pastir를 여는 중…") : text("Starting Pastir…", "Pastir를 시작하는 중…");
  const detail = document.getElementById("detail");
  detail.textContent = status.detail;
  detail.hidden = !failed || status.detail === "";
  document.getElementById("retry").hidden = !failed;
}

function showUpdate(update) {
  document.getElementById("update").hidden = update === null;
  if (update === null) return;
  document.getElementById("update-text").textContent = update.text;
  document.getElementById("update-install").textContent = update.action;
}

document.getElementById("retry").addEventListener("click", () => desktop.retry());
document.getElementById("logs").addEventListener("click", () => desktop.showLogs());
desktop.onStatus(show);
void desktop.status().then(show);

const install = document.getElementById("update-install");
install.addEventListener("click", () => {
  // answered when Pastir keeps running (a .deb's password prompt cancelled), so it may be pressed again; also when a
  // .deb installed, a moment before Pastir quits
  install.disabled = true;
  const again = () => { install.disabled = false; };
  window.pastirUpdate.install().then(again, again);
});
let updateTold = false;
window.pastirUpdate.onChange((update) => {
  updateTold = true;
  showUpdate(update);
});
void window.pastirUpdate.current().then((update) => {
  if (!updateTold) showUpdate(update);
});
