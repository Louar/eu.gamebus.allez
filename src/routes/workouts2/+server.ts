import prototype from '../../../Alez-Workout-Layouts.html?raw';

export const prerender = true;
export const trailingSlash = 'always';

// Serve the standalone document, including its embedded assets, outside the app shell.
const player = prototype
	.replace(/<nav id="tools"[\s\S]*?<\/nav>/, '')
	.replace(/<button class="brand"[^]*?<\/button>/, '<span class="brand">${icon(\'logo\')}</span>')
	.replace(",tools=$('#tools')", '')
	.replace(/function toolUpdate\(\)[\s\S]*?function dimensions/, 'function dimensions')
	.replace(
		/tools\.hidden=hidden;[\s\S]*?stage\.className=.*;/,
		"stage.className='native no-tools';"
	)
	.replaceAll('toolUpdate();', '')
	.replace(/if\(type==='devices'\)[\s\S]*?if\(type==='mirrorMenu'\)/, "if(type==='mirrorMenu')")
	.replace("'lab','devices','states','info'", "'info'")
	.replace(/case 'inspect':[\s\S]*?case 'sound':/, "case 'sound':")
	.replace(/else if\(key==='p'\)[\s\S]*?else if\(key==='escape'\).*?\n/, '')
	.replace("pick('simulate','eye','Simulate tracking loss'),", '')
	.replace("+quiet('example','Return to sample workout')", '')
	.replace("case 'example':setScene('exercise');", "case 'example':restart();")
	.replace("setScene('exercise');requestAnimationFrame", "setScene('ready');requestAnimationFrame");

export function GET() {
	return new Response(player, { headers: { 'content-type': 'text/html; charset=utf-8' } });
}
