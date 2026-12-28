import * as m from '#lib/paraglide/messages.js';

export function duration(seconds: number) {
	if (seconds < 60) return m.home_seconds({ n: seconds });
	const minutes = m.hero_minutes({ n: Math.floor(seconds / 60) });
	return seconds % 60 ? `${minutes} ${m.home_seconds({ n: seconds % 60 })}` : minutes;
}

export function liveClock(seconds: number) {
	const n = Math.ceil(Math.max(0, seconds));
	return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}
