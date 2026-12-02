const scene = document.querySelector(".scene");
const buddy = document.querySelector("#buddy");
const speech = document.querySelector("#speech");
const moodButtons = document.querySelectorAll(".habitat-controls button");
const greetings = { idle: "hi, human!", focus: "quiet time…", cheer: "you did it!" };

for (const button of moodButtons) {
  button.addEventListener("click", () => {
    const mood = button.dataset.mood;
    scene.dataset.mood = mood;
    buddy.src = "./assets/buddy-" + mood + ".png";
    speech.textContent = greetings[mood];
    for (const choice of moodButtons) {
      choice.setAttribute("aria-pressed", String(choice === button));
    }
  });
}

const motionButton = document.querySelector("#motion");
const motionIcon = motionButton.querySelector("use");
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
function setPaused(paused) {
  scene.classList.toggle("is-paused", paused);
  scene.classList.toggle("user-play", !paused && motionPreference.matches);
  const label = paused ? "Play habitat animation" : "Pause habitat animation";
  motionButton.setAttribute("aria-label", label);
  motionButton.title = label;
  motionIcon.setAttribute("href", paused ? "#play" : "#pause");
}
setPaused(motionPreference.matches);
motionPreference.addEventListener("change", () => setPaused(motionPreference.matches));
motionButton.addEventListener("click", () => setPaused(!scene.classList.contains("is-paused")));

const downloadHelp = document.querySelector("#download-help");
for (const link of document.querySelectorAll("[data-download]")) {
  link.addEventListener("click", (event) => {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      // Let the browser start the native download before focusing its instructions.
      setTimeout(() => { if (!downloadHelp.open) downloadHelp.showModal(); }, 0);
    }
  });
}
downloadHelp.addEventListener("click", (event) => {
  const box = downloadHelp.getBoundingClientRect();
  if (event.target === downloadHelp &&
      (event.clientX < box.left || event.clientX > box.right ||
       event.clientY < box.top || event.clientY > box.bottom)) {
    downloadHelp.close();
  }
});
