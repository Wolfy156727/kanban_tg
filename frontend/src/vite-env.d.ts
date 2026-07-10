/// <reference types="vite/client" />

// Telegram WebApp is injected by the Telegram client at runtime.
// Typed loosely (any) to match the existing call sites across the app.
interface Window {
  Telegram?: {
    WebApp?: any;
  };
}
