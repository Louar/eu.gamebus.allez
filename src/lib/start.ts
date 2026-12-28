import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { get } from 'svelte/store';
import { preferences } from './preferences';
import { encodeWorkout, type Workout } from './workout';
import { exactWorkout } from './calendar';
import { getLocale } from './paraglide/runtime.js';
import { coachingVoice } from './workout-audio';
import type { WorkoutIntent } from './intent';
import { scheduledIntent, type Scheduled } from './planning';

export function startPlan(plan: Scheduled) {
	const { workout, timerOnly, preferences } = plan.routine;
	startWorkout(workout, plan.id, timerOnly || !preferences.camera, scheduledIntent(plan));
}

export function primeAudio() {
	if (!get(preferences).speech) return;
	const voice = coachingVoice(getLocale());
	if (!voice) return;
	try {
		const unlock = new SpeechSynthesisUtterance(' ');
		unlock.voice = voice;
		unlock.lang = voice.lang;
		unlock.volume = 0;
		window.speechSynthesis.speak(unlock);
	} catch {
		// Speech is optional; the visual countdown is always available.
	}
}

export function startWorkout(
	workout: Workout,
	planId?: string,
	timerOnly = false,
	intent?: WorkoutIntent
) {
	const { sound, camera } = get(preferences);
	if (sound) primeAudio();
	const url = new URL(location.href);
	url.searchParams.set('quick', '1');
	url.searchParams.delete('plan');
	if (planId) url.searchParams.set('plan', planId);
	for (const [key, value] of Object.entries({ sound, camera })) {
		if (url.searchParams.has(key)) url.searchParams.set(key, value ? '1' : '0');
	}
	if (timerOnly) url.searchParams.set('camera', '0');
	void goto(
		resolve(
			`workouts/${encodeWorkout(planId ? exactWorkout(workout) : workout)}/${url.search}${url.hash}`
		),
		{ state: { intent } }
	);
}
