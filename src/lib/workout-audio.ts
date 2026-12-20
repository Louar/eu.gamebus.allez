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

const encouragement = {
	en: ['Keep going!', 'You’ve got this!', 'Nice work!', 'Stay strong!'],
	nl: ['Ga zo door!', 'Je kunt het!', 'Goed bezig!', 'Hou vol!']
};

export function workoutAudio(
	enabled: () => boolean,
	locale: () => string,
	name: (id: ExerciseId) => string
) {
	const clips = new Map<Cue, HTMLAudioElement>();
	let speech: SpeechSynthesisUtterance | undefined;
	let previous = '',
		resting = false,
		previewed = false;
	let lastSecond = Infinity,
		encourageAt = Infinity;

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
		if (speech) speechSynthesis.cancel();
		speech = undefined;
	}
	function say(text: string) {
		if (
			!enabled() ||
			typeof speechSynthesis === 'undefined' ||
			typeof SpeechSynthesisUtterance === 'undefined'
		)
			return;
		silence();
		const prompt = new SpeechSynthesisUtterance(text);
		prompt.lang = locale() === 'nl' ? 'nl-NL' : 'en-US';
		prompt.onend = prompt.onerror = () => {
			if (speech === prompt) speech = undefined;
		};
		speech = prompt;
		speechSynthesis.speak(prompt);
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
		// Epochs also change on pause and camera interruptions, not just transitions.
		const key = `${session.round}:${session.stepIndex}:${session.state}:${'exercise' in step ? step.exercise : ''}`;
		if (key !== previous) {
			silence();
			if (resting) play('rest-complete');
			previous = key;
			resting = 'rest' in step;
			lastSecond = Infinity;
			encourageAt = elapsed + 8 + Math.random() * 10;
			if ('exercise' in step) {
				previewed = false;
				say(`${locale() === 'nl' ? 'We doen nu' : 'Let’s do'}: ${name(step.exercise)}`);
			}
		}
		const limit = session.circuitRemaining ?? Infinity;
		const remaining =
			session.remaining ?? ('hold' in step ? step.hold - (current?.continuous ?? 0) : Infinity);
		countdown(Math.min(limit, remaining));
		const nearEnd = remaining <= 6 || ('reps' in step && step.reps - (current?.reps ?? 0) <= 2);
		const { steps, rest } = session.workout;
		const immediate = !rest && 'exercise' in (steps[session.stepIndex + 1] ?? steps[0]);
		if (next && !previewed && (resting || (immediate && nearEnd && (current?.elapsed ?? 0) >= 3))) {
			previewed = true;
			say(`${locale() === 'nl' ? 'Hierna' : 'Next up'}: ${name(next)}`);
		} else if (!resting && !nearEnd && limit > 6 && elapsed >= encourageAt && !speech) {
			const phrases = encouragement[locale() === 'nl' ? 'nl' : 'en'];
			say(phrases[Math.floor(Math.random() * phrases.length)]);
			encourageAt = elapsed + 12 + Math.random() * 12;
		}
	}
	return {
		prepare(id: ExerciseId) {
			lastSecond = Infinity;
			resting = false;
			say(`${locale() === 'nl' ? 'Maak je klaar voor' : 'Get ready for'}: ${name(id)}`);
		},
		countdown,
		update,
		rep: () => play('rep'),
		complete: (quality: number | null) =>
			play(quality !== null && quality > 80 ? 'exercise-complete-excellent' : 'exercise-complete'),
		finish(partial: boolean) {
			silence();
			if (partial) play('workout-complete');
			else if (resting) play('rest-complete');
		},
		stop: () => {
			silence();
			for (const clip of clips.values()) clip.pause();
		}
	};
}
