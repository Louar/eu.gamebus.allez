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
      pauses: integer?
      refusedCamera: boolean?
      extended: boolean?
      shortened: boolean?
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
  }
  Scheduled "1" *-- "1" RoutineSnapshot
  Scheduled "*" -- "0..1" Goal
  Scheduled "0..1" -- "0..1" Workout
```

Durations are seconds. Workout duration includes rest but not pauses; active exercise time excludes both. Explicit rests have step templates without an exercise. Quality is 0–100; workout quality is the rounded mean of scored steps, absent if none were scored.

Schema v4 adds `scheduled` without converting old reminders or workout history to executable plans. The immutable snapshot belongs to the intention, not a result. The instant is absolute, the zone is the scheduling IANA zone, and local display and overdue state are derived. Export records a download request, not calendar import. Only finalization with participation for the launched plan can resolve it. Without recording, no workout or result reference is written. Deleting a linked workout removes the reference without reopening the plan.

IndexedDB stores a template snapshot per recorded session with auto-incrementing IDs and references. Recording is off by default. With recording enabled, the optional recap answer (`effort`) is stored in the recoverable draft and the finalized workout. It is local only, is absent for unanswered or older workouts, and never affects technique, verification or goal credit.

Goals use inclusive local calendar dates and a unique start date. A new goal replaces a same-day start, closes an overlapping predecessor and stops before the next scheduled goal. Weekly periods run Monday through Sunday, clipped to the effective goal dates. Other periods start on the goal's start date. Finalized partial workouts with a session ID are evaluated alongside completed workouts; `minimumNrOfExercises` counts completed steps across rounds, not repetitions.
