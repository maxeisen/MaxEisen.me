// The folder the messages came out of, if a folder was dropped: what opens
// the photos in it. One for the page, as conversations open in the site's
// modal window, outside this app's own tree. blocked: the browser wasn't
// allowed to read something in it.

export const folder = $state({ open: null, blocked: false });
