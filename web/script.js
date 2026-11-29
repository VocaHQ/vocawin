document.documentElement.classList.add("js");

const menuToggle = document.querySelector("[data-menu-toggle]");
const navigation = document.querySelector("[data-navigation]");
const menuLabel = menuToggle?.querySelector(".sr-only");

if (menuToggle && navigation) {
  const closeNavigation = ({ returnFocus = false } = {}) => {
    menuToggle.setAttribute("aria-expanded", "false");
    if (menuLabel) menuLabel.textContent = "Open navigation";
    navigation.classList.remove("is-open");
    if (returnFocus) menuToggle.focus();
  };

  menuToggle.addEventListener("click", () => {
    const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
    if (isOpen) {
      closeNavigation();
    } else {
      menuToggle.setAttribute("aria-expanded", "true");
      if (menuLabel) menuLabel.textContent = "Close navigation";
      navigation.classList.add("is-open");
    }
  });

  navigation.addEventListener("click", (event) => {
    if (event.target instanceof HTMLAnchorElement) {
      closeNavigation();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && menuToggle.getAttribute("aria-expanded") === "true") {
      closeNavigation({ returnFocus: true });
    }
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 920 && menuToggle.getAttribute("aria-expanded") === "true") {
      closeNavigation();
    }
  });
}

const timeNode = document.querySelector("[data-local-time]");
const yearNodes = document.querySelectorAll("[data-current-year]");

function updateClock() {
  const now = new Date();
  if (timeNode) {
    timeNode.textContent = new Intl.DateTimeFormat(undefined, {
      hour: "numeric",
      minute: "2-digit",
    }).format(now);
  }
  yearNodes.forEach((node) => {
    node.textContent = String(now.getFullYear());
  });
}

updateClock();
window.setInterval(updateClock, 30_000);

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const revealNodes = document.querySelectorAll(".reveal");

if (reduceMotion.matches || !("IntersectionObserver" in window)) {
  revealNodes.forEach((node) => node.classList.add("is-visible"));
} else {
  const revealObserver = new IntersectionObserver(
    (entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.14 },
  );

  revealNodes.forEach((node) => revealObserver.observe(node));

  window.setTimeout(() => {
    revealNodes.forEach((node) => node.classList.add("is-visible"));
  }, 900);
}

// Motion: hero scene, in-view loops, install frames.
// Base markup and CSS are the final frame, so no-JS and reduced-motion
// visitors see the finished state. The Pause motion button freezes it all.
const root = document.documentElement;
const motionToggle = document.querySelector("[data-motion-toggle]");
const motionLabel = document.querySelector("[data-motion-label]");
let motionPaused = false;

const canAnimate = () => !reduceMotion.matches && !motionPaused && !document.hidden;

const demo = document.querySelector("[data-demo]");
const demoCopy = document.querySelector("[data-demo-copy]");
const demoState = document.querySelector("[data-demo-state]");
const phrases = [
  "Ship the notes after lunch and move the review to Thursday.",
  "Leave the draft in the shared folder when you are done.",
  "Ping the room if the build is still running at six.",
];
const stateLabels = {
  ready: "ready",
  listening: "listening…",
  transcribing: "transcribing",
  typing: "typing",
  done: "text inserted",
};

let demoTimer = 0;
let demoInView = false;
let phraseIndex = 0;

function setPhase(phase) {
  if (!demo) return;
  demo.dataset.phase = phase === "typing" ? "done" : phase;
  if (demoState) demoState.textContent = stateLabels[phase];
}

function showFinalFrame() {
  window.clearTimeout(demoTimer);
  setPhase("done");
  if (demoCopy) demoCopy.textContent = phrases[phraseIndex];
}

function runScene() {
  window.clearTimeout(demoTimer);
  if (!demo || !demoCopy || !canAnimate() || !demoInView) return;
  const phrase = phrases[phraseIndex];
  const steps = [
    ["ready", 900, () => { demoCopy.textContent = ""; }],
    ["listening", 2200],
    ["transcribing", 700],
  ];
  let step = 0;
  const next = () => {
    if (!canAnimate()) return showFinalFrame();
    if (step < steps.length) {
      const [phase, wait, before] = steps[step++];
      if (before) before();
      setPhase(phase);
      demoTimer = window.setTimeout(next, wait);
      return;
    }
    setPhase("typing");
    let typed = 0;
    const type = () => {
      if (!canAnimate()) return showFinalFrame();
      typed += 1;
      demoCopy.textContent = phrase.slice(0, typed);
      if (typed < phrase.length) {
        demoTimer = window.setTimeout(type, 32);
      } else {
        setPhase("done");
        phraseIndex = (phraseIndex + 1) % phrases.length;
        demoTimer = window.setTimeout(runScene, 2600);
      }
    };
    type();
  };
  next();
}

const animated = document.querySelectorAll("[data-animate]");
const installFrames = document.querySelector("[data-install-frames]");
let installTimer = 0;
let installInView = false;

function cycleInstall() {
  window.clearInterval(installTimer);
  if (!installFrames) return;
  if (!canAnimate() || !installInView) {
    delete installFrames.dataset.active;
    return;
  }
  let active = 1;
  installFrames.dataset.active = String(active);
  installTimer = window.setInterval(() => {
    active = (active % 3) + 1;
    installFrames.dataset.active = String(active);
  }, 1800);
}

function refreshMotion() {
  root.classList.toggle("motion-paused", motionPaused);
  animated.forEach((node) => {
    node.classList.toggle("is-playing", canAnimate() && node.dataset.inView === "true");
  });
  if (canAnimate()) {
    runScene();
  } else {
    showFinalFrame();
  }
  cycleInstall();
}

if (!reduceMotion.matches && "IntersectionObserver" in window) {
  if (motionToggle) motionToggle.hidden = false;

  const viewObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.target === demo) {
          const wasInView = demoInView;
          demoInView = entry.isIntersecting;
          if (demoInView && !wasInView) runScene();
          if (!demoInView) showFinalFrame();
        } else if (entry.target === installFrames) {
          installInView = entry.isIntersecting;
          cycleInstall();
        } else {
          entry.target.dataset.inView = String(entry.isIntersecting);
          entry.target.classList.toggle("is-playing", entry.isIntersecting && canAnimate());
        }
      });
    },
    { threshold: 0.25 },
  );

  [demo, installFrames, ...animated].forEach((node) => node && viewObserver.observe(node));

  document.addEventListener("visibilitychange", refreshMotion);
  reduceMotion.addEventListener?.("change", refreshMotion);
}

motionToggle?.addEventListener("click", () => {
  motionPaused = !motionPaused;
  motionToggle.setAttribute("aria-pressed", String(motionPaused));
  if (motionLabel) motionLabel.textContent = motionPaused ? "Play motion" : "Pause motion";
  refreshMotion();
});

const faqItems = document.querySelectorAll(".faq-list details");
faqItems.forEach((detail) => {
  detail.addEventListener("toggle", () => {
    if (!detail.open) return;
    faqItems.forEach((other) => {
      if (other !== detail) other.open = false;
    });
  });
});
