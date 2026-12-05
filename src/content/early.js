(() => {
    try {
        const on = localStorage.getItem("pp:enabled") !== "0";
        const root = document.documentElement;
        // Light theme only: clear any stale dark-mode flags so they can
        // never half-apply anything.
        localStorage.removeItem("pp:dark");
        localStorage.removeItem("pp:darkauto");
        root.classList.remove("pp-dark");
        root.classList.toggle("pp-on", on);
        root.classList.toggle("pp-hide-secret", on && localStorage.getItem("pp:secret") !== "0");
        root.classList.toggle("pp-login", on && /^\/(Login(\/.*)?)?$/i.test(location.pathname));
    } catch {}
})();
