import { get, writable } from 'svelte/store';
import { recording } from './history';
import { workerRequest, type Model } from './offline';
import { storageKey } from './scenarios.ts';
import { readDeviceFlag } from './device-preferences.ts';

export const saving = writable(false, (set) => set(recording()));

const stored = {
	sound: readDeviceFlag('sound'),
	camera: readDeviceFlag('camera')
};
// Legacy cues-only devices have sound=1 and speech=0. Sound now controls both.
export const preferences = writable({ ...stored, speech: stored.sound });

export function setAudioMode(sound: boolean, campaign = false) {
	if (campaign) {
		// Embedded launches must not overwrite the user's own device settings.
		preferences.update((current) => ({ ...current, sound, speech: sound }));
		return true;
	}
	return remember('sound', sound);
}

// Links can override a choice for one launch without changing device preferences.
export function applyOverrides(params: Pick<URLSearchParams, 'has' | 'get'>) {
	const sound = params.has('sound') ? params.get('sound') !== '0' : stored.sound;
	preferences.set({
		speech: sound,
		sound,
		camera: stored.camera && params.get('camera') !== '0'
	});
	return get(preferences);
}

export function remember(key: keyof typeof stored, enabled: boolean) {
	stored[key] = enabled;
	preferences.update((current) =>
		key === 'sound'
			? { ...current, sound: enabled, speech: enabled }
			: { ...current, camera: enabled }
	);
	try {
		localStorage.setItem(storageKey(`alez.${key}`), enabled ? '1' : '0');
		return true;
	} catch {
		return false;
	}
}

let temporaryModel: Model | undefined;

export function rememberModel(model: Model) {
	try {
		localStorage.setItem(storageKey('alez.model'), model);
		temporaryModel = undefined;
		return true;
	} catch {
		temporaryModel = model;
		return false;
	}
}

export async function preferredModel(): Promise<Model> {
	let model: Model = 'mediapipe';
	try {
		const choice = temporaryModel ?? localStorage.getItem(storageKey('alez.model'));
		if (choice === 'mediapipe' || choice === 'movenet') model = choice;
	} catch {
		// Use the browser default when storage is unavailable.
	}
	if (!navigator.onLine && navigator.serviceWorker?.controller) {
		try {
			const { ready, available } = await workerRequest('STATUS', model);
			if (!ready && available.length) return available[0];
		} catch {
			// The player also offers a timer if the provider cannot start.
		}
	}
	return model;
}
