
import { auth, db } from "./firebase.js";

import {
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    updateProfile
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import {
    doc,
    setDoc,
    getDoc,
    deleteDoc,
    collection,
    onSnapshot,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// CONFIGURACIÓN
const GROUP_ID = "dual-private";
const APP_START_DATE = "2026-12-15";
const NEW_HABIT_START_DATE = "2026-12-18";

const AUTHORIZED_USERS = [
    "hsZ0Ynf5ybQic4l7rfxahSUZBco1",
    "VrRCFQ8CLggKXMPMfbqgDySQPIL2"
];

const BROTHER_UIDS = {
    "hsZ0Ynf5ybQic4l7rfxahSUZBco1": "VrRCFQ8CLggKXMPMfbqgDySQPIL2",
    "VrRCFQ8CLggKXMPMfbqgDySQPIL2": "hsZ0Ynf5ybQic4l7rfxahSUZBco1"
};

const DAILY_HABITS = [
    "reading",
    "spiritual",
    "typing",
    "deadHang",
    "deadHangAccumulated",
    "stretch",
    "skincare"
];

const SPIRITUAL_ITEMS = [
    "devotional",
    "meditation",
    "journal",
    "gratitude"
];

const TIMER_CONFIG = {
    reading: { targetSeconds: 30 * 60, accumulated: true },
    typing: { targetSeconds: 10 * 60, accumulated: true },
    deadHang: { targetSeconds: 5 * 60, accumulated: false },
    deadHangAccumulated: { targetSeconds: 1 * 60, accumulated: true }
};

// ELEMENTOS
const authForm = document.getElementById("authForm");
const nameInput = document.getElementById("name");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");

const nameGroup = document.getElementById("nameGroup");
const formTitle = document.getElementById("formTitle");
const formDescription = document.getElementById("formDescription");
const submitButton = document.getElementById("submitButton");
const switchMode = document.getElementById("switchMode");
const switchText = document.getElementById("switchText");

const authCard = document.getElementById("authCard");
const userPanel = document.getElementById("userPanel");
const userName = document.getElementById("userName");
const logoutButton = document.getElementById("logoutButton");

const errorMessage = document.getElementById("errorMessage");
const successMessage = document.getElementById("successMessage");

// ESTADO
let isRegistering = false;
let isSubmitting = false;
let creatingProfile = false;

let currentUser = null;
let habitRecords = [];
let unsubscribeHabits = null;

let timerInterval = null;
let deadHangTimer = {
    elapsedSeconds: 0,
    startedAtMs: null
};
const timerWritesInProgress = new Set();

// ESTADO DEL HISTORIAL
let historyMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selectedHistoryDate = localDateKey();
let historyUserMode = "me";

const HABIT_LABELS = {
    reading: "Lectura",
    spiritual: "Rutina espiritual",
    typing: "EduClub Typewriter",
    deadHang: "Mirar en dirección al Sol",
    deadHangAccumulated: "Dead hang",
    stretch: "Estiramientos",
    skincare: "Cuidado de la piel"
};

// FECHAS LOCALES
function localDateKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function getMonday(date = new Date()) {
    const monday = new Date(date);
    const day = monday.getDay();

    monday.setDate(monday.getDate() - (day === 0 ? 6 : day - 1));
    monday.setHours(0, 0, 0, 0);

    return localDateKey(monday);
}

function getTodayRecords() {
    const today = localDateKey();

    return habitRecords.filter(record =>
        record.date === today &&
        record.kind === "daily" &&
        record.completed === true
    );
}

// MENSAJES
function showMessage(element, message) {
    errorMessage.classList.add("hidden");
    successMessage.classList.add("hidden");

    element.textContent = message;
    element.classList.remove("hidden");
}

function clearMessages() {
    errorMessage.classList.add("hidden");
    successMessage.classList.add("hidden");
}

function friendlyError(error) {
    const errors = {
        "auth/email-already-in-use": "Este correo ya tiene una cuenta.",
        "auth/invalid-email": "El correo no es válido.",
        "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
        "auth/invalid-credential": "Correo o contraseña incorrectos.",
        "auth/too-many-requests": "Demasiados intentos. Prueba más tarde.",
        "auth/network-request-failed": "Error de conexión.",
        "permission-denied": "Firebase ha rechazado el acceso. Revisa las reglas."
    };

    return errors[error.code] || error.message || "Ha ocurrido un error.";
}

// CAMBIAR ENTRE REGISTRO E INICIO
switchMode.addEventListener("click", () => {
    isRegistering = !isRegistering;
    clearMessages();

    nameGroup.classList.toggle("hidden", !isRegistering);

    formTitle.textContent = isRegistering
        ? "Crea tu cuenta"
        : "Entra en DUAL";

    formDescription.textContent = isRegistering
        ? "Empieza a construir tus hábitos."
        : "Continúa construyendo tus hábitos.";

    submitButton.textContent = isRegistering
        ? "Crear cuenta"
        : "Entrar";

    switchText.textContent = isRegistering
        ? "¿Ya tienes una cuenta?"
        : "¿Todavía no tienes cuenta?";

    switchMode.textContent = isRegistering
        ? "Iniciar sesión"
        : "Crear cuenta";

    nameInput.required = isRegistering;
    passwordInput.autocomplete = isRegistering
        ? "new-password"
        : "current-password";
});

// PERFIL
async function ensureUserProfile(user, requestedName = null) {
    const profileRef = doc(db, "users", user.uid);
    const profileSnap = await getDoc(profileRef);

    if (profileSnap.exists()) {
        return profileSnap.data();
    }

    const name = requestedName || user.displayName;

    if (!name) {
        throw new Error("No se encuentra el perfil de esta cuenta.");
    }

    const profile = {
        uid: user.uid,
        name,
        email: user.email,
        createdAt: serverTimestamp()
    };

    await setDoc(profileRef, profile);

    return { uid: user.uid, name, email: user.email };
}

// COMPROBAR GRUPO
async function verifyGroupAccess(user) {
    if (!AUTHORIZED_USERS.includes(user.uid)) {
        throw new Error("Esta cuenta no está autorizada para utilizar DUAL.");
    }

    const groupRef = doc(db, "groups", GROUP_ID);
    const groupSnap = await getDoc(groupRef);

    if (!groupSnap.exists()) {
        throw new Error("No se encuentra el grupo privado de DUAL.");
    }

    const members = groupSnap.data().members;

    if (!Array.isArray(members) || !members.includes(user.uid)) {
        throw new Error("Tu cuenta no pertenece al grupo privado de DUAL.");
    }
}

// MOSTRAR APLICACIÓN
function showUser(profile) {
    userName.textContent = profile.name || "Usuario";

    authCard.classList.add("hidden");
    userPanel.classList.remove("hidden");
    logoutButton.classList.remove("hidden");

    document.getElementById("dateLabel").textContent =
        new Date().toLocaleDateString("es-ES", {
            weekday: "short",
            day: "numeric",
            month: "short"
        }).toUpperCase();
}

// ESCUCHAR REGISTROS EN TIEMPO REAL
function listenToHabits() {
    if (unsubscribeHabits) {
        unsubscribeHabits();
    }

    const habitsRef = collection(
        db,
        "groups",
        GROUP_ID,
        "habits"
    );

    unsubscribeHabits = onSnapshot(
        habitsRef,
        snapshot => {
            habitRecords = snapshot.docs.map(item => ({
                id: item.id,
                ...item.data()
            }));

            updateDashboard();
        },
        error => {
            console.error("Error escuchando hábitos:", error);
            showMessage(errorMessage, "No se pudieron cargar los hábitos.");
        }
    );
}

// GUARDAR UN HÁBITO DIARIO
async function saveDailyHabit(habit, data = {}) {
    if (!currentUser) return;

    const date = localDateKey();
    const id = `${currentUser.uid}_${date}_${habit}`;

    const habitRef = doc(
        db,
        "groups",
        GROUP_ID,
        "habits",
        id
    );

    await setDoc(habitRef, {
        ownerUid: currentUser.uid,
        kind: "daily",
        habit,
        date,
        completed: true,
        ...data,
        updatedAt: serverTimestamp()
    }, { merge: true });
}

// ALTERNAR HÁBITO SENCILLO
async function toggleDailyHabit(habit) {
    if (!currentUser) return;

    const date = localDateKey();
    const id = `${currentUser.uid}_${date}_${habit}`;

    const habitRef = doc(
        db,
        "groups",
        GROUP_ID,
        "habits",
        id
    );

    const existing = habitRecords.find(record => record.id === id);

    if (existing) {
        await deleteDoc(habitRef);
    } else {
        await saveDailyHabit(habit);
    }
}

// RUTINA ESPIRITUAL
async function saveSpiritualChecks() {
    if (!currentUser) return;

    const checks = {};

    SPIRITUAL_ITEMS.forEach(item => {
        const checkbox = document.querySelector(
            `[data-spiritual="${item}"]`
        );

        checks[item] = checkbox.checked;
    });

    const completed = SPIRITUAL_ITEMS.every(item => checks[item]);

    const date = localDateKey();
    const id = `${currentUser.uid}_${date}_spiritual`;

    const habitRef = doc(
        db,
        "groups",
        GROUP_ID,
        "habits",
        id
    );

    if (completed) {
        await setDoc(habitRef, {
            ownerUid: currentUser.uid,
            kind: "daily",
            habit: "spiritual",
            date,
            completed: true,
            checks,
            updatedAt: serverTimestamp()
        }, { merge: true });
    } else {
        await setDoc(habitRef, {
            ownerUid: currentUser.uid,
            kind: "daily",
            habit: "spiritual",
            date,
            completed: false,
            checks,
            updatedAt: serverTimestamp()
        }, { merge: true });
    }
}

// ENTRENAMIENTO
async function toggleTraining(type) {
    if (!currentUser) return;

    const date = localDateKey();
    const id = `${currentUser.uid}_${date}_${type}`;

    const trainingRef = doc(
        db,
        "groups",
        GROUP_ID,
        "habits",
        id
    );

    const existing = habitRecords.find(record => record.id === id);

    if (existing) {
        await deleteDoc(trainingRef);
    } else {
        await setDoc(trainingRef, {
            ownerUid: currentUser.uid,
            kind: "training",
            type,
            date,
            week: getMonday(),
            completed: true,
            createdAt: serverTimestamp()
        });
    }
}

// TEMPORIZADORES
function formatDuration(totalSeconds) {
    const safeSeconds = Math.max(0, Math.floor(totalSeconds));
    const minutes = Math.floor(safeSeconds / 60);
    const seconds = safeSeconds % 60;

    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function getMyTodayRecord(habit) {
    if (!currentUser) return null;

    const today = localDateKey();

    return habitRecords.find(record =>
        record.ownerUid === currentUser.uid &&
        record.date === today &&
        record.kind === "daily" &&
        record.habit === habit
    ) || null;
}

function getStoredTimerElapsed(record) {
    if (!record) return 0;

    const baseSeconds = Number(record.elapsedSeconds) || 0;

    if (typeof record.startedAtMs === "number") {
        return baseSeconds + Math.max(
            0,
            Math.floor((Date.now() - record.startedAtMs) / 1000)
        );
    }

    return baseSeconds;
}

function getDeadHangElapsed() {
    if (deadHangTimer.startedAtMs === null) {
        return deadHangTimer.elapsedSeconds;
    }

    return deadHangTimer.elapsedSeconds + Math.max(
        0,
        Math.floor((Date.now() - deadHangTimer.startedAtMs) / 1000)
    );
}

async function writeTimerRecord(habit, values) {
    if (!currentUser) return;

    const date = localDateKey();
    const id = `${currentUser.uid}_${date}_${habit}`;
    const habitRef = doc(db, "groups", GROUP_ID, "habits", id);

    await setDoc(habitRef, {
        ownerUid: currentUser.uid,
        kind: "daily",
        habit,
        date,
        completed: false,
        ...values,
        updatedAt: serverTimestamp()
    }, { merge: true });
}

async function completeTimerHabit(habit) {
    if (!currentUser || timerWritesInProgress.has(habit)) return;

    timerWritesInProgress.add(habit);

    try {
        const targetSeconds = TIMER_CONFIG[habit].targetSeconds;

        if (habit === "deadHang") {
            deadHangTimer.elapsedSeconds = targetSeconds;
            deadHangTimer.startedAtMs = null;
        }

        await writeTimerRecord(habit, {
            elapsedSeconds: targetSeconds,
            startedAtMs: null,
            completed: true
        });
    } catch (error) {
        console.error(`No se pudo completar ${habit}:`, error);
        alert("No se pudo guardar el temporizador. Comprueba tu conexión.");
    } finally {
        timerWritesInProgress.delete(habit);
        updateTimerUI();
    }
}

async function handleTimerButton(habit) {
    if (!currentUser || timerWritesInProgress.has(habit)) return;

    const config = TIMER_CONFIG[habit];
    const record = getMyTodayRecord(habit);

    if (record?.completed) return;

    timerWritesInProgress.add(habit);

    try {
        if (habit === "deadHang") {
            if (deadHangTimer.startedAtMs !== null) {
                // Dead hang no admite pausas: interrumpir reinicia la sesión.
                deadHangTimer = {
                    elapsedSeconds: 0,
                    startedAtMs: null
                };
            } else {
                deadHangTimer.startedAtMs = Date.now();
            }

            updateTimerUI();
            return;
        }

        const elapsedSeconds = Math.min(
            getStoredTimerElapsed(record),
            config.targetSeconds
        );

        if (typeof record?.startedAtMs === "number") {
            // Pausar: consolidar el tiempo transcurrido en Firestore.
            await writeTimerRecord(habit, {
                elapsedSeconds,
                startedAtMs: null,
                completed: elapsedSeconds >= config.targetSeconds
            });
        } else {
            // Iniciar o reanudar: el tiempo de inicio queda guardado.
            await writeTimerRecord(habit, {
                elapsedSeconds,
                startedAtMs: Date.now(),
                completed: false
            });
        }
    } catch (error) {
        console.error(`Error en el temporizador ${habit}:`, error);
        alert("No se pudo actualizar el temporizador. Comprueba tu conexión.");
    } finally {
        timerWritesInProgress.delete(habit);
        updateTimerUI();
    }
}

function updateTimerUI() {
    if (!currentUser) return;

    ["reading", "typing", "deadHang", "deadHangAccumulated"].forEach(habit => {
        const config = TIMER_CONFIG[habit];
        const record = getMyTodayRecord(habit);
        const status = document.getElementById(`${habit}Status`);
        const button = document.querySelector(
            `.timer-button[data-action="${habit}"]`
        );

        if (!status || !button) return;

        const completed = Boolean(record?.completed);
        const isDeadHang = habit === "deadHang";

        let elapsedSeconds = isDeadHang
            ? (completed ? config.targetSeconds : getDeadHangElapsed())
            : getStoredTimerElapsed(record);

        elapsedSeconds = Math.min(elapsedSeconds, config.targetSeconds);

        const isRunning = isDeadHang
            ? deadHangTimer.startedAtMs !== null
            : typeof record?.startedAtMs === "number";

        status.textContent = completed
            ? `Completado · ${formatDuration(config.targetSeconds)}`
            : `${formatDuration(elapsedSeconds)} / ${formatDuration(config.targetSeconds)}`;

        button.disabled = completed || timerWritesInProgress.has(habit);
        button.classList.toggle("is-running", isRunning);

        if (completed) {
            button.textContent = "Completado ✓";
        } else if (isDeadHang && isRunning) {
            button.textContent = "Cancelar";
        } else if (isRunning) {
            button.textContent = "Pausar";
        } else if (elapsedSeconds > 0) {
            button.textContent = "Reanudar";
        } else {
            button.textContent = "Iniciar";
        }

        if (!isDeadHang && isRunning && elapsedSeconds >= config.targetSeconds) {
            completeTimerHabit(habit);
        }

        if (isDeadHang && isRunning && elapsedSeconds >= config.targetSeconds) {
            completeTimerHabit(habit);
        }
    });
}

function startTimerTicker() {
    if (timerInterval !== null) {
        clearInterval(timerInterval);
    }

    timerInterval = setInterval(updateTimerUI, 1000);
}

// HISTORIAL Y ESTADÍSTICAS
function dateFromKey(key) {
    const [year, month, day] = key.split("-").map(Number);
    return new Date(year, month - 1, day);
}

function dateKeyFromParts(year, monthIndex, day) {
    return localDateKey(new Date(year, monthIndex, day));
}

function getHistoryUid() {
    if (!currentUser) return null;
    return historyUserMode === "me"
        ? currentUser.uid
        : BROTHER_UIDS[currentUser.uid];
}

function getHabitsForDate(dateKey) {
    if (dateKey < NEW_HABIT_START_DATE) {
        return DAILY_HABITS.filter(habit => habit !== "deadHangAccumulated");
    }

    return DAILY_HABITS;
}

function getDailyCount(uid, dateKey) {
    const records = habitRecords.filter(record =>
        record.ownerUid === uid &&
        record.date === dateKey &&
        record.kind === "daily" &&
        record.completed === true
    );

    return getHabitsForDate(dateKey).filter(habit =>
        records.some(record => record.habit === habit)
    ).length;
}

function getTimerMinutes(uid, dateKeys, habit) {
    const records = habitRecords.filter(record =>
        record.ownerUid === uid &&
        dateKeys.includes(record.date) &&
        record.kind === "daily" &&
        record.habit === habit
    );

    const seconds = records.reduce((total, record) => {
        let elapsed = Number(record.elapsedSeconds) || 0;

        if (record.date === localDateKey() && typeof record.startedAtMs === "number") {
            elapsed += Math.max(0, Math.floor((Date.now() - record.startedAtMs) / 1000));
        }

        return total + elapsed;
    }, 0);

    return Math.floor(seconds / 60);
}

function getFullDayStreak(uid) {
    const today = dateFromKey(localDateKey());
    let cursor = new Date(today);

    // El día actual todavía puede completarse; la racha se mide hasta ayer
    // mientras hoy no se hayan completado los siete hábitos.
    if (getDailyCount(uid, localDateKey(cursor)) < getHabitsForDate(localDateKey(cursor)).length) {
        cursor.setDate(cursor.getDate() - 1);
    }

    let streak = 0;

    while (getDailyCount(uid, localDateKey(cursor)) === getHabitsForDate(localDateKey(cursor)).length) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
    }

    return streak;
}

function renderHistory() {
    if (!currentUser) return;

    const uid = getHistoryUid();
    if (!uid) return;

    const todayKey = localDateKey();
    const today = dateFromKey(todayKey);
    const monthYear = historyMonth.getFullYear();
    const monthIndex = historyMonth.getMonth();
    const monthFirst = new Date(monthYear, monthIndex, 1);
    const daysInMonth = new Date(monthYear, monthIndex + 1, 0).getDate();
    const firstWeekday = (monthFirst.getDay() + 6) % 7;
    const monthLabel = historyMonth.toLocaleDateString("es-ES", {
        month: "long",
        year: "numeric"
    });

    document.getElementById("historyMonthLabel").textContent =
        monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1);

    document.querySelectorAll("[data-history-user]").forEach(button => {
        button.classList.toggle("active", button.dataset.historyUser === historyUserMode);
    });

    const nextMonth = new Date(monthYear, monthIndex + 1, 1);
    const currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    document.getElementById("historyNextMonth").disabled = nextMonth > currentMonth;

    const lastDayToCount = monthYear === today.getFullYear() && monthIndex === today.getMonth()
        ? today.getDate()
        : (new Date(monthYear, monthIndex, 1) < currentMonth ? daysInMonth : 0);

    const monthDateKeys = Array.from({ length: lastDayToCount }, (_, index) =>
        dateKeyFromParts(monthYear, monthIndex, index + 1)
    ).filter(key => key >= APP_START_DATE);
    const daysToCount = monthDateKeys.length;

    const monthCompleted = monthDateKeys.reduce((total, key) =>
        total + getDailyCount(uid, key), 0
    );
    const monthPossible = monthDateKeys.reduce(
        (total, key) => total + getHabitsForDate(key).length,
        0
    );
    const monthPercent = monthPossible
        ? Math.round(monthCompleted / monthPossible * 100)
        : 0;

    document.getElementById("historyMonthPercent").textContent = `${monthPercent}%`;
    document.getElementById("historyMonthDays").textContent = `${monthCompleted} / ${monthPossible}`;
    document.getElementById("historyStreak").textContent = `${getFullDayStreak(uid)} días`;
    document.getElementById("historyReadingMinutes").textContent =
        `${getTimerMinutes(uid, monthDateKeys, "reading")} min`;
    document.getElementById("historyTypingMinutes").textContent =
        `${getTimerMinutes(uid, monthDateKeys, "typing")} min`;
    const monthTraining = habitRecords.filter(record =>
        record.ownerUid === uid &&
        record.kind === "training" &&
        monthDateKeys.includes(record.date) &&
        record.completed === true
    ).length;
    document.getElementById("historyTrainingCount").textContent = `${monthTraining}`;

    const calendar = document.getElementById("historyCalendar");
    calendar.innerHTML = "";

    for (let blank = 0; blank < firstWeekday; blank += 1) {
        const emptyCell = document.createElement("span");
        emptyCell.className = "calendar-empty";
        calendar.appendChild(emptyCell);
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
        const key = dateKeyFromParts(monthYear, monthIndex, day);
        const isFuture = key > todayKey;
        const beforeLaunch = key < APP_START_DATE;
        const count = (isFuture || beforeLaunch) ? 0 : getDailyCount(uid, key);
        const habitsForDay = getHabitsForDate(key);
        const percent = Math.round(count / habitsForDay.length * 100);
        const button = document.createElement("button");

        button.type = "button";
        button.className = "calendar-day";
        button.dataset.historyDate = key;
        button.disabled = isFuture || beforeLaunch;
        button.classList.toggle("has-progress", count > 0);
        button.classList.toggle("is-complete", count === habitsForDay.length);
        button.classList.toggle("is-selected", key === selectedHistoryDate);
        button.classList.toggle("is-today", key === todayKey);
        button.innerHTML = `<span class="calendar-number">${day}</span><span class="calendar-percent">${isFuture ? "" : `${percent}%`}</span>`;
        calendar.appendChild(button);
    }

    renderSelectedHistoryDay(uid);
}

function renderSelectedHistoryDay(uid) {
    const key = selectedHistoryDate;
    const date = dateFromKey(key);
    const isFuture = key > localDateKey();
    const records = habitRecords.filter(record =>
        record.ownerUid === uid && record.date === key
    );
    const completedDaily = records.filter(record =>
        record.kind === "daily" && record.completed === true
    );
    const count = getDailyCount(uid, key);
    const dailyList = document.getElementById("historyDayHabits");

    document.getElementById("historySelectedDate").textContent =
        date.toLocaleDateString("es-ES", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric"
        });

    document.getElementById("historySelectedProgress").textContent =
        isFuture ? "Día futuro" : `${count} de ${getHabitsForDate(key).length} hábitos completados`;

    dailyList.innerHTML = "";

    getHabitsForDate(key).forEach(habit => {
        const record = records.find(item =>
            item.kind === "daily" && item.habit === habit
        );
        const isComplete = record?.completed === true;
        let extra = "";

        if (habit === "spiritual" && record?.checks) {
            const checks = SPIRITUAL_ITEMS.filter(item => record.checks[item] === true).length;
            extra = ` · ${checks}/4 prácticas`;
        }

        if ((habit === "reading" || habit === "typing" || habit === "deadHang" || habit === "deadHangAccumulated") && record) {
            const seconds = Number(record.elapsedSeconds) || 0;
            if (seconds > 0) extra = ` · ${Math.floor(seconds / 60)} min`;
        }

        const item = document.createElement("li");
        item.className = isComplete ? "history-done" : "history-pending";
        item.innerHTML = `<span>${HABIT_LABELS[habit]}${extra}</span><strong>${isComplete ? "✓" : "—"}</strong>`;
        dailyList.appendChild(item);
    });

    const training = records.filter(record =>
        record.kind === "training" && record.completed === true
    );
    const strength = training.filter(record => record.type === "strength").length;
    const cardio = training.filter(record => record.type === "cardio").length;

    document.getElementById("historyDayTraining").textContent =
        `Fuerza: ${strength} · Cardio: ${cardio}`;

    const monday = dateFromKey(getMonday(date));
    const weekKeys = Array.from({ length: 7 }, (_, index) => {
        const day = new Date(monday);
        day.setDate(day.getDate() + index);
        return localDateKey(day);
    });
    const weekEndKey = weekKeys[6] > localDateKey() ? localDateKey() : weekKeys[6];
    const validWeekKeys = weekKeys.filter(dayKey =>
        dayKey <= weekEndKey && dayKey >= APP_START_DATE
    );
    const weekCompleted = validWeekKeys.reduce((total, dayKey) =>
        total + getDailyCount(uid, dayKey), 0
    );
    const weekPossible = validWeekKeys.reduce(
        (total, dayKey) => total + getHabitsForDate(dayKey).length,
        0
    );
    const weekPercent = weekPossible
        ? Math.round(weekCompleted / weekPossible * 100)
        : 0;
    const weekTraining = habitRecords.filter(record =>
        record.ownerUid === uid &&
        record.kind === "training" &&
        weekKeys.includes(record.date) &&
        record.completed === true
    );

    document.getElementById("historyWeekPercent").textContent = `${weekPercent}%`;
    document.getElementById("historyWeekTraining").textContent =
        `Fuerza ${weekTraining.filter(record => record.type === "strength").length}/3 · Cardio ${weekTraining.filter(record => record.type === "cardio").length}/3`;
}

// ACTUALIZAR PANEL
function updateDashboard() {
    if (!currentUser) return;

    const today = localDateKey();

    const myToday = habitRecords.filter(record =>
        record.ownerUid === currentUser.uid &&
        record.date === today &&
        record.kind === "daily" &&
        record.completed === true
    );

    const completedCount = DAILY_HABITS.filter(habit =>
        myToday.some(record => record.habit === habit)
    ).length;

    const percent = Math.round(
        (completedCount / DAILY_HABITS.length) * 100
    );

    document.getElementById("dailyProgressText").textContent =
        `${completedCount} de ${DAILY_HABITS.length} hábitos`;

    document.getElementById("dailyProgressPercent").textContent =
        `${percent}%`;

    document.getElementById("dailyProgressBar").style.width =
        `${percent}%`;

    // ESTADOS DE HÁBITOS
    DAILY_HABITS.forEach(habit => {
        const card = document.querySelector(
            `.habit-card[data-habit="${habit}"]`
        );

        if (!card) return;

        const record = myToday.find(item => item.habit === habit);
        const completed = Boolean(record?.completed);

        card.classList.toggle("completed", completed);

        const button = card.querySelector("button");

        if (habit === "stretch" || habit === "skincare") {
            button.textContent = completed ? "Completado ✓" : "Completar";
        }

        if (habit === "spiritual") {
            const status = document.getElementById("spiritualStatus");

            // Buscar también registros incompletos
            const spiritualRecord = habitRecords.find(item =>
                item.ownerUid === currentUser.uid &&
                item.date === today &&
                item.kind === "daily" &&
                item.habit === "spiritual"
            );

            const checks = spiritualRecord?.checks || {};

            const checkedCount = SPIRITUAL_ITEMS.filter(
                item => checks[item] === true
            ).length;

            status.textContent = `${checkedCount} / 4`;

            SPIRITUAL_ITEMS.forEach(item => {
                const checkbox = document.querySelector(
                    `[data-spiritual="${item}"]`
                );

                if (checkbox) {
                    checkbox.checked = checks[item] === true;
                }
            });
        }
    });

    updateTimerUI();

    // PROGRESO DE ENTRENAMIENTO SEMANAL
    const monday = getMonday();

    const trainingThisWeek = habitRecords.filter(record =>
        record.ownerUid === currentUser.uid &&
        record.kind === "training" &&
        record.week === monday &&
        record.completed === true
    );

    const strength = trainingThisWeek.filter(
        record => record.type === "strength"
    ).length;

    const cardio = trainingThisWeek.filter(
        record => record.type === "cardio"
    ).length;

    document.getElementById("strengthCount").innerHTML =
        `${strength} <small>/ 3</small>`;

    document.getElementById("cardioCount").innerHTML =
        `${cardio} <small>/ 3</small>`;

    document.getElementById("strengthBar").style.width =
        `${Math.min(strength / 3 * 100, 100)}%`;

    document.getElementById("cardioBar").style.width =
        `${Math.min(cardio / 3 * 100, 100)}%`;

    // BOTONES DE ENTRENAMIENTO
    document.querySelectorAll("[data-training]").forEach(button => {
        const type = button.dataset.training;

        const registered = trainingThisWeek.some(record =>
            record.type === type && record.date === today
        );

        button.querySelector("small").textContent = registered
            ? "Sesión registrada ✓"
            : "Registrar sesión";
    });

    // PROGRESO DEL HERMANO
    const brotherUid = BROTHER_UIDS[currentUser.uid];

    const brotherToday = habitRecords.filter(record =>
        record.ownerUid === brotherUid &&
        record.date === today &&
        record.kind === "daily" &&
        record.completed === true
    );

    const brotherCount = DAILY_HABITS.filter(habit =>
        brotherToday.some(record => record.habit === habit)
    ).length;

    document.getElementById("brotherProgress").textContent =
        `${brotherCount} de ${DAILY_HABITS.length} hábitos completados hoy.`;

    renderHistory();
}

// CONTROLES DEL HISTORIAL
document.getElementById("historyPreviousMonth").addEventListener("click", () => {
    historyMonth = new Date(historyMonth.getFullYear(), historyMonth.getMonth() - 1, 1);
    selectedHistoryDate = dateKeyFromParts(
        historyMonth.getFullYear(),
        historyMonth.getMonth(),
        1
    );
    renderHistory();
});

document.getElementById("historyNextMonth").addEventListener("click", () => {
    const nextMonth = new Date(historyMonth.getFullYear(), historyMonth.getMonth() + 1, 1);
    const currentMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    if (nextMonth > currentMonth) return;

    historyMonth = nextMonth;
    selectedHistoryDate = dateKeyFromParts(
        historyMonth.getFullYear(),
        historyMonth.getMonth(),
        1
    );
    renderHistory();
});

document.querySelectorAll("[data-history-user]").forEach(button => {
    button.addEventListener("click", () => {
        historyUserMode = button.dataset.historyUser;
        renderHistory();
    });
});

document.getElementById("historyCalendar").addEventListener("click", event => {
    const dayButton = event.target.closest("[data-history-date]");
    if (!dayButton || dayButton.disabled) return;

    selectedHistoryDate = dayButton.dataset.historyDate;
    renderHistory();
});

// BOTONES DE HÁBITOS SENCILLOS
document.querySelectorAll(".toggle-button").forEach(button => {
    button.addEventListener("click", async () => {
        try {
            await toggleDailyHabit(button.dataset.action);
        } catch (error) {
            console.error(error);
            alert("No se pudo guardar el hábito.");
        }
    });
});

// ABRIR RUTINA ESPIRITUAL
document.querySelectorAll(".detail-button").forEach(button => {
    button.addEventListener("click", () => {
        document.getElementById("spiritualPanel")
            .classList.toggle("hidden");
    });
});

// CERRAR RUTINA
document.querySelectorAll("[data-close]").forEach(button => {
    button.addEventListener("click", () => {
        document.getElementById(button.dataset.close)
            .classList.add("hidden");
    });
});

// CASILLAS ESPIRITUALES
document.querySelectorAll("[data-spiritual]").forEach(checkbox => {
    checkbox.addEventListener("change", async () => {
        try {
            await saveSpiritualChecks();
        } catch (error) {
            console.error(error);
            alert("No se pudo guardar la rutina espiritual.");
        }
    });
});

// ENTRENAMIENTO
document.querySelectorAll("[data-training]").forEach(button => {
    button.addEventListener("click", async () => {
        try {
            await toggleTraining(button.dataset.training);
        } catch (error) {
            console.error(error);
            alert("No se pudo registrar el entrenamiento.");
        }
    });
});

// CONTROLES DE LOS TEMPORIZADORES
document.querySelectorAll(".timer-button").forEach(button => {
    button.addEventListener("click", async () => {
        await handleTimerButton(button.dataset.action);
    });
});

startTimerTicker();

// REGISTRO E INICIO DE SESIÓN
authForm.addEventListener("submit", async event => {
    event.preventDefault();

    if (isSubmitting) return;

    clearMessages();

    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const name = nameInput.value.trim();

    if (isRegistering && !name) {
        showMessage(errorMessage, "Introduce tu nombre.");
        return;
    }

    isSubmitting = true;
    creatingProfile = isRegistering;

    submitButton.disabled = true;
    submitButton.textContent = "Procesando...";

    try {
        let user;

        if (isRegistering) {
            const result = await createUserWithEmailAndPassword(
                auth,
                email,
                password
            );

            user = result.user;

            await updateProfile(user, { displayName: name });
        } else {
            const result = await signInWithEmailAndPassword(
                auth,
                email,
                password
            );

            user = result.user;
        }

        await verifyGroupAccess(user);

        const profile = await ensureUserProfile(
            user,
            isRegistering ? name : null
        );

        currentUser = user;
        showUser(profile);
        listenToHabits();

        authForm.reset();
        clearMessages();

    } catch (error) {
        console.error("ERROR DUAL:", error);

        if (auth.currentUser) {
            await signOut(auth);
        }

        currentUser = null;

        showMessage(errorMessage, friendlyError(error));

    } finally {
        creatingProfile = false;
        isSubmitting = false;

        submitButton.disabled = false;
        submitButton.textContent = isRegistering
            ? "Crear cuenta"
            : "Entrar";
    }
});

// OBSERVAR SESIÓN
onAuthStateChanged(auth, async user => {
    if (creatingProfile || isSubmitting) return;

    if (!user) {
        currentUser = null;
        habitRecords = [];
        deadHangTimer = { elapsedSeconds: 0, startedAtMs: null };

        if (unsubscribeHabits) {
            unsubscribeHabits();
            unsubscribeHabits = null;
        }

        authCard.classList.remove("hidden");
        userPanel.classList.add("hidden");
        logoutButton.classList.add("hidden");

        return;
    }

    try {
        await verifyGroupAccess(user);

        const profile = await ensureUserProfile(user);

        currentUser = user;
        showUser(profile);
        listenToHabits();

    } catch (error) {
        console.error("ERROR AL CARGAR DUAL:", error);

        currentUser = null;

        authCard.classList.remove("hidden");
        userPanel.classList.add("hidden");
        logoutButton.classList.add("hidden");

        showMessage(errorMessage, friendlyError(error));
        await signOut(auth);
    }
});

// CERRAR SESIÓN
logoutButton.addEventListener("click", async () => {
    try {
        await signOut(auth);
    } catch (error) {
        console.error("Error cerrando sesión:", error);
    }
});




// REGISTRO PWA
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./service-worker.js")
            .catch((error) => {
                console.error("Error registrando la PWA:", error);
            });
    });
}
