// /api/demo-setup applies schema or seed to whatever DATABASE_URL points
// at. The demo passcode alone is not enough of a gate for that. The route
// stays 404 unless OF_DEMO_SETUP is explicitly on. Never set that flag on
// the shared demo / production project.
export function isDemoSetupEnabled(env = process.env) {
  const v = String(env.OF_DEMO_SETUP ?? '').trim().toLowerCase();
  return v === 'on' || v === '1' || v === 'true';
}
