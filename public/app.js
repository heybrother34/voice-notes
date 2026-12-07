const recordButton = document.querySelector("#recordButton");
const timer = document.querySelector("#timer");
const recordHint = document.querySelector("#recordHint");
const draft = document.querySelector("#draft");
const preview = document.querySelector("#preview");
const title = document.querySelector("#title");
const notes = document.querySelector("#notes");
const messages = document.querySelector("#messages");
const messageForm = document.querySelector("#message-form");
const messageText = document.querySelector("#message-text");
const photoInput = document.querySelector("#photo-input");
const photoPreview = document.querySelector("#photo-preview");
const photoPreviewImage = document.querySelector("#photo-preview-image");
const challengeResponse = document.querySelector("#challenge-response");
const toast = document.querySelector("#toast");
const elviaResponse = document.querySelector("#elvia-response");
const elviaResponseText = document.querySelector("#elvia-response-text");
const maxPhotoSize = 4 * 1024 * 1024;
let recorder;
let chunks = [];
let startedAt;
let timerId;
let draftBlob;
let draftUrl;
let draftSaved = false;
let selectedPhoto;
let photoPreviewUrl;
let toastTimer;

async function enablePushNotifications() {
  if (!window.isSecureContext || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    showToast("Abre la app en un navegador compatible para activar avisos");
    return;
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    showToast("Permite las notificaciones en el navegador");
    return;
  }

  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const keyResponse = await fetch("/api/push/vapid-public-key");
  if (!keyResponse.ok) throw new Error("No se pudo obtener la clave push");
  const { publicKey } = await keyResponse.json();

  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey)
  });

  const response = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(subscription.toJSON())
  });
  if (!response.ok) throw new Error("No se pudo guardar la suscripción");

  localStorage.setItem("elvia-push-enabled", "true");
  updateNotificationButton();
  showToast("Avisos diarios activados");
}

function urlBase64ToUint8Array(value) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function updateNotificationButton() {
  const button = document.querySelector("#notification-button");
  if (!button) return;
  if (!window.isSecureContext || !("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    button.textContent = "Avisos no disponibles";
    button.disabled = true;
  } else if (Notification.permission === "granted") {
    button.textContent = localStorage.getItem("elvia-push-enabled") === "true" ? "Avisos activos" : "Activar avisos";
  } else if (Notification.permission === "denied") {
    button.textContent = "Avisos bloqueados";
  } else {
    button.textContent = "Activar avisos";
  }
}

async function checkMicrophonePermission() {
  if (!navigator.permissions?.query) return;
  try {
    const permission = await navigator.permissions.query({ name: "microphone" });
    const updateHint = () => {
      if (permission.state === "granted") {
        recordHint.textContent = "Micrófono listo. Toca para grabar";
      } else if (permission.state === "denied") {
        recordHint.textContent = "Micrófono bloqueado. Actívalo en permisos del navegador";
      }
    };
    updateHint();
    permission.addEventListener("change", updateHint);
  } catch {
    // Some browsers do not support microphone permission queries.
  }
}

const challenges = [
  { category: "Memoria", title: "Recuerda cinco palabras", prompt: "Lee una vez: río, llave, naranja, nube, reloj. Luego aparta la vista y escribe todas las que recuerdes." },
  { category: "Atención", title: "Caza las letras", prompt: "Cuenta cuántas letras A hay en esta frase: La casa amarilla mira al mar bajo la mañana clara." },
  { category: "Lenguaje", title: "Busca otra palabra", prompt: "Escribe cinco palabras que empiecen con la última letra de tu nombre." },
  { category: "Cálculo", title: "Hazlo de cabeza", prompt: "Empieza en 100 y resta 7, cinco veces seguidas. Anota la secuencia completa." },
  { category: "Memoria", title: "Recrea un momento", prompt: "Recuerda qué desayunaste ayer. Anota tres detalles: un sabor, un color y dónde estabas." },
  { category: "Atención", title: "Encuentra lo distinto", prompt: "¿Cuántas veces aparece el número 3? 8 3 6 3 9 1 3 5 7 3 2 4 3" },
  { category: "Lenguaje", title: "Conecta ideas", prompt: "Escribe una frase que incluya estas tres palabras: ventana, música y domingo." },
  { category: "Razonamiento", title: "Piensa en categorías", prompt: "Nombra seis cosas que puedes encontrar en una cocina, sin repetir ninguna categoría." },
  { category: "Memoria", title: "Ordena tu día", prompt: "Sin mirar el calendario, escribe en orden tres cosas que hiciste ayer." },
  { category: "Atención", title: "Cuenta hacia atrás", prompt: "Di los días de la semana en orden inverso. Después, escríbelos empezando por el miércoles." },
  { category: "Cálculo", title: "Completa la serie", prompt: "Continúa la secuencia con los siguientes tres números: 2, 4, 8, 16, …" },
  { category: "Creatividad", title: "Usa algo de otra manera", prompt: "Piensa en tres usos distintos para una taza vacía y anótalos." },
  { category: "Lenguaje", title: "Describe sin nombrar", prompt: "Describe tu fruta favorita sin decir su nombre. Menciona su forma, textura y sabor." },
  { category: "Razonamiento", title: "Agrupa y explica", prompt: "Agrupa estas palabras en dos conjuntos y explica por qué: llave, manzana, pera, candado, uva, puerta." },
  { category: "Memoria", title: "La maleta viajera", prompt: "Lee una vez: sombrero, mapa, limón, cámara y bufanda. Tapa la pantalla y escribe todos los objetos que recuerdes." },
  { category: "Atención", title: "Semáforo de letras", prompt: "Cuenta cuántas letras E aparecen aquí: El tren verde espera en el andén mientras llueve." },
  { category: "Razonamiento", title: "Tres pistas", prompt: "La taza está a la izquierda del libro. La cuchara está a la derecha del libro. ¿Qué objeto queda en el centro?" },
  { category: "Cálculo", title: "Cuenta regresiva", prompt: "Empieza en 84 y resta 6 cada vez hasta llegar a 48. Puedes decir la serie en voz alta o escribirla." },
  { category: "Creatividad", title: "Historia relámpago", prompt: "Inventa una historia divertida de tres frases que incluya estas palabras: paraguas, galleta y bicicleta." },
  { category: "Lenguaje", title: "Palabras encadenadas", prompt: "Escribe cinco palabras: cada palabra nueva debe empezar con la última letra de la palabra anterior. Empieza con CASA." },
];

function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function setView(name) {
  document.querySelectorAll("[data-view]").forEach((button) => {
    const active = button.dataset.view === name;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  document.querySelectorAll("[data-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.panel !== name;
  });
  history.replaceState(null, "", `#${name}`);
}

document.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => setView(button.dataset.view));
});

function formatDuration(seconds) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function renderTimer() {
  timer.textContent = formatDuration(Math.floor((Date.now() - startedAt) / 1000));
}

function stopTimer() {
  if (timerId !== undefined) clearInterval(timerId);
  timerId = undefined;
  if (startedAt) renderTimer();
}

async function toggleRecording() {
  if (recorder?.state === "recording") {
    stopTimer();
    recorder.stop();
    return;
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (event) => {
    if (event.data.size) chunks.push(event.data);
  };
  recorder.onstop = () => {
    stream.getTracks().forEach((track) => track.stop());
    stopTimer();
    recordButton.classList.remove("recording");
    recordButton.setAttribute("aria-label", "Empezar a grabar");
    recordHint.textContent = "Revisa la grabación y guárdala";
    draftBlob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
    draftSaved = false;
    if (draftUrl) URL.revokeObjectURL(draftUrl);
    draftUrl = URL.createObjectURL(draftBlob);
    preview.src = draftUrl;
    draft.classList.remove("hidden");
  };
  recorder.start();
  startedAt = Date.now();
  renderTimer();
  timerId = setInterval(renderTimer, 250);
  recordButton.classList.add("recording");
  recordButton.setAttribute("aria-label", "Detener grabación");
  recordHint.textContent = "Grabando… toca para terminar";
}

function createEmpty(message) {
  const node = document.createElement("p");
  node.className = "empty";
  node.textContent = message;
  return node;
}

function renderVoiceNotes(entries) {
  notes.replaceChildren();
  if (!entries.length) {
    notes.append(createEmpty("Todavía no hay notas de voz."));
    return;
  }
  entries.forEach((entry) => {
    const article = document.createElement("article");
    article.className = "note";
    const details = document.createElement("div");
    const heading = document.createElement("h3");
    heading.className = "note-title";
    heading.textContent = entry.title || "Nota de voz";
    const date = document.createElement("div");
    date.className = "note-meta";
    date.textContent = new Date(entry.createdTime).toLocaleString("es");
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.preload = "none";
    audio.src = entry.url;
    audio.setAttribute("aria-label", `Reproducir ${entry.title || "nota de voz"}`);
    details.append(heading, date);
    article.append(details, audio);
    notes.append(article);
  });
}

function renderMessages(entries) {
  messages.replaceChildren();
  if (!entries.length) {
    messages.append(createEmpty("Aún no has guardado mensajes. Escribe el primero abajo."));
    return;
  }
  entries.forEach((entry) => {
    const article = document.createElement("article");
    article.className = `message-entry${entry.kind === "image" ? " has-image" : ""}`;
    const body = document.createElement("div");
    if (entry.text) {
      const text = document.createElement("p");
      text.textContent = entry.text;
      body.append(text);
    }
    const date = document.createElement("div");
    date.className = "message-meta";
    date.textContent = new Date(entry.createdTime).toLocaleString("es");
    body.append(date);
    article.append(body);
    if (entry.kind === "image") {
      const image = document.createElement("img");
      image.src = entry.url;
      image.alt = entry.title || "Foto guardada";
      image.loading = "lazy";
      article.append(image);
    }
    messages.append(article);
  });
  messages.scrollTop = messages.scrollHeight;
}

async function loadArchive() {
  try {
    const response = await fetch("/api/voice-notes");
    if (!response.ok) throw new Error("No se pudo cargar el archivo");
    const entries = await response.json();
    renderVoiceNotes(entries.filter((entry) => entry.kind === "audio"));
    renderMessages(entries.filter((entry) => entry.kind === "text" || entry.kind === "image"));
  } catch {
    notes.replaceChildren(createEmpty("No se pudo conectar con el archivo."));
    messages.replaceChildren(createEmpty("No se pudo conectar con el archivo."));
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 3000);
}

function clearPhoto() {
  if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
  photoPreviewUrl = undefined;
  selectedPhoto = undefined;
  photoInput.value = "";
  photoPreview.classList.add("hidden");
  photoPreviewImage.removeAttribute("src");
}

recordButton.addEventListener("click", async () => {
  try {
    await toggleRecording();
    recordHint.textContent = recorder?.state === "recording"
      ? "Grabando… toca para terminar"
      : "Micrófono listo. Toca para grabar";
  } catch (error) {
    if (error?.name === "NotAllowedError") {
      recordHint.textContent = "Permiso denegado. Actívalo en permisos del navegador";
    } else if (error?.name === "NotFoundError") {
      recordHint.textContent = "No se encontró ningún micrófono disponible";
    } else {
      recordHint.textContent = "No se pudo iniciar el micrófono. Inténtalo de nuevo";
    }
  }
});

document.querySelector("#discard").addEventListener("click", () => {
  draft.classList.add("hidden");
  preview.removeAttribute("src");
  if (draftUrl) URL.revokeObjectURL(draftUrl);
  draftUrl = undefined;
  draftBlob = undefined;
  draftSaved = false;
  title.value = "";
  timer.textContent = "00:00";
  recordHint.textContent = "Toca para empezar a grabar";
});

document.querySelector("#save").addEventListener("click", async (event) => {
  if (!draftBlob) return;
  const button = event.currentTarget;
  button.disabled = true;
  const form = new FormData();
  form.append("kind", "audio");
  form.append("audio", draftBlob, "voice-note.webm");
  form.append("title", title.value);
  try {
    if (!draftSaved) {
      const response = await fetch("/api/voice-notes", { method: "POST", body: form });
      if (!response.ok) throw new Error("No se pudo guardar la nota");
      draftSaved = true;
    }

    const processForm = new FormData();
    processForm.append("audio", draftBlob, "voice-note.webm");
    processForm.append("title", title.value.trim());
    const processResponse = await fetch("/api/elvia/process-audio", { method: "POST", body: processForm });
    const result = await processResponse.json().catch(() => ({}));
    if (!processResponse.ok) {
      const error = new Error(result.code || "processing_error");
      error.code = result.code || "processing_error";
      throw error;
    }

    const elviaReply = result.reply || "";

    if (elviaReply) {
      elviaResponseText.textContent = elviaReply;
      elviaResponse.classList.remove("hidden");
    }

    document.querySelector("#discard").click();
    showToast("Nota guardada y enviada a Elvia");
    await loadArchive();
  } catch (error) {
    const messages = {
      configuration_missing: "Falta configurar un secret del Worker.",
      google_service_account_invalid: "El JSON de la cuenta de servicio no es válido.",
      openai_transcription_401: "OpenAI rechazó la API key para transcripción.",
      openai_transcription_429: "OpenAI no tiene cuota disponible para transcribir.",
      openai_chat_401: "OpenAI rechazó la API key para generar la respuesta.",
      openai_chat_429: "OpenAI no tiene cuota disponible para responder.",
      google_auth_401: "Google rechazó la cuenta de servicio.",
      google_auth_403: "La cuenta de servicio no está autorizada en Google.",
      google_sheets_403: "Comparte la hoja con el correo de la cuenta de servicio.",
      google_docs_403: "Comparte el documento con el correo de la cuenta de servicio."
    };
    const detail = messages[error?.code] || "No se pudo procesar la nota. Puedes reintentar sin duplicarla.";
    recordHint.textContent = draftSaved
      ? `La nota ya está guardada. ${detail} Puedes reintentar.`
      : `No se pudo guardar la nota. ${detail}`;
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#refresh").addEventListener("click", loadArchive);

photoInput.addEventListener("change", () => {
  const [file] = photoInput.files;
  if (!file) return;
  if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(file.type)) {
    clearPhoto();
    showToast("Usa una imagen JPG, PNG o WebP");
    return;
  }
  if (file.size > maxPhotoSize) {
    clearPhoto();
    showToast("La foto debe pesar menos de 4 MB");
    return;
  }
  selectedPhoto = file;
  if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
  photoPreviewUrl = URL.createObjectURL(file);
  photoPreviewImage.src = photoPreviewUrl;
  photoPreview.classList.remove("hidden");
});

document.querySelector("#remove-photo").addEventListener("click", clearPhoto);

messageForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = messageText.value.trim();
  if (!text && !selectedPhoto) {
    messageText.focus();
    return;
  }
  const button = document.querySelector("#send-message");
  button.disabled = true;
  const form = new FormData();
  form.append("kind", selectedPhoto ? "image" : "text");
  form.append("text", text);
  form.append("title", text.slice(0, 80) || selectedPhoto?.name || "Foto");
  if (selectedPhoto) form.append("image", selectedPhoto, selectedPhoto.name);
  try {
    const response = await fetch("/api/voice-notes", { method: "POST", body: form });
    if (!response.ok) throw new Error("No se pudo guardar el mensaje");
    messageText.value = "";
    clearPhoto();
    showToast("Mensaje guardado");
    await loadArchive();
  } catch {
    showToast("No se pudo guardar. Inténtalo de nuevo.");
  } finally {
    button.disabled = false;
  }
});

function initChallenge() {
  const now = new Date();
  const dayNumber = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  const challenge = challenges[((dayNumber % challenges.length) + challenges.length) % challenges.length];
  const dateKey = localDateKey(now);
  const storageKey = `daily-challenge-${dateKey}`;
  document.querySelector("#challenge-date").textContent = now.toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" });
  document.querySelector("#challenge-category").textContent = challenge.category;
  document.querySelector("#challenge-title").textContent = challenge.title;
  document.querySelector("#challenge-prompt").textContent = challenge.prompt;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(storageKey) || "{}"); } catch { saved = {}; }
  challengeResponse.value = saved.response || "";
  const status = document.querySelector("#challenge-status");
  const completeButton = document.querySelector("#complete-challenge");
  if (saved.completed) {
    status.textContent = "Reto completado hoy";
    completeButton.textContent = "Completado ✓";
  }
  challengeResponse.addEventListener("input", () => {
    try { localStorage.setItem(storageKey, JSON.stringify({ ...saved, response: challengeResponse.value })); } catch { /* Local storage may be unavailable. */ }
    saved.response = challengeResponse.value;
  });
  completeButton.addEventListener("click", () => {
    saved = { response: challengeResponse.value, completed: true };
    try { localStorage.setItem(storageKey, JSON.stringify(saved)); } catch { /* Completion remains visible for this session. */ }
    status.textContent = "Reto completado hoy";
    completeButton.textContent = "Completado ✓";
    showToast("Buen trabajo. Mañana habrá otro reto.");
  });
}

function initCircuit() {
  const participantKey = "elvia-circuit-participant-id";
  const registrationForm = document.querySelector("#circuit-participant-form");
  const participantNameInput = document.querySelector("#circuit-participant-name");
  const registrationStatus = document.querySelector("#circuit-registration-status");
  const sessionPanel = document.querySelector("#circuit-session");
  const certificateButton = document.querySelector("#circuit-certificate-button");
  const certificate = document.querySelector("#participant-certificate");
  const certificateName = document.querySelector("#certificate-participant-name");
  const certificateDate = document.querySelector("#certificate-completion-date");
  const position = document.querySelector("#circuit-position");
  const completedCount = document.querySelector("#circuit-completed-count");
  const progressBar = document.querySelector("#circuit-progress-bar");
  const category = document.querySelector("#circuit-category");
  const title = document.querySelector("#circuit-title");
  const prompt = document.querySelector("#circuit-prompt");
  const response = document.querySelector("#circuit-response");
  const status = document.querySelector("#circuit-status");
  const completeButton = document.querySelector("#circuit-complete");
  const previousButton = document.querySelector("#circuit-previous");
  const nextButton = document.querySelector("#circuit-next");
  let participantId = localStorage.getItem(participantKey) || "";
  let participantName = "";
  let state = { index: 0, completed: [], responses: [], completedAt: "" };
  let saveTimer;

  function updateCertificate(completed) {
    const isFinished = completed === challenges.length;
    certificateButton.hidden = !isFinished;
    certificate.hidden = !isFinished;
    if (isFinished) {
      certificateName.textContent = participantName;
      certificateDate.textContent = `Completado el ${new Date(state.completedAt || Date.now()).toLocaleDateString("es-PA", { year: "numeric", month: "long", day: "numeric", timeZone: "America/Panama" })}`;
    }
  }

  function render() {
    const challenge = challenges[state.index];
    position.textContent = `Actividad ${state.index + 1} de ${challenges.length}`;
    const completed = state.completed.filter(Boolean).length;
    completedCount.textContent = `${completed} de ${challenges.length} completadas`;
    progressBar.value = completed;
    category.textContent = challenge.category;
    title.textContent = challenge.title;
    prompt.textContent = challenge.prompt;
    response.value = state.responses[state.index] || "";
    const isComplete = Boolean(state.completed[state.index]);
    status.textContent = isComplete ? "Actividad completada" : "A tu ritmo, sin presión";
    completeButton.textContent = isComplete ? "Completada ✓" : "Marcar como hecho ✓";
    completeButton.disabled = isComplete;
    previousButton.disabled = state.index === 0;
    nextButton.disabled = state.index === challenges.length - 1;
    updateCertificate(completed);
  }

  async function saveState() {
    const result = await fetch("/api/elvia/circuit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        participantId,
        participantName,
        responses: state.responses,
        completed: state.completed,
        completedAt: state.completedAt
      })
    });
    if (!result.ok) throw new Error("No se pudo sincronizar el progreso");
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    registrationStatus.textContent = "Guardando progreso…";
    saveTimer = setTimeout(async () => {
      try {
        await saveState();
        registrationStatus.textContent = "Nombre y progreso guardados";
      } catch {
        registrationStatus.textContent = "No se pudo guardar en Google Sheets. Revisa la conexión e inténtalo de nuevo.";
      }
    }, 350);
  }

  async function loadParticipant() {
    if (!participantId) return;
    const result = await fetch(`/api/elvia/circuit?participantId=${encodeURIComponent(participantId)}`);
    if (result.status === 404) return;
    if (!result.ok) throw new Error("No se pudo cargar el progreso");
    const saved = await result.json();
    participantName = saved.participantName || "";
    participantNameInput.value = participantName;
    state.responses = Array.isArray(saved.responses) ? saved.responses : [];
    state.completed = Array.isArray(saved.completed) ? saved.completed : [];
    state.completedAt = saved.completedAt || "";
    const nextIncomplete = state.completed.findIndex((value) => !value);
    state.index = nextIncomplete < 0 ? challenges.length - 1 : nextIncomplete;
    registrationForm.classList.add("hidden");
    sessionPanel.hidden = false;
    registrationStatus.textContent = "Progreso recuperado";
    render();
  }

  registrationForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    participantName = participantNameInput.value.trim();
    if (participantName.length < 2) {
      participantNameInput.focus();
      return;
    }
    participantId ||= crypto.randomUUID();
    localStorage.setItem(participantKey, participantId);
    registrationForm.classList.add("hidden");
    sessionPanel.hidden = false;
    registrationStatus.textContent = "Guardando participante…";
    render();
    try {
      await saveState();
      registrationStatus.textContent = "Nombre y progreso guardados";
    } catch {
      registrationStatus.textContent = "No se pudo guardar en Google Sheets. Revisa la conexión e inténtalo de nuevo.";
    }
  });

  response.addEventListener("input", () => {
    state.responses[state.index] = response.value;
    scheduleSave();
  });

  completeButton.addEventListener("click", () => {
    state.completed[state.index] = true;
    if (state.completed.filter(Boolean).length === challenges.length) {
      state.completedAt = new Date().toISOString();
    }
    render();
    scheduleSave();
    showToast("¡Reto completado!");
  });

  previousButton.addEventListener("click", () => {
    if (state.index === 0) return;
    state.index -= 1;
    render();
  });

  nextButton.addEventListener("click", () => {
    if (state.index >= challenges.length - 1) return;
    state.index += 1;
    render();
  });

  certificateButton.addEventListener("click", () => window.print());

  loadParticipant().catch(() => {
    registrationStatus.textContent = "No se pudo recuperar el progreso. Intenta guardar tu nombre de nuevo.";
  });
}

const initialView = location.hash.slice(1);
setView(["voice", "messages", "challenge", "circuit"].includes(initialView) ? initialView : "voice");
checkMicrophonePermission();
updateNotificationButton();
document.querySelector("#notification-button")?.addEventListener("click", () => {
  enablePushNotifications().catch(() => showToast("No se pudieron activar los avisos"));
});
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}
initChallenge();
initCircuit();
loadArchive();