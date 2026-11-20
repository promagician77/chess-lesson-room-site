// Where the room server runs.
//  ''                          -> same site (when the Cloudflare Worker serves these pages)
//  'https://<name>.workers.dev' -> when these pages are on Vercel and the Worker is separate
window.CHESS_CONFIG = { server: '' };
