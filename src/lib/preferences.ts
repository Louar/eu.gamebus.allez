import { get, writable } from 'svelte/store';
import { recording } from './history';
import { workerRequest, type Model } from './offline';

type Choices = { sound: boolean; camera: boolean };
export const saving = writable(false, (set) => set(recording()));
export const storageError = writable(false);

function read(key: keyof Choices) {
	try {
		return localStorage.getItem(`alez.${key}`) !== '0';
	} catch {
		return true;
	}
}

const stored = { sound: read('sound'), camera: read('camera') };
export const preferences = writable({ ...stored });

// Links can override a choice for one launch without changing device preferences.
export function applyOverrides(params: Pick<URLSearchParams, 'has' | 'get'>) {
	preferences.set({
		sound: params.has('sound') ? params.get('sound') !== '0' : stored.sound,
		camera: params.has('camera') ? params.get('camera') !== '0' : stored.camera
	});
	return get(preferences);
}

export function remember(key: keyof Choices, enabled: boolean) {
	stored[key] = enabled;
	preferences.update((current) => ({ ...current, [key]: enabled }));
	try {
		localStorage.setItem(`alez.${key}`, enabled ? '1' : '0');
	} catch {
		storageError.set(true);
	}
}

export async function preferredModel(): Promise<Model> {
	const model = typeof WebAssembly === 'undefined' ? 'movenet' : 'mediapipe';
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
