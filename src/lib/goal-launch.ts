import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { page } from '$app/state';
import { get } from 'svelte/store';
import type { Goal } from './goals';
import { eligible, quickPreset, quickWorkout, type Group } from './minimal-workout';
import { updateLocked } from './offline';
import { encodeWorkout } from './workout';

// Only the current tab's Quick setup choices, never a workout or recording consent.
export const quickChoices = {
	include: [] as Group[],
	avoid: [] as Group[],
	rest: 10,
	model: 'mediapipe' as 'mediapipe' | 'movenet',
	sound: true
};

type Launch = { duration: number; exercises: number; adjusted: boolean; launch: () => void };

export function prepareLaunch(goal: Goal): Launch | null {
	const { include, avoid, rest } = quickChoices;
	const pool = eligible(include, avoid);
	const seconds = goal.minimumDuration ?? 0;
	const required = goal.minimumNrOfExercises ?? 0;
	const preset = quickPreset(seconds, required, rest);
	if (!pool.length || !preset) return null;
	const { count, rounds, duration, exercises, secondsPerRound } = preset;
	const workout = quickWorkout(count, rounds, rest, pool, secondsPerRound);
	const encoded = encodeWorkout(workout);
	const params = page.url.searchParams;
	const model = params.get('model') ?? quickChoices.model;
	const sound = params.has('sound') ? params.get('sound') !== '0' : quickChoices.sound;
	return {
		duration,
		exercises,
		adjusted: seconds !== duration || (required > 0 && required !== exercises),
		launch() {
			if (get(updateLocked)) return;
			void goto(
				resolve(
					`workouts/${encoded}/?model=${model === 'movenet' ? 'movenet' : 'mediapipe'}&sound=${sound ? '1' : '0'}`
				)
			);
		}
	};
}
