import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { get } from 'svelte/store';
import { preferences } from './preferences';
import { encodeWorkout, type Workout } from './workout';

export function primeAudio() {
	if (!get(preferences).speech) return;
	try {
		const unlock = new SpeechSynthesisUtterance(' ');
		unlock.volume = 0;
		window.speechSynthesis.speak(unlock);
	} catch {
		// Speech is optional; the visual countdown is always available.
	}
}

export function startWorkout(workout: Workout) {
	const { sound, camera } = get(preferences);
	if (sound) primeAudio();
	const url = new URL(location.href);
	url.searchParams.set('quick', '1');
	for (const [key, value] of Object.entries({ sound, camera })) {
		if (url.searchParams.has(key)) url.searchParams.set(key, value ? '1' : '0');
	}
	void goto(resolve(`workouts/${encodeWorkout(workout)}/${url.search}${url.hash}`));
}
