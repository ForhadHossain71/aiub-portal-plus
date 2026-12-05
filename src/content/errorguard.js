/* Portal Plus — server error auto-recovery.
 *
 * The portal sometimes answers with an ASP.NET error page instead of the
 * page you asked for — most often "Server Error in '/' Application" with
 * an anti-forgery token complaint after signing in (the form token was
 * issued for the anonymous session, then the request lands as the
 * signed-in user).
 *
 * Recovery, in order (verified live: a refresh alone does not always
 * clear this error at the root URL, but leaving the error page with a
 * fresh navigation does):
 *   1. refresh the page once;
 *   2. if the error is still there, navigate fresh to the portal root —
 *      the portal then redirects to the dashboard (signed in) or the
 *      login page, and auto-login takes it from there;
 *   3. if it STILL fails, stop — never loop.
 *
 * Both steps together may happen at most once per 2 minutes
 * (sessionStorage), and detection needs BOTH the "Server Error in '/'
 * Application" banner AND an ASP.NET error signature, so normal portal
 * pages never match.
 */
(() => {
    "use strict";

    try {
        const text = (document.body?.innerText || "").slice(0, 4000);
        const isServerError =
            /Server Error in '\/' Application/.test(text) &&
            /(HttpAntiForgeryException|anti-forgery token|Unhandled exception|Stack Trace:)/i.test(text);
        if (!isServerError) return;

        const KEY = "pp:errorRecovery";
        const WINDOW_MS = 120000;
        const now = Date.now();
        let st = {};
        try { st = JSON.parse(sessionStorage.getItem(KEY) || "{}"); } catch {}
        if (!st.r || now - st.r > WINDOW_MS) st.r = 0;
        if (!st.n || now - st.n > WINDOW_MS) st.n = 0;

        if (!st.r) {
            st.r = now;
            try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch {}
            location.reload();
        } else if (!st.n) {
            st.n = now;
            try { sessionStorage.setItem(KEY, JSON.stringify(st)); } catch {}
            location.href = "https://portal.aiub.edu/";
        }
        /* Both steps already tried inside the window: leave the page
           alone — an error that survives both needs a human, not a loop. */
    } catch {
        /* An error page is the worst place to throw — stay silent. */
    }
})();
