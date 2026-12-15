import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyCqP-Dap93ppVWhvHChwcWHYgZrwoRoNPU",
  authDomain: "kish-2027-lunch.firebaseapp.com",
  databaseURL: "https://kish-2027-lunch-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "kish-2027-lunch",
  storageBucket: "kish-2027-lunch.firebasestorage.app",
  messagingSenderId: "709005251191",
  appId: "1:709005251191:web:a2ff0a67d2e504651d6c72",
  measurementId: "G-E0XGFSMPFV"
};

const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
