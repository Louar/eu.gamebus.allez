import { get, writable } from 'svelte/store';
import { recording } from './history';
import { workerRequest, type Model } from './offline';
import { storageKey } from './scenarios.ts';

type Choices = { sound: boolean; camera: boolean; speech: boolean };
export const saving = writable(false, (set) => set(recording()));

function read(key: keyof Choices) {
	try {
		const value = localStorage.getItem(storageKey(`alez.${key}`));
		return value !== '0';
	} catch {
		return true;
	}
}

const stored = { sound: read('sound'), camera: read('camera'), speech: read('speech') };
export const preferences = writable({ ...stored });

// Keep existing opt-outs and sound=0 links compatible with the three-mode control.
export function audioMode(sound: boolean, speech: boolean) {
	return !sound ? 'silent' : speech ? 'voice' : 'cues';
}

export function setAudioMode(mode: ReturnType<typeof audioMode>, campaign = false) {
	const sound = mode !== 'silent';
	const speech = mode === 'voice';
	if (campaign) {
		// Embedded launches must not overwrite the user's own device settings.
		preferences.update((current) => ({ ...current, sound, speech }));
		return true;
	}
	const saved = remember('speech', speech);
	return remember('sound', sound) && saved;
}

// Links can override a choice for one launch without changing device preferences.
export function applyOverrides(params: Pick<URLSearchParams, 'has' | 'get'>) {
	preferences.set({
		speech: stored.speech,
		sound: params.has('sound') ? params.get('sound') !== '0' : stored.sound,
		camera: params.has('camera') ? params.get('camera') !== '0' : stored.camera
	});
	return get(preferences);
}

export function remember(key: keyof Choices, enabled: boolean) {
	stored[key] = enabled;
	preferences.update((current) => ({ ...current, [key]: enabled }));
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
	let model: Model = typeof WebAssembly === 'undefined' ? 'movenet' : 'mediapipe';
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
