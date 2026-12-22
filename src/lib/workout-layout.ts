export type Layout = 'mirror' | 'guide' | 'equal';

export const defaults = {
	phonePortrait: 'mirror',
	tabletPortrait: 'equal',
	phoneLandscape: 'guide',
	tabletLandscape: 'equal',
	desktop: 'mirror'
} as const;

export type Category = keyof typeof defaults;

export function categoryFor(width: number, height: number): Category | undefined {
	if (!(width > 0 && height > 0)) return;
	if (height >= width) return width < 630 ? 'phonePortrait' : 'tabletPortrait';
	if (width >= 1280) return 'desktop';
	return height <= 570 ? 'phoneLandscape' : 'tabletLandscape';
}
