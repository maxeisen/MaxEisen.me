<!--
    App shell / router. Each route in ROUTES lazy-loads its component as a
    separate Vite chunk; "/" renders Home. Unknown paths redirect to the
    standalone /404.html page (see netlify.toml allowlist + redirect below).

    Navigation is client-side: same-origin links to the homepage or a known
    route are intercepted and handled with pushState + a component swap, so
    there's no full document reload (no re-downloading the shell + bundle,
    no white flash). Anything not client-navigable — the stateful /bach
    route, hash/anchor links, external links,
    modified clicks, downloads — falls through to a normal browser load.

    Loading state: while a known route's chunk downloads we show a minimal
    spinner (after a 150ms delay so cached/fast loads show nothing) — never
    the homepage, which is what previously flashed as a half-mounted page.

    Route chunks are prefetched on hover/focus/touch so the chunk is usually
    cached before the click — most client-side navigations are instant.
-->
<script>
    import { onMount } from 'svelte';
    import { cubicOut } from 'svelte/easing';
    import Home from './components/Home/Home.svelte';
    import Spinner from './lib/ui/Spinner.svelte';

    // threadcount's old address. netlify.toml redirects it too; this is
    // for servers without its rules (vite, in development and tests).
    if (typeof window !== 'undefined' && window.location.pathname === '/experiments/threadcount') {
        window.history.replaceState(null, '', `/threadcount${window.location.search}${window.location.hash}`);
    }

    let pathname = $state(typeof window !== 'undefined' ? window.location.pathname : '');

    const ROUTES = {
        '/gallery':       () => import('./routes/Gallery.svelte'),
        '/gallery/ride':  () => import('./routes/GalleryRide.svelte'),
        '/gallery/run':   () => import('./routes/GalleryRun.svelte'),
        '/gallery/wedding': () => import('./routes/GalleryWedding.svelte'),
        '/dashboard':     () => import('./routes/Dashboard.svelte'),
        '/running':       () => import('./routes/Running.svelte'),
        '/cycling':       () => import('./routes/Cycling.svelte'),
        '/bach':          () => import('./routes/Bach.svelte'),
        '/resume':        () => import('./routes/Resume.svelte'),
        '/blog':          () => import('./routes/Blog.svelte'),
        '/blog/:slug':    () => import('./routes/BlogPost.svelte'),
        '/experiments':   () => import('./routes/Experiments.svelte'),
        '/experiments/xrayder': () => import('./routes/Xrayder.svelte'),
        '/experiments/lipray':  () => import('./routes/Lipray.svelte'),
        '/threadcount':  () => import('./routes/Threadcount.svelte'),
    };

    // Paths with a variable part, mapped to their ROUTES key. A post with
    // that slug may not exist; BlogPost sends those to the 404 page itself.
    const PATTERNS = [
        [/^\/blog\/[a-z0-9-]+\/?$/, '/blog/:slug'],
    ];

    /** The ROUTES key for a path, or null if it isn't a route. */
    function routeKey(path) {
        if (path in ROUTES) return path;
        return PATTERNS.find(([re]) => re.test(path))?.[1] ?? null;
    }

    // Routes that exist in ROUTES (so they lazy-load + show the loader) but
    // are deliberately NOT client-side-navigated via link clicks: /bach
    // reads window.location at component init and is stateful, so a clean
    // full load is safer than an in-place mount. /experiments/xrayder and
    // /experiments/lipray need the camera, which netlify.toml allows only on
    // those paths, and a
    // document keeps the Permissions-Policy of the URL it was loaded at.
    const NO_CLIENT_NAV = new Set(['/bach', '/experiments/xrayder', '/experiments/lipray']);

    const isRoute = $derived(routeKey(pathname) !== null);
    const isHome = $derived(pathname === '/');

    // Unknown paths (e.g. /gallery/nasdjhba) used to fall through to Home,
    // which half-loaded off-nest URLs. Full navigation to the static 404
    // page — also covers vite preview / popstate when netlify.toml isn't
    // in play.
    $effect(() => {
        if (typeof window === 'undefined') return;
        if (pathname !== '/' && !routeKey(pathname)) {
            window.location.replace('/404.html');
        }
    });

    // === page transitions ==============================================
    // Pure opacity cross-fade — no transform, so it's safe across both
    // normal-flow pages and the fixed full-viewport routes (dashboard,
    // toronto) without any special-casing. Svelte's mount() defaults to
    // intro:false, so this plays on client-side navigation but NOT on the
    // initial page load (no first-paint delay).
    const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function pageIn() {
        return { duration: prefersReduced ? 100 : 200, easing: cubicOut, css: (t) => `opacity: ${t}` };
    }
    function pageOut() {
        return { duration: prefersReduced ? 60 : 150, css: (t) => `opacity: ${t}` };
    }

    // The last loaded route component, with the ROUTES key it belongs to.
    // It's only shown on that route: otherwise the previous page's component
    // would mount at the new URL for a moment while the next chunk loads.
    // Moving between two posts keeps the same key, so that stays instant.
    let loaded = $state({ key: null, component: null });
    const RouteComponent = $derived(loaded.key === routeKey(pathname) ? loaded.component : null);
    $effect(() => {
        const key = routeKey(pathname);
        const loader = ROUTES[key];
        if (!loader) return;
        const requestedPath = pathname;
        loader().then((mod) => {
            // Race guard: only commit if the URL still matches when the
            // chunk resolves (a fast back/forward could have moved on).
            if (window.location.pathname === requestedPath) {
                loaded = { key, component: mod.default };
            }
        }).catch((err) => {
            console.error('Failed to load route', pathname, err);
        });
    });

    // Delay the spinner so a cached/fast chunk load shows nothing (no
    // spinner flash); only a genuinely slow load reveals it.
    let showSpinner = $state(false);
    $effect(() => {
        if (isRoute && !RouteComponent) {
            showSpinner = false;
            const t = setTimeout(() => { showSpinner = true; }, 150);
            return () => clearTimeout(t);
        }
        showSpinner = false;
    });

    // === client-side navigation =========================================

    function navigate(href) {
        const url = new URL(href, window.location.origin);
        if (url.pathname === window.location.pathname && url.search === window.location.search && !url.hash) {
            return; // already here, nothing to do
        }
        window.history.pushState({}, '', url.href);
        pathname = url.pathname;
        if (url.hash) {
            // Let the destination render, then jump to the anchor.
            requestAnimationFrame(() => {
                const el = document.getElementById(decodeURIComponent(url.hash.slice(1)));
                if (el) el.scrollIntoView();
                else window.scrollTo(0, 0);
            });
        } else {
            window.scrollTo(0, 0);
        }
    }

    function onDocumentClick(e) {
        // Bail on anything that isn't a plain primary-button click.
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const a = e.target.closest?.('a[href]');
        if (!a) return;
        if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return;
        if ((a.getAttribute('rel') || '').split(/\s+/).includes('external')) return;

        let url;
        try { url = new URL(a.href, window.location.origin); } catch { return; }
        if (url.origin !== window.location.origin) return;

        // Same page (anchor links like #section, the "/#" home logo,
        // query-only changes) → leave entirely to the browser.
        if (url.pathname === window.location.pathname) return;

        // Only the homepage + known SPA routes are client-navigable. Excluded
        // routes (/bach) full-load normally.
        const navigable =
            (url.pathname === '/' || routeKey(url.pathname)) && !NO_CLIENT_NAV.has(url.pathname);
        if (!navigable) return;

        e.preventDefault();
        navigate(url.href);
    }

    // === route chunk prefetch on intent =================================
    // import() is deduped by the browser, so the later load() in the route
    // $effect resolves instantly. Warms the HTTP + SW cache.
    const prefetched = new Set();
    function onLinkIntent(e) {
        const a = e.target.closest?.('a[href]');
        if (!a) return;
        let url;
        try { url = new URL(a.href, window.location.origin); } catch { return; }
        if (url.origin !== window.location.origin) return;
        const key = routeKey(url.pathname);
        if (!key || prefetched.has(key)) return;
        const loader = ROUTES[key];
        if (!loader) return;
        prefetched.add(key);
        loader();
    }

    onMount(() => {
        window.addEventListener('popstate', () => { pathname = window.location.pathname; });
        document.addEventListener('click', onDocumentClick);
        document.addEventListener('pointerover', onLinkIntent);
        document.addEventListener('focusin', onLinkIntent);
        document.addEventListener('touchstart', onLinkIntent, { passive: true });
        return () => {
            document.removeEventListener('click', onDocumentClick);
            document.removeEventListener('pointerover', onLinkIntent);
            document.removeEventListener('focusin', onLinkIntent);
            document.removeEventListener('touchstart', onLinkIntent);
        };
    });

    // Fire a GA page_view on every in-SPA navigation. The initial pageview
    // for the document is already sent by the gtag('config', …) call in
    // index.html, so we skip the first $effect run; only subsequent
    // pathname changes (link nav + back/forward) need the explicit event.
    // Defers via a microtask so document.title can update from the route's
    // <svelte:head> before we send.
    let pageViewFired = false;
    $effect(() => {
        pathname; // track changes
        if (!pageViewFired) { pageViewFired = true; return; }
        if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;
        queueMicrotask(() => {
            window.gtag('event', 'page_view', {
                page_path: pathname,
                page_location: window.location.href,
                page_title: document.title,
            });
        });
    });
</script>

<!--
    Each navigation re-keys this block, so the leaving page plays `out` and
    the entering page plays `in`. The grid-stack overlaps them in one cell
    so they cross-fade without a layout/scroll jump.
-->
<div class="page-stack">
    {#key pathname}
        <div class="page" in:pageIn out:pageOut>
            {#if isRoute}
                {#if RouteComponent}
                    <RouteComponent />
                {:else if showSpinner}
                    <div class="route-loading" role="status" aria-label="Loading" aria-busy="true">
                        <Spinner size={24} stroke={2} />
                    </div>
                {/if}
            {:else if isHome}
                <Home />
            {/if}
        </div>
    {/key}
</div>

<style>
    /* Overlap the leaving + entering pages in a single grid cell so the
       cross-fade has no layout shift / scroll jump. Fixed-layout routes
       escape the grid (position:fixed) and overlap the viewport directly;
       normal-flow pages share the cell. */
    .page-stack { display: grid; }
    .page-stack > .page {
        grid-area: 1 / 1;
        min-width: 0;
    }

    /* Neutral full-viewport loading state on the site's base background —
       deliberately content-free so there's nothing to "half-load". */
    .route-loading {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--bg);
        z-index: 1;
    }
</style>
