<!--
    /experiments/threadcount — iMessage stats from the Messages database on a
    Mac (chat.db), read in the browser. This is the page around it, with the
    site's modal window; the thing itself is ThreadcountApp.
-->
<script>
    import SiteNav from "../../../lib/ui/SiteNav.svelte";
    import ModalProvider from "../../../lib/ui/ModalProvider.svelte";
    import ThreadcountApp from "./ThreadcountApp.svelte";
</script>

<svelte:head>
    <title>threadcount — Experiments — Max Eisen</title>
    <meta name="description" content="Your iMessage history in numbers, read from the Messages database on your Mac. Nothing is uploaded." />
    <meta name="robots" content="noindex" />
</svelte:head>

<SiteNav />
<ModalProvider>
    <ThreadcountApp />
</ModalProvider>
