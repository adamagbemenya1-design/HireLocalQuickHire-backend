// ========================================
//  KEEP-ALIVE PING
// ========================================
// A free Render web service sleeps after 15 minutes without a request, and
// the next visitor waits about 50 seconds. This pings our own health endpoint
// on a timer, so the process stays warm while it is awake.
//
// It cannot wake a service that already slept: nothing runs inside a sleeping
// container. For that, an outside ping is needed - the GitHub Actions
// workflow in .github/workflows/keep-alive.yml (or cron-job.org) calls
// /api/health every 10 minutes.
//
// Set KEEP_ALIVE_URL to the public health URL to switch it on:
//   KEEP_ALIVE_URL=https://your-api.onrender.com/api/health

const startKeepAlive = () => {
    const url = process.env.KEEP_ALIVE_URL;
    if (!url) return;

    const seconds = Math.max(60, Number(process.env.KEEP_ALIVE_SECONDS) || 600);

    const ping = async () => {
        try {
            const started = Date.now();
            const res = await fetch(url, { method: 'GET' });
            console.log(`[keep-alive] ${res.status} in ${Date.now() - started}ms`);
        } catch (error) {
            console.error('[keep-alive] ping failed:', error.message);
        }
    };

    // A short delay lets the server finish starting before the first ping.
    const first = setTimeout(ping, 30000);
    if (first.unref) first.unref();

    const timer = setInterval(ping, seconds * 1000);
    if (timer.unref) timer.unref();

    console.log(`[keep-alive] pinging ${url} every ${seconds}s`);
};

module.exports = { startKeepAlive };
