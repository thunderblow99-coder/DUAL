import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

// Configuración del proyecto DUAL
const firebaseConfig = {
    apiKey: "AIzaSyCZs_5mFcim8f_tu83QUjy3QqFSGHg_WKY",
    authDomain: "dual-5e716.firebaseapp.com",
    projectId: "dual-5e716",
    storageBucket: "dual-5e716.firebasestorage.app",
    messagingSenderId: "306937172313",
    appId: "1:306937172313:web:dfb698ea605e94d4babc48"
};

// Inicializar Firebase
const app = initializeApp(firebaseConfig);

// Servicios
export const auth = getAuth(app);
export const db = getFirestore(app);
export { app };
