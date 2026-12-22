declare module 'virtual:workout-reference' {
	export const styles: string;
	export const glyphs: Record<string, string>;
	export function drawGuide(name: string, phase: number, smaller: boolean): string;
}
