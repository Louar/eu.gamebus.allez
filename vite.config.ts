import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export default defineConfig({
	plugins: [
		{
			name: 'workout-reference',
			resolveId(id) {
				if (id === 'virtual:workout-reference') return '\0workout-reference';
			},
			load(id) {
				if (id !== '\0workout-reference') return;
				const file = fileURLToPath(new URL('./Alez-Workout-Layouts.html', import.meta.url));
				this.addWatchFile(file);
				const html = readFileSync(file, 'utf8');
				function section(start: string, end: string) {
					const i = html.indexOf(start);
					const j = html.indexOf(end, i);
					if (i < 0 || j < 0) throw new Error(`Missing workout reference section: ${start}`);
					return html.slice(i, j);
				}
				// Only the visual primitives. Never ship the sample feed, lab or mock session.
				const fonts = section('@font-face', ':root{').replaceAll(
					'font-family:Inter',
					'font-family:AlezReference'
				);
				const css = section(':root{', '#lab{')
					.replace(/^.*--photo:.*$/m, '')
					.replace(':root', '.reference-stage')
					.replace('font-family:Inter', 'font-family:AlezReference')
					.replace('body{height:100vh;height:100dvh;overflow:hidden}', '');
				const rules =
					section('.player{', '/* Sheets and dialogs */') +
					section('.state-label{width:fit-content', 'dialog.inFrame') +
					section(
						'@container display (height <= 570px) and (width <= 740px)',
						'@media (max-width:600px) {'
					);
				return `export const styles = ${JSON.stringify(`${fonts}\n.workout-surface {${css}\n${rules}}`)};
					export ${section('const glyphs={', 'function icon(')}
					export ${section('function drawGuide(', 'let lastFrame=')}`;
			}
		},
		{
			name: 'offline-provider-inventory',
			resolveId(id) {
				if (id === 'virtual:offline-providers') return '\0offline-providers';
			},
			load(id) {
				if (id !== '\0offline-providers') return;
				// The service worker is built after the client. Read its exact hashed chunk names.
				const manifest = JSON.parse(
					readFileSync('.svelte-kit/output/client/.vite/manifest.json', 'utf8')
				) as Record<string, { name?: string; file: string }>;
				const providers = Object.fromEntries(
					['mediapipe', 'movenet'].map((model) => {
						const files = Object.values(manifest)
							.filter((entry) => entry.name === `pose-${model}`)
							.map((entry) => entry.file);
						if (!files.length) throw new Error(`Missing ${model} runtime chunk`);
						return [model, files];
					})
				);
				return `export default ${JSON.stringify(providers)}`;
			}
		},
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			paths: { base: (process.env.BASE_PATH ?? '') as '' | `/${string}`, relative: false },
			serviceWorker: { register: false },
			...(process.env.BUILD_VERSION ? { version: { name: process.env.BUILD_VERSION } } : {}),
			adapter: adapter({
				pages:
					process.env.BUILD_OUTPUT ??
					(process.env.VITE_REPLAY === 'true' ? 'build-replay' : 'build'),
				fallback: '404.html'
			})
		}),

		paraglideVitePlugin({
			strategy: ['cookie', 'preferredLanguage', 'baseLocale'],
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			emitTsDeclarations: true
		})
	],
	environments: {
		client: {
			build: {
				rolldownOptions: {
					output: {
						codeSplitting: {
							groups: [
								{
									name: 'pose-movenet',
									test: /node_modules\/@tensorflow\/|\/movenet-runtime\.ts$/
								},
								{ name: 'pose-mediapipe', test: /node_modules\/@mediapipe\// }
							]
						}
					}
				}
			}
		}
	}
});
