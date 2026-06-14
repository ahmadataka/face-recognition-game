const MODEL_URL = "https://justadudewhohacks.github.io/face-api.js/models";
const STORAGE_KEY = "face-greeter-known-faces";
const MATCH_DISTANCE = 0.48;
const GREETING_COOLDOWN_MS = 9000;
const DETECTION_INTERVAL_MS = 350;

const video = document.getElementById("video");
const overlay = document.getElementById("overlay");
const statusText = document.getElementById("statusText");
const statusDot = document.getElementById("statusDot");
const personNameInput = document.getElementById("personName");
const faceList = document.getElementById("faceList");
const faceCount = document.getElementById("faceCount");
const logList = document.getElementById("logList");
const startButton = document.getElementById("startButton");
const captureButton = document.getElementById("captureButton");
const clearButton = document.getElementById("clearButton");
const voiceToggle = document.getElementById("voiceToggle");
const robotCharacter = document.getElementById("robotCharacter");
const robotSpeech = document.getElementById("robotSpeech");
const robotTitle = document.getElementById("robotTitle");

const state = {
  stream: null,
  isModelReady: false,
  matcher: null,
  labeledDescriptors: [],
  lastGreetingAt: 0,
  lastSpokenLabel: null,
  lastDetectionAt: 0,
  loopHandle: null,
  greetingAnimationHandle: null,
};

function setStatus(message, ready = false) {
  statusText.textContent = message;
  statusDot.classList.toggle("ready", ready);
}

function setRobotMood(message, mode = "idle", title = "Robo Host") {
  robotSpeech.textContent = message;
  robotTitle.textContent = title;
  robotCharacter.classList.toggle("greeting", mode === "greeting");

  if (mode !== "greeting") return;

  window.clearTimeout(state.greetingAnimationHandle);
  state.greetingAnimationHandle = window.setTimeout(() => {
    robotCharacter.classList.remove("greeting");
  }, 3200);
}

function logEvent(message) {
  const item = document.createElement("li");
  item.textContent = `${new Date().toLocaleTimeString()} - ${message}`;
  logList.prepend(item);

  while (logList.children.length > 8) {
    logList.removeChild(logList.lastChild);
  }
}

function serializeFaces() {
  const payload = state.labeledDescriptors.map(({ label, descriptors }) => ({
    label,
    descriptors: descriptors.map((descriptor) => Array.from(descriptor)),
  }));

  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

function restoreFaces() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return;

  try {
    const parsed = JSON.parse(raw);
    state.labeledDescriptors = parsed.map(
      ({ label, descriptors }) =>
        new faceapi.LabeledFaceDescriptors(
          label,
          descriptors.map((descriptor) => new Float32Array(descriptor)),
        ),
    );
    rebuildMatcher();
    renderFaceList();
  } catch (error) {
    console.error(error);
    localStorage.removeItem(STORAGE_KEY);
    logEvent("Saved faces could not be restored and were cleared.");
  }
}

function rebuildMatcher() {
  state.matcher =
    state.labeledDescriptors.length > 0
      ? new faceapi.FaceMatcher(state.labeledDescriptors, MATCH_DISTANCE)
      : null;
}

function renderFaceList() {
  faceList.innerHTML = "";

  if (state.labeledDescriptors.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "No one enrolled yet.";
    faceList.append(empty);
    faceCount.textContent = "0 saved";
    return;
  }

  let totalSamples = 0;

  state.labeledDescriptors.forEach(({ label, descriptors }) => {
    totalSamples += descriptors.length;
    const item = document.createElement("li");
    item.textContent = `${label} (${descriptors.length} sample${descriptors.length > 1 ? "s" : ""})`;
    faceList.append(item);
  });

  faceCount.textContent = `${state.labeledDescriptors.length} people, ${totalSamples} samples`;
}

async function loadModels() {
  setStatus("Loading face models...");

  await Promise.all([
    faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
    faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
    faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
  ]);

  state.isModelReady = true;
  setStatus("Models are ready. Start the camera to begin.", true);
  setRobotMood("My vision models are loaded. Start the camera and I will watch for visitors.");
  logEvent("Face detection and recognition models loaded.");
}

async function startCamera() {
  if (state.stream) {
    setStatus("Camera is already running.", true);
    return;
  }

  try {
    state.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });

    video.srcObject = state.stream;
    await video.play();
    resizeOverlay();
    setStatus("Camera is live. Show your face to the camera.", true);
    setRobotMood("Camera feed is live. I am ready to greet the next person.");
    logEvent("Camera started successfully.");
    detectLoop();
  } catch (error) {
    console.error(error);
    setStatus("Camera access failed. Please allow webcam permission.");
    setRobotMood("I cannot see anyone yet. Camera permission is required.");
    logEvent("Camera access was denied or unavailable.");
  }
}

function resizeOverlay() {
  const { videoWidth, videoHeight } = video;
  if (!videoWidth || !videoHeight) return;

  overlay.width = videoWidth;
  overlay.height = videoHeight;
}

function speakGreeting(label) {
  if (!voiceToggle.checked || !("speechSynthesis" in window)) return;

  const utterance = new SpeechSynthesisUtterance(
    label === "unknown"
      ? "Hello there. I can see you, but I do not know your name yet."
      : `Hello, ${label}. Nice to see you again.`,
  );
  utterance.rate = 1;
  utterance.pitch = 1.02;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

function maybeGreet(label) {
  const now = Date.now();
  const isCooldownDone = now - state.lastGreetingAt > GREETING_COOLDOWN_MS;
  const changedPerson = state.lastSpokenLabel !== label;

  if (!isCooldownDone && !changedPerson) return;

  state.lastGreetingAt = now;
  state.lastSpokenLabel = label;
  setRobotMood(
    label === "unknown"
      ? "Hello there. I can see you, but I do not know your name yet."
      : `Hello, ${label}. Nice to see you again.`,
    "greeting",
    label === "unknown" ? "Robo Host" : `${label}'s Greeter`,
  );
  speakGreeting(label);
  logEvent(label === "unknown" ? "Face detected, but not recognized." : `Recognized ${label}.`);
}

function drawResult(result, label) {
  const ctx = overlay.getContext("2d");
  const displaySize = { width: video.videoWidth, height: video.videoHeight };
  const resized = faceapi.resizeResults(result, displaySize);

  ctx.clearRect(0, 0, overlay.width, overlay.height);

  if (!resized?.detection) return;

  const drawBox = new faceapi.draw.DrawBox(resized.detection.box, {
    label,
    lineWidth: 3,
    boxColor: label === "unknown" ? "#e86f2d" : "#2e8b57",
  });

  drawBox.draw(overlay);
}

async function detectLoop() {
  if (!state.stream) return;

  state.loopHandle = requestAnimationFrame(detectLoop);

  const now = performance.now();
  if (now - state.lastDetectionAt < DETECTION_INTERVAL_MS) return;
  state.lastDetectionAt = now;

  if (video.readyState < HTMLMediaElement.HAVE_ENOUGH_DATA) return;

  const result = await faceapi
    .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions())
    .withFaceLandmarks()
    .withFaceDescriptor();

  const ctx = overlay.getContext("2d");
  ctx.clearRect(0, 0, overlay.width, overlay.height);

  if (!result) {
    setStatus("Looking for a face...");
    setRobotMood("Scanning the room for a face.");
    return;
  }

  let label = "unknown";

  if (state.matcher) {
    const bestMatch = state.matcher.findBestMatch(result.descriptor);
    label = bestMatch.label;
  }

  const confidence = label === "unknown" ? "new face" : label;
  setStatus(`Face detected: ${confidence}`, true);
  drawResult(result, label);
  if (label === "unknown") {
    setRobotMood("I can see someone new. Register a face if you want me to remember them.");
  }
  maybeGreet(label);
}

async function enrollCurrentFace() {
  const label = personNameInput.value.trim();
  if (!label) {
    setStatus("Type a name before enrolling.");
    setRobotMood("I need a name before I can remember this face.");
    return;
  }

  if (!state.stream) {
    setStatus("Start the camera before enrolling a face.");
    setRobotMood("Start the camera first so I can capture a face sample.");
    return;
  }

  const result = await faceapi
    .detectSingleFace(video, new faceapi.TinyFaceDetectorOptions())
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!result) {
    setStatus("No face detected. Center your face and try again.");
    setRobotMood("I could not capture a face. Ask the person to face the camera directly.");
    return;
  }

  const existing = state.labeledDescriptors.find(
    (descriptorGroup) => descriptorGroup.label.toLowerCase() === label.toLowerCase(),
  );

  if (existing) {
    existing.descriptors.push(result.descriptor);
  } else {
    state.labeledDescriptors.push(
      new faceapi.LabeledFaceDescriptors(label, [result.descriptor]),
    );
  }

  rebuildMatcher();
  serializeFaces();
  renderFaceList();
  personNameInput.value = "";
  setStatus(`Saved a face sample for ${label}.`, true);
  setRobotMood(`Enrollment complete. I will remember ${label} next time.`, "greeting");
  logEvent(`Enrolled a new sample for ${label}.`);
}

function clearFaces() {
  state.labeledDescriptors = [];
  state.matcher = null;
  state.lastSpokenLabel = null;
  localStorage.removeItem(STORAGE_KEY);
  renderFaceList();
  setStatus("Saved faces were cleared.", true);
  setRobotMood("Memory cleared. I am ready to learn faces again.");
  logEvent("All enrolled faces were removed.");
}

startButton.addEventListener("click", startCamera);
captureButton.addEventListener("click", enrollCurrentFace);
clearButton.addEventListener("click", clearFaces);
video.addEventListener("loadedmetadata", resizeOverlay);
window.addEventListener("resize", resizeOverlay);

renderFaceList();
restoreFaces();
loadModels().catch((error) => {
  console.error(error);
  setStatus("Model loading failed. Check your internet connection and refresh.");
  setRobotMood("My vision models did not load. Refresh after restoring connectivity.");
  logEvent("Face models failed to load.");
});
