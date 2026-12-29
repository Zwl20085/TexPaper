// Starts the app for a test. On Windows a killed app holds its folder for a moment longer, and a start in that moment ends at once, so there is a second try.
export async function launch(electron, options) {
  try { return await electron.launch(options); } catch (e) { console.log('     (a second start:', String(e.message).split('\n')[0].slice(0, 100) + ')'); await new Promise((ok) => setTimeout(ok, 3000)); return electron.launch(options); }
}
