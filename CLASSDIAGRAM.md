# Local workout history

```mermaid
classDiagram
  class WorkoutTemplate {
      name: string?
      targetRounds: integer?
      targetDuration: integer?
      restDuration: integer?
      targetQuality: integer?
      muscleGroupsIncluded: string[]?
      muscleGroupsExcluded: string[]?
      exercisesIncluded: string[]?
      exercisesExcluded: string[]?
      defaultStepTargetRepetitions: integer?
      defaultStepTargetDuration: integer?
      defaultStepTargetQuality: integer?
      isVisible: boolean
      createdAt: datetime
      updatedAt: datetime?
  }
  class Trainer {
      work: integer
      name: string
      message: string
  }
  class ExerciseFilter {
      intensity: string?
      standing: boolean?
      quiet: boolean?
      easy: boolean?
      wall: boolean?
      chair: boolean?
      excludedGroups: string[]?
      excludedExercises: string[]?
  }
  class WorkoutStepTemplate {
      order: integer
      after: integer?
      inherit: boolean?
      exercise: string?
      muscleGroup: string?
      targetRepetitions: integer?
      targetDuration: integer?
      targetQuality: integer?
      createdAt: datetime
      updatedAt: datetime?
  }
  class Workout {
      pauses: integer?
      refusedCamera: boolean?
      extended: boolean?
      shortened: boolean?
      sessionId: string?
      participation: prepared | attempted | participated
      preciseDuration: number?
      completedRoutine: string?
      status: completed | aborted
      effort: (too-easy | just-right | too-hard)?
      verificationEligible: boolean?
      quality: integer?
      start: datetime
      end: datetime
      duration: integer
      activeExerciseTime: integer
  }
  class WorkoutStep {
      exercise: string
      model: string?
      round: integer
      order: integer
      status: completed | skipped | aborted
      repetitions: integer?
      duration: integer
      activeExerciseTime: integer
      start: datetime
      end: datetime
      quality: integer?
  }
  WorkoutTemplate "1" -- "*" WorkoutStepTemplate
  WorkoutTemplate "1" *-- "0..1" Trainer : trainer
  Trainer "1" *-- "0..1" ExerciseFilter : restrictions
  WorkoutStepTemplate "1" *-- "0..1" ExerciseFilter : filter
  WorkoutTemplate "1" -- "*" Workout
  Workout "1" -- "*" WorkoutStep
  WorkoutStepTemplate "0..1" -- "*" WorkoutStep

  class Goal {
      minimumNrOfWorkouts: integer?
      minimumDuration: integer?
      minimumActiveExerciseTime: integer?
      minimumNrOfRepetitions: integer?
      minimumNrOfExercises: integer?
      minimumQuality: integer?
      period: daily | weekly | biweekly | monthly
      start: date
      end: date?
      createdAt: datetime
      updatedAt: datetime?
  }
  class Scheduled {
      id: string
      scheduledAt: datetime
      timeZone: string
      status: planned | completed | cancelled
      createdAt: datetime
      updatedAt: datetime
      cue: string
      goal: date?
      calendarUid: string?
      exportedAt: datetime?
      workoutId: integer?
  }
  class RoutineSnapshot {
      version: integer
      workout: executable workout with steps, targets, rest and repeats
      preferences: movement filters, equipment, camera and audio
      timerOnly: boolean?
  }
  class WorkoutIntent {
      origin: intro | return | shortened | goal | repeat | scheduled | additional | unknown
      seconds: integer
      routine: string?
      goalId: date?
      target: integer?
      planId: string?
      returning: boolean?
      shortened: boolean?
      repeat: boolean?
  }
  RoutineSnapshot "1" *-- "0..1" WorkoutIntent
  Workout "1" *-- "0..1" WorkoutIntent
  Scheduled "1" *-- "1" RoutineSnapshot
  Scheduled "*" -- "0..1" Goal
  Scheduled "0..1" -- "0..1" Workout
```

Durations are seconds. Workout duration includes rest but not pauses; active exercise time excludes both. Explicit rests have step templates without an exercise. Quality is 0–100; workout quality is the rounded mean of scored steps, absent if none were scored.

## Trainer Links

`trainer.work` is the editor default. `inherit` records whether a step follows that default; the player uses the saved target. `after` overrides automatic rest only between adjacent exercises in the same round. Explicit rest rows remain independent, and only `roundRest` overrides the round boundary.

Absent trainer restrictions allow every exercise. A supplied filter requires explicit wall and chair permission. Every fixed exercise must qualify and every selector must have a nonempty intersection with the restrictions. A link stores the selector, not its preview draw. The editor can use the first candidate; the player draws once per selector on opening. Exact replays retain the chosen exercises instead.

The public workout definition remains v1. Trainer links use a compact v2 wire representation with abbreviated keys inside the same base64url envelope. Other links keep the v1 encoding.

Trainer drafts use scoped `alez.creator.v1.<uuid>` local storage entries (`id`, `edited`, `plan` with ordered `{id, step}` rows), with `alez.creator.current` pointing at the current draft. These are independent of recording and results. Navigation retains undo snapshots in tab memory. Reuse creates new IDs and clears the message.

Planned intensity is derived, not stored or used for credit. Registry bands are weighted by prescribed active seconds including holds, excluding preparation and rest, up to a known time cap. A strict majority wins; ties and other splits are mixed. Unresolved selectors contribute once, using guaranteed and possible times. Uncertain pace or draws can make the classification variable. There is no assumed rep speed. Missing ratings yield unavailable intensity.

## Planning and launch

Schema v4 adds `scheduled` without converting old reminders or workout history to executable plans. The new intent, participation, precision and routine fields are optional; no backfill or new index is required. Missing origin is unknown, not evidence of a first workout or a return.

Plan for later captures the selected routine when opened, independently of history consent. Saving persists the snapshot and schedule locally. Rescheduling changes the time, not the workout. The instant is absolute, the zone is the scheduling IANA zone, and local display and overdue state are derived. Export records a download request, not calendar import or a reminder. A restriction conflict requires a deliberate choice rather than rewriting the snapshot. Only a completed workout can resolve the launched plan. Without recording, no workout or result reference is written. Deleting a linked workout removes the reference without reopening the plan.

The launch action supplies `WorkoutIntent` through navigation state or the saved plan. A scheduled repeat can retain both facts. The original commitment and goal context are not recalculated from an adjusted timer. A continuation, rescue or substitution stays in the same session. Recording-enabled recovery drafts retain the intent, execution state, session rejections and rescue signals. Session rejections are not device exclusions.

## Execution and credit

IndexedDB stores a template snapshot per recorded session with auto-incrementing IDs and references. Recording is off by default. With recording enabled, the optional recap answer (`effort`) is stored in the recoverable draft and the finalized workout. It is local only, is absent for unanswered or older workouts, and never affects technique, verification or goal credit.

`evidence.ts` classifies disjoint work segments before rounding. Preparation, pauses and recovery are not movement. A mode change splits the interval without counting the same seconds twice. Valid reps, positive measured holds, manual completion or a completed timer interval support participation. An unfinished timer requires one third of the intended interval, capped at 15 seconds, or one quarter capped at 10 seconds for a static hold. Earlier credible evidence survives a later stop. Camera availability alone is not evidence. Simulation is excluded from this classifier. No video is stored.

No execution means prepared; nonzero execution without sufficient evidence means attempted. The classifier controls acknowledgment, not `hasEffort` or `meets`. A short attempt may therefore be recorded under existing accounting rules without earning a success message or an active date. The final record retains the classification, not the entire live evidence ledger. With recording off, Done does not opt in. Explicit consent can include this session once, keyed by session ID.

Goals use inclusive local calendar dates and a unique start date. A new goal replaces a same-day start, closes an overlapping predecessor and stops before the next scheduled goal. Weekly periods run Monday through Sunday, clipped to the effective goal dates. Other periods start on the goal's start date. Finalized partial workouts with a session ID are evaluated alongside completed workouts; `minimumNrOfExercises` counts completed steps across rounds, not repetitions.

## History and recommendations

Recent workouts and monthly history overlap by design. Both use the same deduplicated records. Monthly totals sum `preciseDuration` (legacy fallback: `duration`) before rounding. Active days count distinct local dates. Compare adjacent covered windows of 28, 21, 14 then 7 days, using the first positive difference with matching labels. Unknown coverage is not zero activity. Otherwise show 28 days without a comparison.

`completedRoutine` identifies a completed, unextended routine by its ordered movements, targets, recovery and repeat prescription. Progression counts distinct session IDs, not saves. Every third matching two-minute completion can offer a one-minute increase capped at the longer session target. Dismissal is keyed to the routine and count. Choosing a longer session does not update a goal or remembered duration.

## Preference provenance

The scoped `alez.today` v2 value separates sparse `explicit` overrides from `recommendation`, its undo state (`before`), `dismissed` triggers and unconfirmed `legacy` input. Defaults resolve on read. Customize commits only touched preference fields on checked Apply. Unchecked edits and generated sequences are not explicit choices. An explicit choice equal to a default remains explicit. Reset preserves exercise exclusions; Undo merges later choices. Feedback and history cleanup update recommendation state independently.

Earlier versions serialized resolved objects, including inferred `fixedRest`. Those records cannot distinguish intentional values from inherited defaults. Reads wrap the old object without writing; a later intentional write retains it under `legacy`. Old sequences and replay are not treated as preferences. Exclusions, standing, quiet and easy restrictions, longer recovery and shorter durations can still constrain defaults conservatively. This can retain an inherited restriction or lose an unprovable non-protective choice. Migration does not grant recording or camera permission.

`alez.goalReview` in local storage holds only the saved goal revision (start date and latest save timestamp) and optional `down` and `up` dates when another invitation is allowed. Declining a smaller goal pauses invitations in that direction for 28 local calendar days. Upward invitations are spaced 56 days apart from display or decline. The same key in session storage marks a review shown in this tab. Both keys are prototype-scoped and cleared with local data. Neither stores drafts, alternatives or replay results.

Device flags and model choices use separate keys. `alez.mode-cache` is disposable; `alez.appearance` records direct theme choices. Legacy light and system values were both possible defaults and are unconfirmed. Prototype storage is scoped separately. See `tests/preferences.test.ts` for default changes, unrelated writes, repeated reads, reset, undo and prototype isolation.
