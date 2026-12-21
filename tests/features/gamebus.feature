Feature: Launch and record workouts from GameBus

  Scenario: Open a personalized workout directly from a GameBus task
    Given GameBus opens /workouts/ without an encoded circuit
    Then I cannot start a workout before the task arrives
    When GameBus prescribes 5 random exercises for 2 rounds with 0 seconds of rest
    Then I can enable the camera from the prescribed workout preview without visiting the planner

  Scenario: An embedded page overrides a link with a random workout
    Given a GameBus page opens a conflicting Allez link with random workout settings
    Then setup offers 3 distinct exercises for 2 rounds with 0 seconds of rest
    When I preview the first exercise in the embed
    Then the workout link preserves the generated circuit and GameBus preferences

  Scenario: A rounds-only random task workout defaults its exercise count and rest without input collections
    Given a GameBus task specifies only the round count without input collections
    Then setup offers 3 distinct exercises for 2 rounds with 15 seconds of rest

  Scenario: A task without configuration still uses collection settings
    Given a GameBus task has null configuration and supplies collection settings
    Then setup offers 3 distinct exercises for 2 rounds with 0 seconds of rest

  Scenario: A task workout is reported once at the end with its definition and results
    Given a GameBus task opens a conflicting Allez link with two timed exercises
    When I preview the first exercise in the embed
    Then GameBus has received no workout activity
    When I start the embedded workout
    Then GameBus has received no workout activity
    When I complete both timed exercises
    Then GameBus receives a single final activity with both steps and the completed round

  Scenario: Timer fallback is not a verified campaign result
    Given a GameBus task opens a conflicting Allez link with two timed exercises
    When I preview the first exercise in the embed
    And I start the embedded workout
    And I finish the campaign using the timer instead
    Then GameBus has received no workout activity
