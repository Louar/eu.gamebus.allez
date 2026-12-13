// Manually counted complete cycles within the encoded window, not totals for the source video.
const holdWindow = (athlete, start, duration, seconds) => ({
	...(athlete === 'A'
		? {
				url: 'https://www.youtube.com/watch?v=sUR7EGNDOoc',
				format: '136',
				filter: 'fps=10,crop=ih:ih:(iw-ih)*0.35:0,scale=640:-2'
			}
		: {
				url: 'https://www.youtube.com/watch?v=_izLJ0giePc',
				format: '398',
				filter: 'fps=10,crop=ih:ih:(iw-ih)*0.72:0,scale=640:-2'
			}),
	start,
	duration,
	frames: duration * 10,
	expected: { 'squat-hold': { seconds, tolerance: seconds ? 0.1 : 0 } }
});

const independentJacks =
	'https://copilot-exercise-media.s3.us-east-2.amazonaws.com/1280_28crf2/bodyweight_jumping_jack.mp4';
export const filmedCases = {
	'sit-up-partial': {
		url: 'https://www.strengthlog.com/wp-content/uploads/2020/03/Crunch.gif',
		frames: 28,
		filter: 'fps=10,scale=640:-2',
		expected: { 'sit-up': 1 }
	},
	'dead-bug': {
		url: 'https://copilot-exercise-media.s3.us-east-2.amazonaws.com/1280_28crf2/bodyweight_dead_bug.mp4',
		duration: 13.8,
		frames: 138,
		filter: 'fps=10,scale=640:-2',
		expected: { 'dead-bug': 2, 'bicycle-crunch': 0 }
	},
	'dead-bug-end': {
		url: 'https://copilot-exercise-media.s3.us-east-2.amazonaws.com/1280_28crf2/bodyweight_dead_bug.mp4',
		start: 13.9,
		duration: 13.8,
		frames: 138,
		filter: 'fps=10,scale=640:-2',
		expected: { 'dead-bug': 2, 'bicycle-crunch': 0 }
	},
	'pogo-jump': {
		url: 'https://media.physitrack.com/exercises/195c936f-b5e9-4efd-a67f-d6f2485b1b20/en/video_720p.mp4',
		start: 38,
		duration: 3,
		frames: 30,
		filter: 'fps=10,scale=640:-2',
		expected: { 'pogo-jump': 5, 'squat-jump': 0 }
	},
	'squat-jump': {
		url: 'https://www.strengthlog.com/wp-content/uploads/2025/09/jump-squat.gif',
		frames: 26,
		filter: 'fps=10,scale=360:-2',
		expected: { 'squat-jump': 2, 'pogo-jump': 0 }
	},
	'squat-hold': holdWindow('A', 12, 5, 4.9),
	'squat-hold-shallow': holdWindow('A', 8.8, 1.5, 0),
	'squat-hold-second': holdWindow('B', 17, 3, 2.9),
	'squat-hold-standing': holdWindow('B', 2, 3, 0),
	'squat-hold-release': holdWindow('B', 21.3, 1.5, 0),
	'squat-hold-through-release': holdWindow('B', 17, 6, 3.9),
	'jumping-jack-frontal': {
		url: independentJacks,
		duration: 3.2,
		frames: 32,
		filter: 'fps=10,scale=640:-2',
		expected: { 'jumping-jack': 2, 'front-jack': 0 }
	},
	'jumping-jack-side': {
		url: independentJacks,
		start: 3.2,
		duration: 3.2,
		frames: 32,
		filter: 'fps=10,scale=640:-2',
		expected: { 'jumping-jack': 2, 'front-jack': 0 }
	},
	'jack-arms-only': {
		url: 'https://www.strengthlog.com/wp-content/uploads/2020/12/Dumbbell-Lateral-Raise.gif',
		duration: 3.5,
		frames: 35,
		filter: 'fps=10,scale=640:-2',
		expected: { 'jumping-jack': 0, 'front-jack': 0 }
	},
	'front-jack': {
		// Anatomical rendering, not footage of an athlete. One complete forward-arm cycle.
		url: 'https://lonero.app/media/exercises/400homeworkout/0425.mp4',
		frames: 30,
		filter: 'fps=10,scale=640:-2',
		expected: { 'front-jack': 1, 'jumping-jack': 0 }
	},
	'jumping-jack': {
		url: 'https://www.projectraoul.nl/research/fitness-videos/serve/_knIf9vF4k4.mp4',
		start: 282.7,
		duration: 3,
		frames: 30,
		filter: 'scale=640:-2,fps=10',
		expected: { 'jumping-jack': 3, 'front-jack': 0, 'squat-hold': { seconds: 0, tolerance: 0 } }
	},
	'heel-tap-long': {
		url: 'https://media.musclewiki.com/media/uploads/videos/branded/male-Bodyweight-alternating-heel-touch-front.mp4',
		filter: 'fps=10,scale=640:-2',
		frames: 126,
		expected: { 'heel-tap': 6, 'bicycle-crunch': 0 }
	},
	'heel-tap-holdout': {
		url: 'https://media.musclewiki.com/media/uploads/videos/branded/female-Bodyweight-alternating-heel-touch-front.mp4',
		filter: 'fps=10,scale=640:-2',
		frames: 110,
		expected: { 'heel-tap': 4, 'bicycle-crunch': 0 }
	},
	'bicycle-crunch-slow': {
		url: 'https://copilot-exercise-media.s3.us-east-2.amazonaws.com/1280_28crf2/bodyweight_slow_bicycle.mp4',
		duration: 6.8,
		filter: 'fps=10,scale=640:-2',
		frames: 68,
		expected: { 'bicycle-crunch': 2, 'heel-tap': 0 }
	},
	'heel-tap': {
		// Four alternating lateral reaches. The crop excludes the phone-video margins.
		url: 'https://videos.ctfassets.net/0k812o62ndtw/5B8mtqIIE9ZqyGkrG3UXvM/629f81a48264f38dcd2473654d0cef8a/2492_heel_tap_phone6d1078b32377ef8787274aa4f2f72666.mp4',
		filter: 'fps=10,crop=500:300:190:410,scale=640:-2',
		frames: 58,
		expected: { 'heel-tap': 2, 'bicycle-crunch': 0, 'sit-up': 0 }
	},
	'sit-up': {
		url: 'https://www.strengthlog.com/wp-content/uploads/2020/03/Sit-up.gif',
		frames: 41,
		filter: 'fps=10,scale=640:-2',
		expected: { 'sit-up': 1, 'bicycle-crunch': 0, 'heel-tap': 0 }
	},
	'bicycle-crunch': {
		url: 'https://www.strengthlog.com/wp-content/uploads/2025/06/bicycle.crunch-.gif',
		frames: 16,
		filter: 'fps=10,scale=640:-2',
		expected: { 'bicycle-crunch': 1, 'heel-tap': 0, 'sit-up': 0 }
	},
	'forward-lunge': {
		url: 'https://www.strengthlog.com/wp-content/uploads/2022/09/Bodyweight-Lunge-exercise.gif',
		frames: 37,
		filter: 'fps=10,scale=640:-2',
		expected: { 'forward-lunge': 1, 'reverse-lunge': 0 }
	},
	'reverse-lunge': {
		url: 'https://www.strengthlog.com/wp-content/uploads/2025/01/reverse-lunge.gif',
		frames: 62,
		filter: 'fps=10,scale=640:-2',
		expected: { 'reverse-lunge': 2, 'forward-lunge': 0 }
	},
	'push-up': {
		url: 'https://www.projectraoul.nl/research/fitness-videos/serve/_knIf9vF4k4.mp4',
		start: 101,
		frames: 30,
		duration: 3,
		filter: 'scale=640:-2,fps=10',
		expected: { 'push-up': 2, burpee: 0 }
	},
	'push-up-side': {
		url: 'https://www.strengthlog.com/wp-content/uploads/2020/02/Push-up.gif',
		filter: 'fps=10,scale=360:-2',
		frames: 23,
		expected: { 'push-up': 1, burpee: 0 }
	},
	burpee: {
		url: 'https://upload.wikimedia.org/wikipedia/commons/3/34/CrossFit_Burpee.webm',
		frames: 136,
		filter: 'fps=10,scale=640:-2',
		expected: { burpee: 3 }
	},
	'burpee-side': {
		url: 'https://media.musclewiki.com/media/uploads/videos/branded/female-bodyweight-burpee-side.mp4',
		filter: 'fps=10,crop=ih:ih:(iw-ih)*0.24:0,scale=640:-2',
		frames: 148,
		expected: { burpee: 3 }
	},
	'squat-thrust': {
		// Three plank step-outs/jump-backs to standing; no push-ups.
		url: 'https://upload.wikimedia.org/wikipedia/commons/3/39/Burpee.webm',
		frames: 121,
		filter: 'fps=10,scale=640:-2',
		expected: { burpee: 0, 'push-up': 0 }
	}
};
