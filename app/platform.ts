// The app on an iPad or iPhone. Its window says it is a Mac, but a Mac has no touch screen.
export const ios =
  !!window.__TAURI__ &&
  (/iPad|iPhone/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
