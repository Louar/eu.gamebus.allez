import * as m from '#lib/paraglide/messages.js';
import type { ExerciseId } from './motion';
import type { Session } from './workout';

type Cue =
	| 'countdown'
	| 'rep'
	| 'exercise-complete'
	| 'exercise-complete-excellent'
	| 'rest-countdown'
	| 'rest-complete'
	| 'workout-complete';

export function coachingVoice(locale: string) {
	try {
		if (typeof SpeechSynthesisUtterance === 'undefined' || typeof speechSynthesis === 'undefined')
			return;
		const language = locale.toLowerCase().split(/[-_]/)[0];
		return speechSynthesis
			.getVoices()
			.find((voice) => voice.lang.toLowerCase().split(/[-_]/)[0] === language);
	} catch {
		// Voice enumeration may be blocked by browser privacy settings.
		return undefined;
	}
}

export function workoutAudio(
	enabled: () => boolean,
	locale: () => string,
	name: (id: ExerciseId) => string,
	spoken: () => boolean = () => true
) {
	const clips = new Map<Cue, HTMLAudioElement>();
	let speech: SpeechSynthesisUtterance | undefined;
	let previous = '',
		resting = false,
		previewed = false;
	let lastSecond = Infinity,
		halfway = Infinity;

	function play(cue: Cue) {
		if (!enabled() || typeof Audio === 'undefined') return;
		const clip =
			clips.get(cue) ?? new Audio(new URL(`./assets/sounds/${cue}.wav`, import.meta.url).href);
		clips.set(cue, clip);
		clip.currentTime = 0;
		void clip.play().catch(() => {
			/* Playback may be blocked by the browser. */
		});
	}
	function silence() {
		try {
			// The browser may still have queued speech after a prompt callback or priming.
			if (typeof speechSynthesis !== 'undefined' && (speech || speechSynthesis.pending))
				speechSynthesis.cancel();
		} catch {
			/* Voice service unavailable. */
		}
		speech = undefined;
	}
	function say(text: string) {
		if (!enabled() || !spoken()) return;
		silence();
		const voice = coachingVoice(locale());
		if (!voice) return;
		try {
			const prompt = new SpeechSynthesisUtterance(text);
			prompt.voice = voice;
			prompt.lang = voice.lang;
			prompt.onend = prompt.onerror = () => {
				if (speech === prompt) speech = undefined;
			};
			speech = prompt;
			speechSynthesis.speak(prompt);
		} catch {
			speech = undefined;
		}
	}
	function countdown(remaining: number) {
		const second = Math.ceil(remaining);
		if (second > 0 && second <= 3 && second < lastSecond)
			play(resting ? 'rest-countdown' : 'countdown');
		lastSecond = second;
	}
	function update(session: Session, next: ExerciseId | null) {
		if (session.state !== 'exercise' && session.state !== 'rest') return;
		const { step, elapsed, current } = session;
		const limit = session.circuitRemaining ?? Infinity;
		const remaining = Math.min(
			limit,
			session.remaining ?? ('hold' in step ? step.hold - (current?.continuous ?? 0) : Infinity)
		);
		// Epochs also change on pause and camera interruptions, not just transitions.
		const key = `${session.round}:${session.stepIndex}:${session.state}:${'exercise' in step ? step.exercise : ''}`;
		if (key !== previous) {
			silence();
			if (resting) play('rest-complete');
			previous = key;
			resting = 'rest' in step;
			lastSecond = Infinity;
			halfway = !resting && remaining >= 20 ? elapsed + remaining / 2 : Infinity;
			previewed = false;
			if ('exercise' in step) {
				if (remaining >= 3) say(m.coach_start({ exercise: name(step.exercise) }, language()));
			} else if (remaining >= 3) {
				previewed = true;
				const prompt = remaining < 5 ? m.coach_next : m.coach_rest_next;
				say(next ? prompt({ exercise: name(next) }, language()) : m.coach_rest({}, language()));
			}
		}
		const five = lastSecond > 5 && remaining > 4 && remaining <= 5;
		countdown(remaining);
		const nearEnd = remaining <= 10 || ('reps' in step && step.reps - (current?.reps ?? 0) <= 2);
		const { steps, rest } = session.workout;
		const immediate = !rest && 'exercise' in (steps[session.stepIndex + 1] ?? steps[0]);
		if (
			!resting &&
			next &&
			!previewed &&
			immediate &&
			nearEnd &&
			remaining >= 3 &&
			(current?.elapsed ?? 0) >= 4
		) {
			previewed = true;
			say(m.coach_next({ exercise: name(next) }, language()));
		} else if (five && !speech && !resting && (current?.elapsed ?? 0) >= 4) {
			say(m.coach_five({}, language()));
		} else if (!nearEnd && elapsed >= halfway && !speech) {
			say(m.coach_halfway({}, language()));
		}
		if (elapsed >= halfway) halfway = Infinity;
	}
	function language() {
		return { locale: locale() === 'nl' ? 'nl' : 'en' } as const;
	}
	return {
		prepare(id: ExerciseId, seconds = 3) {
			lastSecond = Infinity;
			resting = false;
			const prompt = seconds === 10 ? m.coach_prepare_long : m.coach_prepare;
			say(prompt({ exercise: name(id) }, language()));
		},
		countdown,
		update,
		rep: () => play('rep'),
		complete: (quality: number | null) =>
			play(quality !== null && quality > 80 ? 'exercise-complete-excellent' : 'exercise-complete'),
		finish(partial: boolean, completed = true) {
			silence();
			if (completed) say(m.coach_done({}, language()));
			if (partial) play('workout-complete');
			else if (resting) play('rest-complete');
		},
		stop: () => {
			silence();
			for (const clip of clips.values()) clip.pause();
		}
	};
}
