// Website settings. Not secret (the client ID is public in any Google sign-in page by design).
window.AKN_CONFIG = {
  // router-backend on Render + the all-know-note prefix. No trailing slash.
  apiBase: "https://router-backend-3hl2.onrender.com/all-know-note",
  // Google Cloud project all-know-note, OAuth client "all-know-note-web" (same as
  // ALL_KNOW_NOTE__GOOGLE_CLIENT_ID). Empty: no sign-in button, and Google's script is not loaded.
  googleClientId: "258026525128-begt7a128rupobo0q3k7ujr7qperqi8i.apps.googleusercontent.com",
  // Google Play address if the app is ever listed; empty shows 「目前尚未在 Google Play 上架」.
  playUrl: "",
  // The home page's download button links to the APK on the all-know-note-app GitHub Release.
  // For a new version: create Release v<version> with all-know-note-<version>.apk attached, then set
  // this. Empty hides the button and shows 「準備中」.
  apkVersion: "0.1.1",
};
