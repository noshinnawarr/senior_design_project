// Shared API client for the v2 platform service (:5002) plus the frozen
// classifier's base URL (:5000). Token lives in localStorage and is attached
// to every platform request as a Bearer header.

import axios from "axios";

export const PLATFORM_URL = "http://127.0.0.1:5002";
export const CLASSIFIER_URL = "http://127.0.0.1:5000";

export const api = axios.create({ baseURL: PLATFORM_URL });

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem("ms_token");
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

export function setAuth(token, user) {
  localStorage.setItem("ms_token", token);
  localStorage.setItem("ms_user", JSON.stringify(user));
}

export function clearAuth() {
  localStorage.removeItem("ms_token");
  localStorage.removeItem("ms_user");
}

export function isLoggedIn() {
  return !!localStorage.getItem("ms_token");
}

export function currentUser() {
  try {
    return JSON.parse(localStorage.getItem("ms_user")) || null;
  } catch {
    return null;
  }
}

// Video files are served by the platform service; the feed API returns a
// relative url ("/api/videos/<id>/file").
export function videoSrc(video) {
  return `${PLATFORM_URL}${video.url}`;
}
