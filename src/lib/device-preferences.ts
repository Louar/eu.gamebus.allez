import { storageKey } from './scenarios.ts';

export function readDeviceFlag(key: 'camera' | 'sound' | 'speech', fallback = true) {
	try {
		const value = localStorage.getItem(storageKey(`alez.${key}`));
		// Only absent keys inherit defaults. Preserve denials and fail closed
		// on malformed values rather than treating arbitrary strings as consent.
		return value === null ? fallback : value === '1';
	} catch {
		return key !== 'camera' && fallback;
	}
}

type Mode = 'system' | 'light' | 'dark';

export function rememberAppearance(value: Mode) {
	try {
		localStorage.setItem(storageKey('alez.appearance'), value);
		return true;
	} catch {
		return false;
	}
}

// ModeWatcher writes even inherited values on mount. Rebuild its disposable
// cache on each launch. Light and system were both historical defaults.
export function appearanceCache(fallback: Mode = 'system') {
	const key = storageKey('alez.mode-cache');
	try {
		const choice = localStorage.getItem(storageKey('alez.appearance'));
		const legacy = localStorage.getItem(storageKey('alez.mode'));
		const mode =
			choice === 'light' || choice === 'dark' || choice === 'system'
				? choice
				: legacy === 'dark'
					? legacy
					: fallback;
		if (localStorage.getItem(key) !== mode) localStorage.setItem(key, mode);
	} catch {
		/* The browser may not provide local storage. */
	}
	return key;
}
