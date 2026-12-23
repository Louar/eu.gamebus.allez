import { defineConfig } from '@inlang/paraglide-js';

export default defineConfig({
	strategy: ['cookie', 'preferredLanguage', 'baseLocale'],
	// Workout helpers are also run directly by Node, without Vite's virtual modules.
	outputStructure: 'locale-modules',
	emitTsDeclarations: true
});
