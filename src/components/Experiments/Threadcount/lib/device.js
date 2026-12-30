// What someone's on, which decides how they can get at their messages, and
// where those are kept.

export const MAC_PATH = "~/Library/Messages/chat.db";
export const MAC_LIBRARY = "~/Library";
export const MAC_CONTACTS = "~/Library/Application Support/AddressBook";
export const MAC_BACKUPS = "~/Library/Application Support/MobileSync/Backup";
/** iTunes from Apple's site, then Apple Devices or iTunes from the Microsoft Store. */
export const WINDOWS_BACKUPS = ["%APPDATA%\\Apple Computer\\MobileSync\\Backup", "%USERPROFILE%\\Apple\\MobileSync\\Backup"];
/** What a backup calls sms.db: the SHA-1 of its place on the phone. */
export const BACKUP_FILE = "3d0d7e5fb2ce288813306e4d4636395e047a3d28";
/** And its AddressBook.sqlitedb. */
export const BACKUP_CONTACTS = "31bb7ba8914766d4ba40d6dfb6113c8b614be442";

/** Safari opens Apple's own formats; most other browsers don't. */
export const isSafari = ({ userAgent }) => /Safari\//.test(userAgent) && !/Chrom|CriOS|FxiOS|Edg|Android/.test(userAgent);

/**
 * @param {{ userAgent: string, maxTouchPoints?: number }} nav
 * @returns {"phone" | "mac" | "other"} "phone" for tablets too
 */
export function deviceOf({ userAgent, maxTouchPoints = 0 }) {
	if (/iPhone|iPad|iPod|Android/.test(userAgent)) return "phone";
	// An iPad says it's a Mac, but no Mac has a touch screen.
	if (/Macintosh/.test(userAgent)) return maxTouchPoints > 1 ? "phone" : "mac";
	return "other";
}
