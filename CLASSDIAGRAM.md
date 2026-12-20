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
  class WorkoutStepTemplate {
      order: integer
      exercise: string?
      muscleGroup: string?
      targetRepetitions: integer?
      targetDuration: integer?
      targetQuality: integer?
      createdAt: datetime
      updatedAt: datetime?
  }
  class Workout {
      sessionId: string?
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
```

Durations are seconds. Workout duration includes rest but not pauses; active exercise time excludes both. Explicit rests have step templates without an exercise. Quality is 0–100; workout quality is the rounded mean of scored steps, absent if none were scored.

IndexedDB stores a template snapshot per recorded session with auto-incrementing IDs and references. Recording is off by default. With recording enabled, the optional recap answer (`effort`) is stored in the recoverable draft and the finalized workout. It is local only, is absent for unanswered or older workouts, and never affects technique, verification or goal credit.

Goals use inclusive local calendar dates and a unique start date. A new goal replaces a same-day start, closes an overlapping predecessor and stops before the next scheduled goal. Periods start on the goal's start date. Finalized partial workouts with a session ID are evaluated alongside completed workouts; `minimumNrOfExercises` counts completed steps across rounds, not repetitions.
