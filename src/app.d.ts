import type { WorkoutIntent } from './lib/intent';

declare global {
	namespace App {
		interface PageState {
			intent?: WorkoutIntent;
		}
	}
}
