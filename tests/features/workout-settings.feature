Feature: Workout settings

  Scenario: Sound is controlled from settings before and during the workout
    Given a workout with two available cameras
    Then I can mute sound in the preview settings
    When I enter the workout
    Then I can toggle sound from the live controls

  Scenario: The classification model can be chosen before the workout
    Given a workout with two available cameras
    Then I can select the model from the preview settings
    When I enter the workout
    Then changing tracking and audio keeps the workout position

  Scenario: Settings remain usable on a narrow screen
    Given my screen is 320 by 640 and I prefer reduced motion
    And a workout with two available cameras
    Then I can select the model from the preview settings
    When I enter the workout
    Then changing tracking and audio keeps the workout position
