# Embedding Allez in GameBus

Use the Allez root URL as an external page or embedded task. Allow the Allez origin to submit `executeHomeWorkout` and, for a task, associate that template with the task. Cross-origin camera practice requires HTTPS, an iframe with `allow="camera"`, and a parent Permissions Policy that permits that delegation. Allez cannot grant itself camera access.

## Configure a task

Use `/workouts/` as the embedded task URL to open the workout preview without visiting the planner. Allez waits for `TASK` before offering camera access; `INPUT_COLLECTIONS` alone does not unlock this route. A null or missing workout definition uses the fallback settings below. An invalid definition shows an error rather than starting a default workout. Keep using the root URL for embedded pages that send only collections. Outside an iframe, `/workouts/` still opens a random circuit immediately, and encoded workout links do not require a task.

After `IFRAME_READY`, an embedded task can supply the circuit directly in `TASK.data.configuration.workoutDefinition`. No input collection is required. For example, this task selects three distinct exercises once and repeats that circuit twice:

```json
{
	"type": "TASK",
	"data": {
		"configuration": { "workoutDefinition": { "steps": 3, "rounds": 2, "rest": 5 } }
	}
}
```

For an explicit circuit, use an array instead of a step count, for example `{ "v": 1, "steps": [{ "exercise": "squat", "reps": 8 }], "repeat": { "rounds": 2 } }`. Explicit circuits specify their target under `repeat`; random recipes use top-level `rounds`. See the [workoutDefinition JSON Schema](workoutDefinition.schema.json) for all variants and limits.

## Configure a page or supply fallback settings

Pages do not receive `TASK`. For a page, or a task whose configuration or workout definition is missing or null, Allez uses the `settings` item in the `allez` input collection, then falls back to the URL and built-in defaults. When a task supplies a definition, it overrides the entire collection or URL circuit regardless of message order. Collection settings can still supply `model` and `sound`. Example `INPUT_COLLECTIONS` message:

```json
{
	"type": "INPUT_COLLECTIONS",
	"data": {
		"allez": {
			"settings": { "steps": 3, "rounds": 2, "rest": 5, "model": "movenet", "sound": false }
		}
	}
}
```

The planner, URL links and GameBus use the same defaults: **3 exercise steps, 1 round, and 15 seconds of automatic rest**. Each omitted recipe field defaults independently; for example, `{ "rounds": 2 }` selects three distinct exercises and uses 15 seconds of rest. Set `rest` to `0` to disable automatic rest. An explicit step list is never padded or truncated, and a time-based repeat is preserved.

A random recipe accepts `steps` from 1 to 25 and a positive integer `rounds`. Selections are distinct until the exercise catalog is exhausted. Longer circuits reuse exercises, but never in consecutive positions, including across rounds. Each round repeats the same circuit. Alternatively, set `workout` to an explicit v1 Allez workout, an encoded workout string, or a random recipe. The same compact recipe can be base64url-encoded in a workout link. `rounds` and `rest` can also override an existing circuit without replacing its exercises. `model` accepts `mediapipe` or `movenet`; `sound` is a boolean. Host settings take precedence over the link. The planner passes the selected exercises, not the recipe, into practice.

Selecting **Start workout** records the start time locally. Only finishing the workout sends a `SILENT_ACTIVITY` create, with the original start time, final active duration, completion flag and completed exercises. Stopping early reports an incomplete workout and omits the unfinished exercise. Rest intervals count toward elapsed time but do not create `workoutStep` properties. Round and step positions are one-based; `workoutRounds` counts completed rounds. Only workout metrics leave the iframe, not video or poses.

Allez checks the correlated `ACTIVITY_RESULT` and does not retry a rejected or timed-out create. It never updates an existing activity. Standalone workouts do not send activities.

## Activity property schemas

The final activity includes one `workoutDefinition` property. Its `obj` is the explicit v1 workout used by the session, including the chosen exercises when the task requested a random workout. It has no `value` wrapper. The same [JSON Schema](workoutDefinition.schema.json) applies to the task input and the activity property.

Each key below is a GameBus property-template slug. Its schema validates the `obj` field, not the surrounding `{ "template", "obj" }` message entry. Only `workoutStep` allows multiple entries. `duration` remains unchanged.

```json
{
	"workoutRounds": {
		"$schema": "https://json-schema.org/draft/2020-12/schema",
		"type": "object",
		"properties": { "value": { "type": "integer", "minimum": 0 } },
		"required": ["value"],
		"additionalProperties": false
	},
	"isCompleted": {
		"$schema": "https://json-schema.org/draft/2020-12/schema",
		"type": "object",
		"properties": { "value": { "type": "boolean" } },
		"required": ["value"],
		"additionalProperties": false
	},
	"workoutQuality": {
		"$schema": "https://json-schema.org/draft/2020-12/schema",
		"type": "object",
		"properties": { "value": { "type": "integer", "minimum": 0, "maximum": 100 } },
		"required": ["value"],
		"additionalProperties": false
	},
	"workoutStep": {
		"$schema": "https://json-schema.org/draft/2020-12/schema",
		"type": "object",
		"properties": {
			"round": { "type": "integer", "minimum": 0 },
			"step": { "type": "integer", "minimum": 0 },
			"exercise": { "type": "string" },
			"quality": { "type": "integer", "minimum": 0, "maximum": 100 },
			"duration": {
				"type": "object",
				"properties": {
					"value": { "type": "integer", "minimum": 0 },
					"unit": { "const": "seconds" }
				},
				"required": ["value", "unit"],
				"additionalProperties": false
			},
			"repetitions": { "type": "integer", "minimum": 0 }
		},
		"required": ["round", "step", "exercise"],
		"additionalProperties": false
	}
}
```
